// Board finding for BetterTile. Written for this package; it shares no code with other board finders.
//
// A chessboard is an 8 x 8 grid whose neighbouring squares always differ in the same direction:
// each light square is brighter than the dark squares next to it, everywhere on the board.
// `findBoards` scores candidate squares by how consistently that holds across the 112 pairs of
// neighbouring squares, using mean brightness per square from an integral image. Pieces, coordinates
// and textures flip some pairs, so the score is a vote and not an exact test. `readBoard` then asks
// the CNN to read the best few candidates and keeps the plausible one it is most sure about.
import { decodeBoard, LABELS, sampleTiles, smoothTiles, TILE_SIZE } from './board.js'
import { coordinateOrientation } from './coordinates.js'
import { alignedGrid, clippedGrid, missingBorder, projectedGrid } from './grid.js'

// Squares whose confidence is below this are flagged for the user to check.
export const UNCERTAIN_BELOW = 0.98
// Recheck borderline predictions before deciding whether to ask for review.
const RECHECK_BELOW = 0.985
// Keep crop recovery separate from the stricter threshold for reviewing
// a specific tile. A partial board can still be useful for manual edits.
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
  // Keep the original view for color-capable models without making a second copy.
  return { data, width, height, rgba }
}

function sampleGrid(image, bounds, classifier, indices) {
  const sample = classifier.supportsContext ? smoothTiles : sampleTiles
  return sample(image, bounds, indices, Boolean(classifier.supportsRgb && image.rgba))
}

function integral(data, width, height) {
  const stride = width + 1
  const table = new Float64Array(stride * (height + 1))
  for (let y = 0; y < height; y++) {
    let row = 0
    for (let x = 0; x < width; x++) {
      row += data[y * width + x]
      table[(y + 1) * stride + x + 1] = table[y * stride + x + 1] + row
    }
  }
  return { table, stride }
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

const cells = new Float64Array(64)
const edges = new Float64Array(9)

function box({ table, stride }, x0, y0, x1, y1) {
  const left = Math.round(x0), right = Math.max(Math.round(x1), left + 1)
  const top = Math.round(y0), bottom = Math.max(Math.round(y1), top + 1)
  return (table[bottom * stride + right] - table[bottom * stride + left] - table[top * stride + right] + table[top * stride + left]) /
    ((right - left) * (bottom - top))
}

// Neighbour-agreement score in [0, 1] for a square board with top-left (x, y) and side L.
// A square's brightness is read from patches near its four corners, where pieces rarely reach.
function agreement(sums, x, y, L) {
  const side = L / 8
  const patch = Math.max(1, side * 0.2)
  const inset = side * 0.06
  for (let i = 0; i <= 8; i++) edges[i] = i * side
  for (let r = 0; r < 8; r++) {
    const top = y + edges[r] + inset
    const bottom = y + edges[r + 1] - inset - patch
    for (let c = 0; c < 8; c++) {
      const left = x + edges[c] + inset
      const right = x + edges[c + 1] - inset - patch
      cells[r * 8 + c] = (
        box(sums, left, top, left + patch, top + patch) + box(sums, right, top, right + patch, top + patch) +
        box(sums, left, bottom, left + patch, bottom + patch) + box(sums, right, bottom, right + patch, bottom + patch)
      ) / 4
    }
  }
  // d = light-minus-dark orientation: even squares minus their neighbours.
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
  // The vote decides; the mean contrast breaks ties so the grid settles on the exact alignment.
  const flip = vote < 0 ? -1 : 1
  return Math.abs(vote) / 112 + 0.1 * Math.max(0, flip * contrast) / (112 * 255)
}

// How sharply brightness flips across the 14 inner grid lines of a square board, in [0, 255].
// The neighbour vote above is flat for any shift smaller than the corner inset, so it only places a
// board to within a tenth of a square. Square edges are sharp, so this score peaks at the exact grid.
// Each line is read in short strips beside the square corners, away from where pieces usually sit.
function edgeScore(sums, x, y, L, axis) {
  const side = L / 8
  const strip = Math.max(1, Math.round(side * 0.06))
  const near = side * 0.08, far = side * 0.3
  let total = 0
  for (let line = 1; line < 8; line++) {
    const at = (axis ? y : x) + line * side
    for (let k = 0; k < 8; k++) {
      const start = (axis ? x : y) + k * side
      const sign = (line + k) % 2 ? 1 : -1
      for (const [a, b] of [[start + near, start + far], [start + side - far, start + side - near]]) {
        const before = axis ? box(sums, a, at - strip, b, at) : box(sums, at - strip, a, at, b)
        const after = axis ? box(sums, a, at, b, at + strip) : box(sums, at, a, at + strip, b)
        total += sign * (before - after)
      }
    }
  }
  return total / (7 * 8 * 2)
}

// Search shifts and sizes within about a third of a square for the grid with the sharpest edges.
// Repeats the search from where it landed: a start more than a third of a square off can stop on a
// partial match, and searching again from there reaches the real grid.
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
  // Vertical lines depend on x and L, horizontal ones on y and L: search each axis on its own.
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

// Brightness jump from just inside the board to just outside it. A window shifted by a whole
// file still looks like a checkerboard, but one of its four sides then sits on the grid instead
// of the frame, so this score is what prefers the true 8 x 8 over a 7 x 8 crop of it.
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

// How much the checker pattern continues past each side of a board, in [0, 4]. A window shifted by
// a whole square has real squares just outside one side, which keep alternating in step with the
// board; a true board edge has page background there. Patches sit near square corners, like in
// `agreement`, so pieces rarely affect them.
function continuation(sums, x, y, L, width, height) {
  const side = L / 8
  const patch = Math.max(1, side * 0.2)
  const inset = side * 0.06
  const cell = (r, c) => {
    const top = y + r * side + inset, left = x + c * side + inset
    const bottom = y + (r + 1) * side - inset - patch, right = x + (c + 1) * side - inset - patch
    return (box(sums, left, top, left + patch, top + patch) + box(sums, right, top, right + patch, top + patch) +
      box(sums, left, bottom, left + patch, bottom + patch) + box(sums, right, bottom, right + patch, bottom + patch)) / 4
  }
  // Orientation of the board: +1 when square (0, 0) is the brighter one.
  let orient = 0
  for (let k = 0; k < 7; k++) orient += (cell(0, k) - cell(0, k + 1)) * (k % 2 ? -1 : 1) + (cell(k, 0) - cell(k + 1, 0)) * (k % 2 ? -1 : 1)
  const flip = orient < 0 ? -1 : 1
  let total = 0
  // Only pairs along the outside row count: page background next to a true edge is flat, so it
  // casts no votes, while squares beyond a shifted window alternate just like the board does.
  const sides = [
    [k => [-1, k], y - side >= 0],
    [k => [8, k], y + L + side <= height],
    [k => [k, -1], x - side >= 0],
    [k => [k, 8], x + L + side <= width],
  ]
  for (const [outside, fits] of sides) {
    if (!fits) continue
    let vote = 0
    for (let k = 0; k < 7; k++) {
      const [r, c] = outside(k)
      const [nr, nc] = outside(k + 1)
      const sign = ((r + c) % 2 + 2) % 2 ? -flip : flip
      if ((cell(r, c) - cell(nr, nc)) * sign > NOISE) vote++
    }
    // Text and panels beside a board vary too; only a nearly unbroken checker pattern counts.
    if (vote >= 6) total++
  }
  return total
}

// Edge rows and columns of the window that do not alternate at all, in [0, 4]. Reads `cells` as
// left by the last `agreement` call. A window shifted by a square onto page chrome has one such row.
function deadEdges() {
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
  const dead = deadEdges()
  const frame = frameContrast(sums, board.x, board.y, board.L, width, height)
  const extends_ = continuation(sums, board.x, board.y, board.L, width, height)
  return { ...board, agree, frame, extends: extends_, dead, score: agree + 2.4 * frame - 0.8 * extends_ - 0.5 * dead }
}

function sizeVariants(board, width, height, minSide) {
  const s = Math.round(board.L / 8)
  return [
    board,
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
  const coarse = integral(small.data, small.width, small.height)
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

  const fine = factor === 1 ? coarse : integral(image.data, width, height)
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

// A lone advanced pawn can cross the opposing pawns. If the kings still
// occupy opposite back ranks on a crowded board, use the distribution of
// all pieces as a tiebreaker. Keep the warning even when both cues agree.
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
export function orientPlacement(placement, { image, bounds } = {}) {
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
  // Screen rows grow downward: White at the bottom means White's mean row is the larger one.
  const gap = seen.P && seen.p ? total.P / seen.P - total.p / seen.p : 0
  // Two passed pawns can both be closer to promotion than to their
  // starting rank. Printed coordinates are a better cue in pawn races.
  const ambiguous = Math.min(seen.P, seen.p) <= 2 || Math.abs(gap) < 1.5
  const assisted = image && bounds
  const printed = assisted ? coordinateOrientation(sampleTiles(image, bounds)) : null
  const hint = ambiguous ? printed : null
  const kings = assisted && !printed ? oppositeKings(placement, rows) : null
  const fallback = ambiguous && seen.P && seen.p ? backRankHint(kings, rows) : null
  const side = hint ?? fallback ?? (gap < 0 ? 'black' : 'white')
  // Several passed pawns can cross, too. If no printed labels settle it,
  // flag a pawn order at odds with both kings on opposite back ranks.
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
  // Score every CNN read. A colour-flip can turn a knight into a second king, so the true window may
  // fail the both-kings test while a shifted window luckily has one king each. Grid score is the
  // gap between those (true boards land near 2, shifts near 1); kings and confidence are tie-breaks.
  let best = null
  let bestQuality = -Infinity
  // Keep the multi-candidate search for faint, small or ambiguous grids.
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

function argmax(values, offset) {
  let best = 0
  for (let i = 1; i < LABELS.length; i++) {
    if (values[offset + i] > values[offset + best]) best = i
  }
  return best
}

// Only resample uncertain tiles. The shifted views usually share one WASM
// call. Clamped sampling also works when a board touches an image edge.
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
    views.set(sampleGrid(image, bounds, classifier, indices), k * stride)
  }
  // Give every shifted tile the same lighting and style context as the
  // original. Cap each call at 64 extra views, even on a blurred board.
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
  // Keep a well-centered piece from being outvoted by edge pixels
  // in the shifted crops. Still flag disagreements for review.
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

// Try the whole frame, the inscribed square and a few insets when the grid is weak.
// Once a grid is verified, keep its shifted-view corrections and warnings. A
// few extra pixels of padding in a manual selection can hide a faint piece.
export async function readRegion(image, classifier, { cropped = false, limit, onCandidate } = {}) {
  const clip = cropped && clippedGrid(image)
  const readClipped = async () => {
    if (missingBorder(image, clip)) return null
    onCandidate?.({ ...clip, score: 0 })
    const raw = await readCandidate(image, classifier, clip)
    const read = await finishCandidate(image, classifier, raw)
    return /[a-z]/i.test(read.placement) ? markCropForReview(read, true) : null
  }
  // All seven inner lines can locate a partly cropped grid even when
  // stretching the selection to eight squares passes the usual checks.
  // Ignore subpixel and rounding differences on an intact board.
  if (clip && Math.max(-clip.x0, -clip.y0, clip.x1 - image.width, clip.y1 - image.height)
      >= Math.max(3, (clip.x1 - clip.x0) / 64)) return readClipped()
  const first = await readBoard(image, classifier, { limit, onCandidate })
  const verified = read => read && (read.gridScore >= 1.2 || alignedGrid(image, read.corners))
  // The multi-window finder checks grid agreement independently. Dimming
  // or arrows can obscure the sampled corners even on a complete read.
  if (!cropped && first?.plausible && first.meanConfidence >= CLEAR_CROP && supportedPieces(first)) return first
  if (verified(first)) return supportedPieces(first) ? first : null
  let scan = null
  const key = ({ x0, y0, x1, y1 }) => [x0, y0, x1, y1].join(',')
  const tried = new Set()
  const consider = async (corners, viaCrop = false) => {
    const id = key(corners)
    if (tried.has(id)) return
    tried.add(id)
    // Only allow gridless insets when a manual selection already shows pieces.
    const aligned = alignedGrid(image, corners)
    if (!viaCrop && !aligned && !(cropped && supportedPieces(scan))) return
    let candidate
    if (first && key(first.corners) === id) {
      candidate = first
    } else {
      onCandidate?.({ ...corners, score: 0 })
      const raw = await readCandidate(image, classifier, corners)
      // Avoid shifted rechecks on weak guesses with no plausible game.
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
