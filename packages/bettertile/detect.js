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

function overlap(a, b) {
  const w = Math.min(a.x + a.L, b.x + b.L) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.L, b.y + b.L) - Math.max(a.y, b.y)
  if (w <= 0 || h <= 0) return 0
  return (w * h) / (a.L * a.L + b.L * b.L - w * h)
}

/**
 * Propose square board regions in a grayscale image, best first.
 * Returns { x0, y0, x1, y1, score } with exclusive right and bottom edges, in image pixels.
 */
export function findBoards(image, { limit = 4, minSide = 64 } = {}) {
  const { width, height } = image
  const factor = Math.max(1, Math.ceil(Math.max(width, height) / COARSE_SIDE))
  const small = shrink(image, factor)
  const coarse = integral(small.data, small.width, small.height)
  const smallMin = Math.max(40, Math.floor(minSide / factor))
  const found = []
  const top = Math.min(small.width, small.height)
  for (let L = smallMin; L <= top; L += Math.max(1, Math.round(L * 0.04))) {
    const step = Math.max(2, Math.floor(L / 20))
    for (let y = 0; y + L <= small.height; y += step) {
      for (let x = 0; x + L <= small.width; x += step) {
        const score = agreement(coarse, x, y, L)
        if (score > 0.45) found.push({ x, y, L, score })
      }
    }
  }
  found.sort((a, b) => b.score - a.score)
  const kept = []
  for (const candidate of found) {
    if (kept.length >= limit * 6) break
    if (kept.every(other => overlap(candidate, other) < 0.85)) kept.push(candidate)
  }

  // Refine each survivor at full resolution.
  const fine = factor === 1 ? coarse : integral(image.data, width, height)
  const out = []
  for (const candidate of kept) {
    const x = candidate.x * factor
    const y = candidate.y * factor
    const L = candidate.L * factor
    let best = { x, y, L, score: agreement(fine, x, y, L) }
    for (let step = Math.max(2, factor * 2); step >= 1; step = Math.floor(step / 2)) {
      for (let moved = true; moved;) {
        moved = false
        for (let dl = -step; dl <= step; dl += step) {
          for (let dy = -step; dy <= step; dy += step) {
            for (let dx = -step; dx <= step; dx += step) {
              const nx = best.x + dx, ny = best.y + dy, nL = best.L + dl
              if (nx < 0 || ny < 0 || nL < minSide || nx + nL > width || ny + nL > height) continue
              const score = agreement(fine, nx, ny, nL)
              if (score > best.score + 1e-9) { best = { x: nx, y: ny, L: nL, score }; moved = true }
            }
          }
        }
      }
    }
    if (best.score > 0.45) out.push(best)
  }
  out.sort((a, b) => b.score - a.score)
  const distinct = []
  for (const candidate of out) {
    if (distinct.every(other => overlap(candidate, other) < 0.5)) distinct.push(candidate)
  }
  return distinct.slice(0, limit).map(({ x, y, L, score }) => ({ x0: x, y0: y, x1: x + L, y1: y + L, score }))
}

const count = (placement, piece) => [...placement].filter(char => char === piece).length

export function isPlausible(placement) {
  return count(placement, 'K') === 1 && count(placement, 'k') === 1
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
export async function readBoard(image, classifier, { limit = 4, onCandidate } = {}) {
  const read = async bounds => {
    const result = decodeBoard(await classifier.predict(extractTiles(image, bounds)))
    const plausible = isPlausible(result.placement)
    const corners = { x0: bounds.x0, y0: bounds.y0, x1: bounds.x1, y1: bounds.y1 }
    return { ...result, corners, plausible, reliable: plausible && result.minConfidence >= UNCERTAIN_BELOW }
  }
  // Candidates arrive best grid first. The first one that reads as a position (one king per side) wins:
  // a shifted window further down the list can read confidently and still be the wrong place.
  // If none is plausible, keep the read the CNN is surest about.
  let best = null
  for (const bounds of findBoards(image, { limit })) {
    onCandidate?.(bounds)
    const candidate = await read(bounds)
    if (candidate.plausible) { best = candidate; break }
    if (!best || candidate.meanConfidence > best.meanConfidence) best = candidate
  }
  if (!best?.plausible) return best

  // The grid search lands within a few pixels. Nudge the square while the CNN gets more sure.
  for (let step = 2; step >= 1; step--) {
    for (let moved = true, rounds = 0; moved && rounds < 3; rounds++) {
      moved = false
      const { x0, y0, x1 } = best.corners
      const side = x1 - x0
      for (const [dx, dy, dl] of [[-step, 0, 0], [step, 0, 0], [0, -step, 0], [0, step, 0], [0, 0, -step], [0, 0, step]]) {
        const nx = x0 + dx, ny = y0 + dy, nl = side + dl
        if (nx < 0 || ny < 0 || nx + nl > image.width || ny + nl > image.height) continue
        const candidate = await read({ x0: nx, y0: ny, x1: nx + nl, y1: ny + nl })
        if (candidate.plausible && candidate.meanConfidence > best.meanConfidence + 1e-4) {
          best = candidate
          moved = true
          break
        }
      }
    }
  }
  // A square whose label changes when the board moves a pixel or two is not one to trust: flag it.
  if (best.plausible) {
    const { x0, y0, x1 } = best.corners
    const side = x1 - x0
    const wobble = Math.max(1, Math.round(side / 200))
    const expand = placement => placement.replace(/\//g, '').replace(/\d/g, digit => '1'.repeat(Number(digit)))
    const labels = expand(best.placement)
    const confidences = best.confidences.slice()
    for (const [dx, dy] of [[wobble, 0], [-wobble, 0], [0, wobble], [0, -wobble]]) {
      const nx = x0 + dx, ny = y0 + dy
      if (nx < 0 || ny < 0 || nx + side > image.width || ny + side > image.height) continue
      const other = expand((await read({ x0: nx, y0: ny, x1: nx + side, y1: ny + side })).placement)
      for (let i = 0; i < 64; i++) {
        if (other[i] !== labels[i]) {
          const tile = (7 - Math.floor(i / 8)) * 8 + (i % 8)
          confidences[tile] = Math.min(confidences[tile], UNSTABLE)
        }
      }
    }
    const minConfidence = Math.min(...confidences)
    best = { ...best, confidences, minConfidence, reliable: minConfidence >= UNCERTAIN_BELOW }
  }
  return best
}

// Reads one grayscale image. When the image is a user crop and the finder is unsure, the whole crop
// is read as the board, kept only if it holds exactly one king per side and the CNN is at least as
// sure as the finder was. Returns null when no complete board is found. `viaCrop` marks the fallback.
export async function readRegion(image, classifier, { cropped = false, limit, onCandidate } = {}) {
  let scan = await readBoard(image, classifier, { limit, onCandidate })
  if ((!scan || !scan.reliable) && cropped) {
    const corners = { x0: 0, y0: 0, x1: image.width, y1: image.height }
    const read = decodeBoard(await classifier.predict(extractTiles(image, corners)))
    const plausible = isPlausible(read.placement)
    if (!scan || (plausible && (!scan.plausible || read.meanConfidence >= scan.meanConfidence))) {
      scan = { ...read, corners, plausible, reliable: plausible && read.minConfidence >= UNCERTAIN_BELOW, viaCrop: true }
    }
  }
  if (!scan || (!scan.plausible && !cropped)) return null
  return scan
}
