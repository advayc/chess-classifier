// Board finding for BetterTile. Written for this package; it shares no code with other board finders.
//
// A chessboard is an 8 x 8 grid whose neighbouring squares always differ in the same direction:
// each light square is brighter than the dark squares next to it, everywhere on the board.
// `findBoards` scores candidate squares by how consistently that holds across the 112 pairs of
// neighbouring squares, using mean brightness per square from an integral image. Pieces, coordinates
// and textures flip some pairs, so the score is a vote and not an exact test. `readBoard` then asks
// the CNN to read the best few candidates and keeps the plausible one it is most sure about.
import { decodeBoard, extractTiles } from './board.js'

// Squares whose confidence is below this are flagged for the user to check.
export const UNCERTAIN_BELOW = 0.7
const UNSTABLE = 0.5 // confidence shown for a square whose label changes under a small shift

const NOISE = 3 // brightness levels (0-255) below which two squares count as equal
const COARSE_SIDE = 480 // longest image side used for the first search

export function rgbaToGray(rgba, width, height) {
  const data = new Float32Array(width * height)
  for (let i = 0, p = 0; i < data.length; i++, p += 4) {
    const alpha = rgba[p + 3] / 255
    data[i] = (0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]) * alpha + 255 * (1 - alpha)
  }
  return { data, width, height }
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

const expand = placement => placement.replace(/\//g, '').replace(/\d/g, digit => '1'.repeat(Number(digit)))

const bothKings = placement => count(placement, 'K') === 1 && count(placement, 'k') === 1

export function isPlausible(placement) {
  if (!bothKings(placement)) return false
  const white = [...placement].filter(char => /[KQRBNP]/.test(char))
  const black = [...placement].filter(char => /[kqrbnp]/.test(char))
  return white.length <= 16 && black.length <= 16 && white.length + black.length <= 32 &&
    count(placement, 'P') <= 8 && count(placement, 'p') <= 8
}

/**
 * Put White at the bottom. `placement` is the first FEN field as it appears on screen.
 * Pawns only move forward, so White's pawns sit on lower ranks than Black's in a normal position.
 * If they sit higher on screen, rotate 180 degrees. Without pawns of both colours the screenshot does
 * not say which side is at the bottom, so the read stays as is.
 */
export function orientPlacement(placement) {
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
  if (!seen.P || !seen.p) return { placement, orientation: 'white' }
  // Screen rows grow downward: White at the bottom means White's mean row is the larger one.
  if (total.P / seen.P >= total.p / seen.p) return { placement, orientation: 'white' }
  const rotated = rows.slice().reverse().map(rank => [...rank].reverse().join('')).join('/')
    .replace(/\.+/g, run => String(run.length))
  return { placement: rotated, orientation: 'black' }
}

/**
 * Find and read the board in a grayscale screenshot.
 * `classifier` is the object from createTileClassifier. Returns the best read, or null when no
 * candidate region looks like a board.
 */
export async function readBoard(image, classifier, { limit = 6, onCandidate } = {}) {
  const read = async (bounds, gridScore = 0) => {
    const probabilities = await classifier.predict(extractTiles(image, bounds))
    const result = { ...decodeBoard(probabilities), probabilities }
    const plausible = isPlausible(result.placement)
    const corners = { x0: bounds.x0, y0: bounds.y0, x1: bounds.x1, y1: bounds.y1 }
    return {
      ...result, corners, plausible,
      reliable: plausible && result.minConfidence >= UNCERTAIN_BELOW,
      gridScore,
    }
  }
  // Score every CNN read. A colour-flip can turn a knight into a second king, so the true window may
  // fail the both-kings test while a shifted window luckily has one king each. Grid score is the
  // gap between those (true boards land near 2, shifts near 1); kings and confidence are tie-breaks.
  let best = null
  let bestQuality = -Infinity
  for (const bounds of findBoards(image, { limit })) {
    onCandidate?.(bounds)
    const candidate = await read(bounds, bounds.score)
    const quality = 3 * bounds.score + (bothKings(candidate.placement) ? 1 : 0) + candidate.meanConfidence
    if (quality > bestQuality) {
      best = candidate
      bestQuality = quality
    }
    if (candidate.plausible && candidate.meanConfidence >= 0.92 && bounds.score >= 1.5) break
  }
  if (!best) return best

  // snapToGrid already put the grid on the square edges, to the pixel. Moving it further to make the
  // CNN more confident drifts it off the edges, so the grid stays where the finder put it.
  // The final read averages the CNN over the grid and four one-pixel shifts of it, which settles
  // squares the network is torn on. A square whose label changes under a shift is flagged.
  if (bothKings(best.placement)) {
    const { x0, y0, x1 } = best.corners
    const side = x1 - x0
    const wobble = Math.max(1, Math.round(side / 200))
    const reads = [best]
    for (const [dx, dy] of [[wobble, 0], [-wobble, 0], [0, wobble], [0, -wobble]]) {
      const nx = x0 + dx, ny = y0 + dy
      if (nx < 0 || ny < 0 || nx + side > image.width || ny + side > image.height) continue
      reads.push(await read({ x0: nx, y0: ny, x1: nx + side, y1: ny + side }, best.gridScore))
    }
    const mean = new Float32Array(best.probabilities.length)
    for (const { probabilities } of reads) for (let i = 0; i < mean.length; i++) mean[i] += probabilities[i] / reads.length
    const averaged = decodeBoard(mean)
    const confidences = averaged.confidences.slice()
    for (const { placement } of reads) {
      const labels = expand(placement)
      const settled = expand(averaged.placement)
      for (let i = 0; i < 64; i++) {
        if (labels[i] !== settled[i]) {
          const tile = (7 - Math.floor(i / 8)) * 8 + (i % 8)
          confidences[tile] = Math.min(confidences[tile], UNSTABLE)
        }
      }
    }
    const plausible = isPlausible(averaged.placement)
    const minConfidence = Math.min(...confidences)
    best = {
      ...best, ...averaged, probabilities: mean, confidences, minConfidence, plausible,
      reliable: plausible && minConfidence >= UNCERTAIN_BELOW,
    }
  }
  return best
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

// Reads one grayscale image. When the finder is unsure, try obvious crops: the inscribed square,
// a few insets, and (for a user crop or a nearly square image) the whole frame. Kept only if the
// CNN sees one king per side. Returns null when no complete board is found. `viaCrop` marks the fallback.
export async function readRegion(image, classifier, { cropped = false, limit, onCandidate } = {}) {
  let scan = await readBoard(image, classifier, { limit, onCandidate })
  const consider = (read, corners, viaCrop = false) => {
    const plausible = isPlausible(read.placement)
    const kings = bothKings(read.placement)
    const candidate = {
      ...read, corners, plausible,
      reliable: plausible && read.minConfidence >= UNCERTAIN_BELOW,
      ...(viaCrop ? { viaCrop: true } : {}),
    }
    if (!scan) { scan = candidate; return }
    const haveKings = bothKings(scan.placement)
    const weakGrid = (scan.gridScore ?? 0) < 1.2
    if (!kings) return
    if ((!haveKings && weakGrid) || (viaCrop && cropped && candidate.meanConfidence > scan.meanConfidence + 1e-4)) {
      scan = candidate
    }
  }
  const nearSquare = Math.abs(image.width - image.height) / Math.min(image.width, image.height) < 0.22
  const needsFallback = () => !scan || (!bothKings(scan.placement) && (scan.gridScore ?? 0) < 1.2)
  if (needsFallback() && (cropped || nearSquare)) {
    const corners = { x0: 0, y0: 0, x1: image.width, y1: image.height }
    consider(decodeBoard(await classifier.predict(extractTiles(image, corners))), corners, true)
  } else if (cropped && scan && !scan.reliable) {
    const corners = { x0: 0, y0: 0, x1: image.width, y1: image.height }
    consider(decodeBoard(await classifier.predict(extractTiles(image, corners))), corners, true)
  }
  if (needsFallback()) {
    for (const bounds of autoGuesses(image)) {
      onCandidate?.(bounds)
      consider(decodeBoard(await classifier.predict(extractTiles(image, bounds))), bounds)
      if (scan && bothKings(scan.placement)) break
    }
  }
  if (!scan || (!bothKings(scan.placement) && !cropped && (scan.gridScore ?? 0) < 1.2 && scan.meanConfidence < 0.8)) return null
  return scan
}
