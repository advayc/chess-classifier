import { argmax, decodeBoard, LABELS, sampleTiles, smoothTiles, summedArea, TILE_SIZE } from './board.js'
import { coordinateOrientation } from './coordinates.js'
import { alignedGrid, clippedGrid, missingBorder, projectedGrid } from './grid.js'

export const UNCERTAIN_BELOW = 0.98
const RECHECK_BELOW = 0.985
const SUPPORTED_PIECE = 0.9
const CLEAR_CROP = 0.96
const UNSTABLE = 0.5 // confidence shown for a square whose label changes under a small shift

const NOISE = 3 // brightness levels (0-255) below which two squares count as equal
const COARSE_SIDE = 480 // longest image side used for the first search

export function rgbaToGray(rgba, width, height) {
  const data = new Float32Array(width * height)
  for (let i = 0, p = 0; i < data.length; i++, p += 4) {
    const alpha = rgba[p + 3] / 255
    data[i] = (0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]) * alpha + 255 * (1 - alpha)
  }
  return { data, width, height, rgba }
}

function sampleGrid(image, bounds, classifier, indices, out) {
  const sample = classifier.supportsContext ? smoothTiles : sampleTiles
  return sample(image, bounds, indices, Boolean(classifier.supportsRgb && image.rgba), out)
}

function integral(image) {
  // Scratch space is local to this search. Each pair of ranges describes
  // the two corner samples along one file or rank.
  const ranges = () => Array.from({ length: 8 }, () => ({ a: 0, b: 0, c: 0, d: 0 }))
  return {
    table: summedArea(image), stride: image.width + 1,
    cells: new Float64Array(64), columns: ranges(), rows: ranges(),
  }
}

function shrink({ data, width, height }, factor) {
  if (factor === 1) return { data, width, height }
  const w = Math.floor(width / factor)
  const h = Math.floor(height / factor)
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0
      for (let dy = 0; dy < factor; dy++) {
        const row = (y * factor + dy) * width + x * factor
        for (let dx = 0; dx < factor; dx++) sum += data[row + dx]
      }
      out[y * w + x] = sum / (factor * factor)
    }
  }
  return { data: out, width: w, height: h }
}

function mean({ table, stride }, left, top, right, bottom) {
  return (table[bottom * stride + right] - table[bottom * stride + left] - table[top * stride + right] + table[top * stride + left]) /
    ((right - left) * (bottom - top))
}

function box(sums, x0, y0, x1, y1) {
  const left = Math.round(x0), right = Math.max(Math.round(x1), left + 1)
  const top = Math.round(y0), bottom = Math.max(Math.round(y1), top + 1)
  return mean(sums, left, top, right, bottom)
}

function corners(range, origin, i, side) {
  const patch = Math.max(1, side * 0.2)
  const inset = side * 0.06
  const start = origin + i * side + inset
  const end = origin + (i + 1) * side - inset - patch
  range.a = Math.round(start)
  range.b = Math.max(Math.round(start + patch), range.a + 1)
  range.c = Math.round(end)
  range.d = Math.max(Math.round(end + patch), range.c + 1)
  return range
}

function squareMean(sums, x, y) {
  return (mean(sums, x.a, y.a, x.b, y.b) + mean(sums, x.c, y.a, x.d, y.b) +
    mean(sums, x.a, y.c, x.b, y.d) + mean(sums, x.c, y.c, x.d, y.d)) / 4
}

// All eight squares in a file or rank share the same rounded patch boundaries.
function agreement(sums, x, y, L) {
  const { columns, rows, cells } = sums
  for (let i = 0; i < 8; i++) {
    corners(columns[i], x, i, L / 8)
    corners(rows[i], y, i, L / 8)
  }
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) cells[r * 8 + c] = squareMean(sums, columns[c], rows[r])
  }
  let vote = 0
  let contrast = 0
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sign = (r + c) % 2 ? -1 : 1
      const here = cells[r * 8 + c]
      if (c < 7) {
        const d = (here - cells[r * 8 + c + 1]) * sign
        contrast += d
        if (d > NOISE) vote++
        else if (d < -NOISE) vote--
      }
      if (r < 7) {
        const d = (here - cells[(r + 1) * 8 + c]) * sign
        contrast += d
        if (d > NOISE) vote++
        else if (d < -NOISE) vote--
      }
    }
  }
  const flip = vote < 0 ? -1 : 1
  return Math.abs(vote) / 112 + 0.1 * Math.max(0, flip * contrast) / (112 * 255)
}

// Contrast along the 14 internal lines breaks ties between nearby grid positions.
function edgeScore(sums, x, y, L, axis) {
  const side = L / 8
  const strip = Math.max(1, Math.round(side * 0.06))
  const near = side * 0.08, far = side * 0.3
  const ranges = axis ? sums.columns : sums.rows
  for (let k = 0; k < 8; k++) {
    const start = (axis ? x : y) + k * side
    const band = ranges[k]
    band.a = Math.round(start + near)
    band.b = Math.max(band.a + 1, Math.round(start + far))
    band.c = Math.round(start + side - far)
    band.d = Math.max(band.c + 1, Math.round(start + side - near))
  }
  let total = 0
  for (let line = 1; line < 8; line++) {
    const at = Math.round((axis ? y : x) + line * side)
    for (let k = 0; k < 8; k++) {
      const sign = (line + k) % 2 ? 1 : -1
      const band = ranges[k]
      for (let half = 0; half < 2; half++) {
        const a = half ? band.c : band.a, b = half ? band.d : band.b
        const before = axis ? mean(sums, a, at - strip, b, at) : mean(sums, at - strip, a, at, b)
        const after = axis ? mean(sums, a, at, b, at + strip) : mean(sums, at, a, at + strip, b)
        total += sign * (before - after)
      }
    }
  }
  return total / (7 * 8 * 2)
}

function snapToGrid(sums, width, height, board, minSide) {
  let current = board
  for (let round = 0; round < 4; round++) {
    const next = snapOnce(sums, width, height, current, minSide)
    if (next.x === current.x && next.y === current.y && next.L === current.L) return next
    current = next
  }
  return current
}

function snapOnce(sums, width, height, board, minSide) {
  const reach = Math.max(2, Math.ceil(board.L / 8 * 0.55))
  const fits = (x, y, L) => x >= 0 && y >= 0 && L >= minSide && x + L <= width && y + L <= height
  let best = null
  const consider = (x, y, L) => {
    if (!fits(x, y, L)) return
    const score = Math.abs(edgeScore(sums, x, y, L, 0)) + Math.abs(edgeScore(sums, x, y, L, 1))
    if (!best || score > best.score) best = { x, y, L, score }
  }
  const coarse = Math.max(1, Math.floor(reach / 6))
  for (const [step, span, center] of [[coarse, reach, board], [1, coarse, null]]) {
    const origin = center ?? best
    if (!origin) break
    for (let dl = -span; dl <= span; dl += step) {
      const L = origin.L + dl
      let bx = origin.x, by = origin.y, sx = -Infinity, sy = -Infinity
      for (let d = -span; d <= span; d += step) {
        const nx = origin.x + d, ny = origin.y + d
        if (fits(nx, origin.y, L)) {
          const s = Math.abs(edgeScore(sums, nx, origin.y, L, 0))
          if (s > sx) { sx = s; bx = nx }
        }
        if (fits(origin.x, ny, L)) {
          const s = Math.abs(edgeScore(sums, origin.x, ny, L, 1))
          if (s > sy) { sy = s; by = ny }
        }
      }
      consider(bx, by, L)
    }
  }
  return best ? { ...board, x: best.x, y: best.y, L: best.L, edge: best.score } : board
}

function overlap(a, b) {
  const w = Math.min(a.x + a.L, b.x + b.L) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.L, b.y + b.L) - Math.max(a.y, b.y)
  if (w <= 0 || h <= 0) return 0
  return (w * h) / (a.L * a.L + b.L * b.L - w * h)
}

// Penalize windows one file or rank off by checking all four outer edges.
function frameContrast(sums, x, y, L, width, height) {
  const t = Math.max(1, L / 8 * 0.1)
  const pad = L * 0.08
  const jump = (inside, outside) => Math.abs(inside - outside)
  const sides = [
    x >= t
      ? jump(box(sums, x, y + pad, x + t, y + L - pad), box(sums, x - t, y + pad, x, y + L - pad))
      : 80,
    x + L + t <= width
      ? jump(box(sums, x + L - t, y + pad, x + L, y + L - pad), box(sums, x + L, y + pad, x + L + t, y + L - pad))
      : 80,
    y >= t
      ? jump(box(sums, x + pad, y, x + L - pad, y + t), box(sums, x + pad, y - t, x + L - pad, y))
      : 80,
    y + L + t <= height
      ? jump(box(sums, x + pad, y + L - t, x + L - pad, y + L), box(sums, x + pad, y + L, x + L - pad, y + L + t))
      : 80,
  ]
  return sides.reduce((sum, value) => sum + value, 0) / (sides.length * 255)
}

// A checker pattern continuing outside the frame suggests a shifted crop.
// Reuse the cells and corner ranges computed by agreement for this candidate.
function continuation(sums, x, y, L, width, height) {
  const { cells, columns, rows } = sums
  const side = L / 8
  let orient = 0
  for (let k = 0; k < 7; k++) {
    const sign = k % 2 ? -1 : 1
    orient += (cells[k] - cells[k + 1]) * sign + (cells[k * 8] - cells[(k + 1) * 8]) * sign
  }
  const flip = orient < 0 ? -1 : 1
  const continues = (horizontal, index) => {
    const outside = corners({}, horizontal ? y : x, index, side)
    const cell = k => horizontal ? squareMean(sums, columns[k], outside) : squareMean(sums, outside, rows[k])
    let vote = 0, previous = cell(0)
    for (let k = 0; k < 7; k++) {
      const next = cell(k + 1)
      if ((previous - next) * ((index + k) % 2 ? -flip : flip) > NOISE) vote++
      previous = next
    }
    return vote >= 6
  }
  let total = 0
  if (y - side >= 0 && continues(true, -1)) total++
  if (y + L + side <= height && continues(true, 8)) total++
  if (x - side >= 0 && continues(false, -1)) total++
  if (x + L + side <= width && continues(false, 8)) total++
  return total
}

function deadEdges(cells) {
  let dead = 0
  for (const at of [(k) => k, (k) => 56 + k, (k) => k * 8, (k) => k * 8 + 7]) {
    let alive = 0
    for (let k = 0; k < 7; k++) if (Math.abs(cells[at(k)] - cells[at(k + 1)]) > NOISE) alive++
    if (alive <= 2) dead++
  }
  return dead
}

function rankBoard(sums, width, height, board) {
  const agree = agreement(sums, board.x, board.y, board.L)
  const dead = deadEdges(sums.cells)
  const frame = frameContrast(sums, board.x, board.y, board.L, width, height)
  const extends_ = continuation(sums, board.x, board.y, board.L, width, height)
  return { ...board, agree, frame, extends: extends_, dead, score: agree + 2.4 * frame - 0.8 * extends_ - 0.5 * dead }
}

function sizeVariants(board, width, height, minSide) {
  const s = Math.round(board.L / 8)
  return [
    { x: board.x + s, y: board.y, L: board.L - s },
    { x: board.x, y: board.y + s, L: board.L - s },
    { x: board.x, y: board.y, L: board.L - s },
    { x: board.x - s, y: board.y, L: board.L + s },
    { x: board.x, y: board.y - s, L: board.L + s },
    { x: board.x - s, y: board.y - s, L: board.L + 2 * s },
    { x: board.x + s, y: board.y, L: board.L },
    { x: board.x - s, y: board.y, L: board.L },
    { x: board.x, y: board.y + s, L: board.L },
    { x: board.x, y: board.y - s, L: board.L },
  ].filter(({ x, y, L }) => x >= 0 && y >= 0 && L >= minSide && x + L <= width && y + L <= height)
}

/**
 * Propose square board regions in a grayscale image, best first.
 * Returns { x0, y0, x1, y1, score } with exclusive right and bottom edges, in image pixels.
 */
export function findBoards(image, { limit = 6, minSide = 64 } = {}) {
  if (limit <= 0) return []
  if (limit === 1) {
    const grid = projectedGrid(image, minSide)
    if (grid) return [grid]
  }
  const { width, height } = image
  const factor = Math.max(1, Math.ceil(Math.max(width, height) / COARSE_SIDE))
  const small = shrink(image, factor)
  const coarse = integral(small)
  const smallMin = Math.max(40, Math.floor(minSide / factor))
  const found = []
  const top = Math.min(small.width, small.height)
  const THRESH = 0.34
  for (let L = smallMin; L <= top; L += Math.max(1, Math.round(L * 0.04))) {
    const step = Math.max(2, Math.floor(L / 20))
    for (let y = 0; y + L <= small.height; y += step) {
      for (let x = 0; x + L <= small.width; x += step) {
        const score = agreement(coarse, x, y, L)
        if (score > THRESH) found.push({ x, y, L, score })
      }
    }
  }
  for (const frac of [0, 0.02, 0.05, 0.08, 0.12]) {
    const L = Math.floor(top * (1 - 2 * frac))
    if (L < smallMin) continue
    const x = Math.floor((small.width - L) / 2)
    const y = Math.floor((small.height - L) / 2)
    found.push({ x, y, L, score: agreement(coarse, x, y, L) })
  }
  found.sort((a, b) => b.score - a.score)
  const kept = []
  for (const candidate of found) {
    if (kept.length >= limit * 8) break
    if (kept.every(other => overlap(candidate, other) < 0.85)) kept.push(candidate)
  }

  const fine = factor === 1 ? coarse : integral(image)
  const out = []
  for (const candidate of kept) {
    const scaled = { x: candidate.x * factor, y: candidate.y * factor, L: candidate.L * factor, score: candidate.score }
    const snapped = snapToGrid(fine, width, height, scaled, minSide)
    let best = rankBoard(fine, width, height, snapped)
    for (const variant of sizeVariants(snapped, width, height, minSide)) {
      const ranked = rankBoard(fine, width, height, variant)
      if (ranked.agree > 0.3 && ranked.score > best.score) best = ranked
    }
    if ((best.x !== snapped.x || best.y !== snapped.y || best.L !== snapped.L)) {
      best = rankBoard(fine, width, height, snapToGrid(fine, width, height, best, minSide))
    }
    if (best.agree > 0.3) out.push(best)
  }
  out.sort((a, b) => b.score - a.score)
  const distinct = []
  for (const candidate of out) {
    if (distinct.every(other => overlap(candidate, other) < 0.5)) distinct.push(candidate)
  }
  return distinct.slice(0, limit).map(({ x, y, L, score }) => ({ x0: x, y0: y, x1: x + L, y1: y + L, score }))
}

const count = (placement, piece) => [...placement].filter(char => char === piece).length

const bothKings = placement => count(placement, 'K') === 1 && count(placement, 'k') === 1

export function isPlausible(placement) {
  if (!bothKings(placement)) return false
  const white = [...placement].filter(char => /[KQRBNP]/.test(char))
  const black = [...placement].filter(char => /[kqrbnp]/.test(char))
  return white.length <= 16 && black.length <= 16 && white.length + black.length <= 32 &&
    count(placement, 'P') <= 8 && count(placement, 'p') <= 8
}

function oppositeKings(placement, rows) {
  if (!bothKings(placement)) return null
  if (rows[7].includes('K') && rows[0].includes('k')) return 'white'
  if (rows[7].includes('k') && rows[0].includes('K')) return 'black'
  return null
}

// Use back ranks to break ties when passed pawns cross.
function backRankHint(kings, rows) {
  if (!kings) return null
  const counts = [0, 0], totals = [0, 0]
  for (const [rank, row] of rows.entries()) {
    for (const piece of row) {
      if (piece === '.') continue
      const side = piece === piece.toUpperCase() ? 0 : 1
      counts[side]++
      totals[side] += rank
    }
  }
  if (counts[0] + counts[1] < 16 || Math.min(...counts) < 6) return null
  const gap = totals[0] / counts[0] - totals[1] / counts[1]
  return (kings === 'white' ? gap : -gap) < 1 ? null : kings
}

/**
 * Put White at the bottom. `placement` is the first FEN field as it appears on screen.
 * Pawns only move forward, so White's pawns sit on lower ranks than Black's in a normal position.
 * If they sit higher on screen, rotate 180 degrees. On sparse or ambiguous boards,
 * an optional screenshot lets printed rank and file labels settle the orientation.
 * In image-assisted mode, orientationUncertain flags a weak pawn cue without
 * reliable coordinates, or disagreement between two strong cues.
 */
export function orientPlacement(placement, { image, bounds, sideHint } = {}) {
  const rows = placement.split('/').map(rank => rank.replace(/\d/g, digit => '.'.repeat(Number(digit))))
  const total = { P: 0, p: 0 }
  const seen = { P: 0, p: 0 }
  rows.forEach((rank, y) => {
    for (const char of rank) {
      if (char in total) {
        total[char] += y
        seen[char]++
      }
    }
  })
  const gap = seen.P && seen.p ? total.P / seen.P - total.p / seen.p : 0
  const ambiguous = Math.min(seen.P, seen.p) <= 2 || Math.abs(gap) < 1.5
  const assisted = image && bounds
  const printed = assisted ? coordinateOrientation(sampleTiles(image, bounds)) : null
  const hint = ambiguous ? printed : null
  const kings = assisted && !printed ? oppositeKings(placement, rows) : null
  const fallback = ambiguous && seen.P && seen.p ? backRankHint(kings, rows) : null
  const side = sideHint ?? hint ?? fallback ?? (gap < 0 ? 'black' : 'white')
  const uncertain = printed ? printed !== side : ambiguous || (kings && kings !== side)
  const warning = assisted && uncertain ? { orientationUncertain: true } : {}
  if (side === 'white') return { placement, orientation: 'white', ...warning }
  const rotated = rows.slice().reverse().map(rank => [...rank].reverse().join('')).join('/')
    .replace(/\.+/g, run => String(run.length))
  return { placement: rotated, orientation: 'black', ...warning }
}

async function readCandidate(image, classifier, { x0, y0, x1, y1, score = 0 }) {
  const corners = { x0, y0, x1, y1 }
  const tiles = sampleGrid(image, corners, classifier)
  const rgb = Boolean(classifier.supportsRgb && image.rgba)
  const probabilities = await classifier.predict(tiles, { board: true, rgb })
  const result = decodeBoard(probabilities)
  const plausible = isPlausible(result.placement)
  return {
    ...result, corners, plausible, tiles, probabilities, gridScore: score,
    reliable: plausible && result.minConfidence >= UNCERTAIN_BELOW,
  }
}

/**
 * Find and read the board in a screenshot.
 * `classifier` is the object from createTileClassifier. Returns the best read, or null when no
 * candidate region looks like a board.
 */
export async function readBoard(image, classifier, { limit = 6, onCandidate } = {}) {
  // Prioritize grid alignment over material counts when a piece is misclassified.
  let best = null
  let bestQuality = -Infinity
  const projected = limit > 1 && projectedGrid(image)
  for (const bounds of projected ? [projected] : findBoards(image, { limit })) {
    onCandidate?.(bounds)
    const candidate = await readCandidate(image, classifier, bounds)
    const quality = 3 * bounds.score + (bothKings(candidate.placement) ? 1 : 0) + candidate.meanConfidence
    if (quality > bestQuality) {
      best = candidate
      bestQuality = quality
    }
    if (candidate.plausible && candidate.meanConfidence >= 0.92 && bounds.score >= 1.5) break
  }
  if (!best) return best

  // An empty or single-piece editor can have stronger lines than the game beside it.
  // Mask it for a single extra projection. Always classify the original pixels.
  if (projected && !/[a-z].*[a-z]/i.test(best.placement)) {
    const { width, height } = image
    const { x0, x1, y0, y1 } = projected
    const space = Math.max(x0, y0, width - x1, height - y1)
    if (space >= Math.max(80, Math.min(width, height) * 0.45)) {
      const data = new Float32Array(image.data)
      for (let y = y0; y < y1; y++) data.fill(127, y * width + x0, y * width + x1)
      const next = projectedGrid({ data, width, height })
      if (next) {
        onCandidate?.(next)
        const candidate = await readCandidate(image, classifier, next)
        const empty = !/[a-z]/i.test(best.placement)
        if (candidate.plausible || (empty && candidate.gridScore >= 1.2 && supportedPieces(candidate))) best = candidate
      }
    }
  }

  if (missingBorder(image, best.corners)) return null
  return finishCandidate(image, classifier, best)
}

function finishCandidate(image, classifier, best) {
  const uncertain = []
  for (let tile = 0; tile < 64; tile++) {
    if (best.confidences[tile] < RECHECK_BELOW) uncertain.push(tile)
  }
  const { tiles, ...scan } = best
  if (!uncertain.length) return scan
  return recheck(image, classifier, scan, uncertain, tiles)
}

async function recheck(image, classifier, best, indices, tiles) {
  const { x0, y0, x1, y1 } = best.corners
  const d = Math.max(1, Math.round((x1 - x0) / 200)) / 2
  const offsets = [[d, 0], [-d, 0], [0, d], [0, -d]]
  const rgb = Boolean(classifier.supportsRgb && image.rgba)
  const area = TILE_SIZE ** 2 * (rgb ? 3 : 1)
  const stride = indices.length * area
  const views = new Float32Array(stride * offsets.length)
  for (const [k, [dx, dy]] of offsets.entries()) {
    const bounds = { x0: x0 + dx, y0: y0 + dy, x1: x1 + dx, y1: y1 + dy }
    sampleGrid(image, bounds, classifier, indices, views.subarray(k * stride, (k + 1) * stride))
  }
  // Each batch shares the original board context.
  const context = classifier.supportsContext ? tiles : undefined
  const count = indices.length * offsets.length
  const predictions = new Float32Array(count * LABELS.length)
  for (let first = 0; first < count; first += 64) {
    const batch = views.subarray(first * area, (first + 64) * area)
    const values = await classifier.predict(batch, { rgb, context })
    if (values.length !== batch.length / area * LABELS.length) {
      throw new RangeError('Expected 13 probabilities per tile')
    }
    predictions.set(values, first * LABELS.length)
  }
  const centerWeight = 2
  const mean = best.probabilities.slice()
  const unstable = new Set()
  for (const [i, tile] of indices.entries()) {
    const start = tile * LABELS.length
    const original = argmax(mean, start)
    for (let j = 0; j < LABELS.length; j++) mean[start + j] *= centerWeight
    for (let k = 0; k < offsets.length; k++) {
      const offset = (k * indices.length + i) * LABELS.length
      if (argmax(predictions, offset) !== original) unstable.add(tile)
      for (let j = 0; j < LABELS.length; j++) mean[start + j] += predictions[offset + j]
    }
    for (let j = 0; j < LABELS.length; j++) mean[start + j] /= offsets.length + centerWeight
  }
  const result = decodeBoard(mean)
  for (const tile of unstable) result.confidences[tile] = Math.min(result.confidences[tile], UNSTABLE)
  const minConfidence = Math.min(...result.confidences)
  const meanConfidence = result.confidences.reduce((a, b) => a + b, 0) / 64
  const plausible = isPlausible(result.placement)
  return {
    ...best, ...result, probabilities: mean, minConfidence, meanConfidence, plausible,
    reliable: plausible && minConfidence >= UNCERTAIN_BELOW,
  }
}

// Empty squares can dominate the board mean. Require a stable reading
// on at least one in three occupied cells, even on a sparse board.
function supportedPieces(scan) {
  if (!scan) return false
  let pieces = 0, supported = 0
  for (let tile = 0; tile < 64; tile++) {
    if (argmax(scan.probabilities, tile * LABELS.length) === 0) continue
    pieces++
    if (scan.confidences[tile] >= SUPPORTED_PIECE) supported++
  }
  return pieces > 0 && supported * 3 >= pieces
}

function markCropForReview(scan, clipped) {
  for (let tile = 0; tile < 64; tile++) {
    const edge = tile < 8 || tile >= 56 || tile % 8 === 0 || tile % 8 === 7
    if (clipped ? edge : argmax(scan.probabilities, tile * LABELS.length)) {
      scan.confidences[tile] = Math.min(scan.confidences[tile], UNSTABLE)
    }
  }
  // A fitted six-by-six pattern alone does not imply a chess position.
  // Allow clipped corner pieces if the rest of the board is clear.
  if (clipped && !supportedPieces(scan) && scan.confidences.filter(c => c < SUPPORTED_PIECE).length > 32) {
    return null
  }
  scan.minConfidence = Math.min(...scan.confidences)
  scan.meanConfidence = scan.confidences.reduce((a, b) => a + b, 0) / 64
  return { ...scan, clipped, viaCrop: true, reliable: false, plausible: false }
}

function autoGuesses(image) {
  const { width, height } = image
  const side = Math.min(width, height)
  const guesses = []
  const add = (x0, y0, L) => {
    if (L >= 64 && x0 >= 0 && y0 >= 0 && x0 + L <= width && y0 + L <= height) {
      guesses.push({ x0, y0, x1: x0 + L, y1: y0 + L })
    }
  }
  for (const frac of [0, 0.02, 0.04, 0.07, 0.1, 0.14]) {
    const L = Math.round(side * (1 - 2 * frac))
    add(Math.round((width - L) / 2), Math.round((height - L) / 2), L)
    add(0, Math.round((height - L) / 2), L)
    add(Math.round((width - L) / 2), 0, L)
    add(width - L, Math.round((height - L) / 2), L)
    add(Math.round((width - L) / 2), height - L, L)
  }
  return guesses
}

export async function readRegion(image, classifier, { cropped = false, limit, onCandidate } = {}) {
  const clip = cropped && clippedGrid(image)
  const readClipped = async () => {
    if (missingBorder(image, clip)) return null
    onCandidate?.({ ...clip, score: 0 })
    const raw = await readCandidate(image, classifier, clip)
    const read = await finishCandidate(image, classifier, raw)
    return /[a-z]/i.test(read.placement) ? markCropForReview(read, true) : null
  }
  if (clip && Math.max(-clip.x0, -clip.y0, clip.x1 - image.width, clip.y1 - image.height)
      >= Math.max(3, (clip.x1 - clip.x0) / 64)) return readClipped()
  const first = await readBoard(image, classifier, { limit, onCandidate })
  const verified = read => read && (read.gridScore >= 1.2 || alignedGrid(image, read.corners))
  if (!cropped && first?.plausible && first.meanConfidence >= CLEAR_CROP && supportedPieces(first)) return first
  if (verified(first)) return supportedPieces(first) ? first : null
  let scan = null
  const key = ({ x0, y0, x1, y1 }) => [x0, y0, x1, y1].join(',')
  const tried = new Set()
  const consider = async (corners, viaCrop = false) => {
    const id = key(corners)
    if (tried.has(id)) return
    tried.add(id)
    const aligned = alignedGrid(image, corners)
    if (!viaCrop && !aligned && !(cropped && supportedPieces(scan))) return
    let candidate
    if (first && key(first.corners) === id) {
      candidate = first
    } else {
      onCandidate?.({ ...corners, score: 0 })
      const raw = await readCandidate(image, classifier, corners)
      if (!viaCrop && !bothKings(raw.placement) &&
          !(aligned && raw.minConfidence >= SUPPORTED_PIECE && supportedPieces(raw))) return
      candidate = await finishCandidate(image, classifier, raw)
    }
    if (!viaCrop && !aligned && candidate.minConfidence < CLEAR_CROP) return
    if (viaCrop) candidate.viaCrop = true
    if (!scan) { scan = candidate; return }
    if (!supportedPieces(candidate)) return
    // Padding can also create a false king. Trust an inset missing a king
    // only if its grid aligns and the manual crop already needs review.
    const kings = bothKings(candidate.placement)
    const clearer = candidate.meanConfidence > scan.meanConfidence + 1e-4
    if (bothKings(scan.placement)) {
      if (clearer && (kings || (cropped && aligned && !scan.reliable))) scan = candidate
    } else if (kings || clearer || !supportedPieces(scan)) scan = candidate
  }
  const nearSquare = Math.abs(image.width - image.height) / Math.min(image.width, image.height) < 0.22
  const needsFallback = () => !scan || (!verified(scan) &&
    (!bothKings(scan.placement) || (cropped && !scan.reliable)))
  if (cropped || nearSquare) {
    await consider({ x0: 0, y0: 0, x1: image.width, y1: image.height }, true)
  }
  if (clip && !verified(scan)) {
    const read = await readClipped()
    if (read) return read
  }
  if (needsFallback()) {
    for (const bounds of autoGuesses(image)) {
      await consider(bounds)
      if (!needsFallback()) break
    }
  }
  if (!supportedPieces(scan) || missingBorder(image, scan.corners)) return null
  if (verified(scan)) return scan
  if (!cropped && (!bothKings(scan.placement) || scan.minConfidence < CLEAR_CROP)) return null
  if (!bothKings(scan.placement) && scan.minConfidence < SUPPORTED_PIECE) return null
  return markCropForReview(scan, false)
}
