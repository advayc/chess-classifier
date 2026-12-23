import { decodeBoard, LABELS, smoothTiles, TILE_SIZE } from './board.js'
import { isPlausible, orientPlacement, rgbaToGray, UNCERTAIN_BELOW } from './detect.js'
import { rankHint } from './ranks.js'
import { photoProjection } from './projection.js'

function summedArea({ width, height, data }) {
  const stride = width + 1
  const sum = new Float64Array(stride * (height + 1))
  for (let y = 0; y < height; y++) {
    let row = 0
    for (let x = 0; x < width; x++) {
      row += data[y * width + x]
      sum[(y + 1) * stride + x + 1] = row + sum[y * stride + x + 1]
    }
  }
  return sum
}

// At a crossing, both diagonals have matching colours. For rotated
// boards, sample north/east/south/west instead of the four quadrants.
function intersections({ width, height }, sum, diagonal) {
  const size = Math.min(width, height)
  const radius = Math.max(2, Math.round(size / 110))
  const stride = width + 1
  const down = radius * stride
  const patch = i => sum[i] + sum[i + radius + down] - sum[i + radius] - sum[i + down]
  const edge = diagonal ? 2 * radius : radius
  const half = Math.floor(radius / 2) * (stride + 1)
  const offsets = diagonal ? [-half - down, -half + radius, -half - radius, -half + down] :
    [-radius - down, -down, -radius, 0]
  const threshold = 8 * radius ** 2
  const bin = Math.max(1, Math.floor(size / 64))
  const cols = Math.ceil(width / bin)
  const candidates = []
  for (let y = edge; y <= height - edge; y++) {
    for (let x = edge; x <= width - edge; x++) {
      const i = y * stride + x
      const a = patch(i + offsets[0]), b = patch(i + offsets[1])
      const c = patch(i + offsets[2]), d = patch(i + offsets[3])
      const light = a + d > b + c
      const score = light ? Math.min(a, d) - Math.max(b, c) : Math.min(b, c) - Math.max(a, d)
      if (score <= threshold) continue
      const k = Math.floor(y / bin) * cols + Math.floor(x / bin)
      if (!candidates[k] || candidates[k].score < score) candidates[k] = { x, y, light, score }
    }
  }
  const points = []
  for (const p of candidates.filter(Boolean).sort((a, b) => b.score - a.score)) {
    if (points.every(q => (q.x - p.x) ** 2 + (q.y - p.y) ** 2 > (size / 32) ** 2)) points.push(p)
    if (points.length === 90) break
  }
  for (const p of points) p.score /= radius ** 2
  return points
}

// Fit the eight free coefficients of a perspective transform to the internal grid.
function fit(matches) {
  const matrix = Array.from({ length: 8 }, () => new Float64Array(9))
  function add(row) {
    for (let i = 0; i < 8; i++) {
      for (let j = 0; j < 9; j++) matrix[i][j] += row[i] * row[j]
    }
  }
  for (const { u, v, x, y } of matches) {
    add([u, v, 1, 0, 0, 0, -u * x, -v * x, x])
    add([0, 0, 0, u, v, 1, -u * y, -v * y, y])
  }
  for (let i = 0; i < 8; i++) {
    for (let j = i + 1; j < 8; j++) {
      if (Math.abs(matrix[j][i]) > Math.abs(matrix[i][i])) [matrix[i], matrix[j]] = [matrix[j], matrix[i]]
    }
    const pivot = matrix[i][i]
    if (Math.abs(pivot) < 1e-8) return null
    for (let k = i; k < 9; k++) matrix[i][k] /= pivot
    for (let j = 0; j < 8; j++) {
      if (j === i) continue
      const scale = matrix[j][i]
      for (let k = i; k < 9; k++) matrix[j][k] -= scale * matrix[i][k]
    }
  }
  const [a, b, c, d, e, f, g, h] = matrix.map(row => row[8])
  if (Math.abs(g) + Math.abs(h) > 0.12) return null
  return (u, v) => {
    const w = 1 + u * g + v * h
    return [(a * u + b * v + c) / w, (d * u + e * v + f) / w]
  }
}

function parity(light, u, v) {
  return (u + v) % 2 === 0 ? light : !light
}

function spansGrid(matches) {
  return [-3, 3].every(k => matches.some(p => p.u === k) && matches.some(p => p.v === k))
}

function refine(points, matches, light, step, extent, tolerances) {
  for (const tolerance of tolerances) {
    const project = fit(matches)
    if (!project) return []
    matches = []
    for (let u = -extent; u <= extent; u++) {
      for (let v = -extent; v <= extent; v++) {
        const [x, y] = project(u, v)
        const p = points.find(p => p.light === parity(light, u, v) &&
          (p.x - x) ** 2 + (p.y - y) ** 2 < (step * tolerance) ** 2)
        if (p) matches.push({ u, v, x: p.x, y: p.y })
      }
    }
    if (matches.length < 14) return []
  }
  return matches
}

function fitBoard(image, matches, light, margin) {
  if (matches.length < 20 || !spansGrid(matches)) return null
  const project = fit(matches)
  if (!project) return null
  for (const u of [-4, 4]) for (const v of [-4, 4]) {
    const [x, y] = project(u, v)
    if (x < -margin || x > image.width + margin || y < -margin || y > image.height + margin) return null
  }
  return light ? project : (u, v) => project(v, -u)
}

function grid(image, points) {
  const size = Math.min(image.width, image.height)
  let best = 0, matches, light, step
  for (const center of points) {
    for (const right of points) {
      if (center.light === right.light) continue
      const dx = right.x - center.x, dy = right.y - center.y
      const area = dx * dx + dy * dy
      if (dx < size / 22 || dx > size / 7 || Math.abs(dy) > dx * 0.6) continue
      const hits = []
      let score = 0
      for (const p of points) {
        const x = p.x - center.x, y = p.y - center.y
        const col = (x * dx + y * dy) / area, row = (y * dx - x * dy) / area
        const u = Math.round(col), v = Math.round(row)
        if (Math.abs(u) > 3 || Math.abs(v) > 3 || p.light !== parity(center.light, u, v)) continue
        const error = (u - col) ** 2 + (v - row) ** 2
        if (error > 0.09) continue
        hits.push({ u, v, x: p.x, y: p.y })
        score += 1 - 5 * error
      }
      if (score > best) {
        best = score
        matches = hits
        light = center.light
        step = Math.sqrt(area)
      }
    }
  }
  if (best < 15) return null
  matches = refine(points, matches, light, step, 3, [0.22, 0.12, 0.07])
  return fitBoard(image, matches, light, step * 0.12)
}

// A tight crop can clip the outer edges by a few pixels. Accept the frame
// itself only when the interior intersections confirm its scale and parity.
function tightGrid({ width, height }, points) {
  const shape = width / height
  const cols = Math.abs(shape - 7 / 8) < 0.02 ? 7 : 8
  const rows = Math.abs(1 / shape - 7 / 8) < 0.02 ? 7 : 8
  if (cols === rows && Math.abs(width - height) > Math.min(width, height) * 0.0125) return null
  let votes = 0
  for (const p of points) {
    const x = p.x * cols / width, y = p.y * rows / height
    const col = Math.round(x), row = Math.round(y)
    if (col < 1 || col >= cols || row < 1 || row >= rows) continue
    if (Math.hypot(x - col, y - row) > 0.1) continue
    votes += parity(p.light, col, row) ? 1 : -1
  }
  if (Math.abs(votes) < 25) return null
  if (cols !== rows) {
    // With one missing rank/file, assume a light upper left on the
    // original board. Cropping the left or top reverses the parity.
    const left = votes < 0 ? 8 - cols : 0, top = votes < 0 ? 8 - rows : 0
    return (u, v) => [(u + 4 - left) * width / cols, (v + 4 - top) * height / rows]
  }
  const project = (u, v) => [(u + 4) * width / 8, (v + 4) * height / 8]
  return votes > 0 ? project : (u, v) => project(v, -u)
}

// Oblique views have two different spacings. Try pairs of neighbors as
// local file/rank vectors, then let a perspective fit refine that lattice.
function obliqueGrid(image, points, diagonal) {
  const size = Math.min(image.width, image.height)
  const seeds = []
  for (const origin of points) {
    const cols = [], rows = []
    for (const p of points) {
      if (origin.light === p.light) continue
      const x = p.x - origin.x, y = p.y - origin.y
      const length = Math.hypot(x, y)
      if (length < size / 28 || length > size / 5) continue
      const a = diagonal ? x + y : x
      const b = diagonal ? y - x : y
      if (a >= Math.abs(b)) cols.push({ x, y, length })
      if (b >= Math.abs(a)) rows.push({ x, y, length })
    }
    for (const col of cols) for (const row of rows) {
      const area = col.x * row.y - row.x * col.y
      if (area < 0.8 * col.length * row.length ||
        Math.max(col.length, row.length) > 2.4 * Math.min(col.length, row.length)) continue
      const matches = []
      let score = 0
      for (const p of points) {
        const x = p.x - origin.x, y = p.y - origin.y
        const a = (x * row.y - y * row.x) / area
        const b = (y * col.x - x * col.y) / area
        const u = Math.round(a), v = Math.round(b)
        if (Math.abs(u) > 3 || Math.abs(v) > 3 || parity(origin.light, u, v) !== p.light) continue
        const error = (u - a) ** 2 + (v - b) ** 2
        if (error > 0.09) continue
        score += 1 - 7 * error
        matches.push({ u, v, x: p.x, y: p.y })
      }
      if (score >= 10) seeds.push({ score, matches, light: origin.light, step: Math.sqrt(area) })
    }
  }
  let best = { count: 0, project: null }
  for (const seed of seeds.sort((a, b) => b.score - a.score).slice(0, 12)) {
    const { light, step } = seed
    const matches = refine(points, seed.matches, light, step, 4, [0.25, 0.15, 0.09])
    if (matches.length < 20 || matches.length <= best.count) continue
    // The original anchor may be one crossing away from the center.
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const hits = matches.filter(p => Math.abs(p.u - i) <= 3 && Math.abs(p.v - j) <= 3)
      if (hits.length <= best.count) continue
      const shifted = hits.map(p => ({ ...p, u: p.u - i, v: p.v - j }))
      const project = fitBoard(image, shifted, parity(light, i, j), step * 0.9)
      if (project) best = { count: hits.length, project }
    }
    if (best.count === 49) break
  }
  return best
}

function locate(image) {
  const sum = summedArea(image)
  const points = intersections(image, sum, false)
  const strong = points.filter(p => p.score > 28)
  const project = grid(image, strong) ?? tightGrid(image, points)
  if (project) return project
  const axis = obliqueGrid(image, points, false)
  if (axis.count >= 42) return axis.project
  const diagonal = obliqueGrid(image, intersections(image, sum, true), true)
  return diagonal.count > axis.count ? diagonal.project : axis.project
}

export function rectifyPhoto(image, photoCorners) {
  const { width, height, rgba } = image
  if (!rgba || rgba.length !== width * height * 4 || image.data.length !== width * height) {
    throw new RangeError('A board photo requires RGBA pixels')
  }
  let project
  if (photoCorners !== undefined) {
    const map = photoProjection(photoCorners)
    if (!map) return null
    project = (u, v) => {
      const p = map((u + 4) / 8, (v + 4) / 8)
      return [p.x * width, p.y * height]
    }
  } else {
    if (Math.min(width, height) < 160) return null
    project = locate(image)
    if (!project) return null
  }
  const clipped = new Uint16Array(64)
  const pixels = new Uint8ClampedArray(512 * 512 * 4)
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const [px, py] = project((x + 0.5) / 64 - 4, (y + 0.5) / 64 - 4)
      if (!(px >= 0 && py >= 0 && px < width && py < height)) {
        clipped[(7 - (y >> 6)) * 8 + (x >> 6)]++
        continue
      }
      const i = Math.floor(px), j = Math.floor(py)
      for (let c = 0; c < 4; c++) pixels[4 * (y * 512 + x) + c] = rgba[4 * (j * width + i) + c]
    }
  }
  const result = rgbaToGray(pixels, 512, 512)
  Object.defineProperty(result, 'project', { value: project })
  const unknown = Array.from(clipped).flatMap((count, i) => count > 0.1 * 64 * 64 ? [i] : [])
  if (unknown.length === 64) return null
  if (unknown.length) result.unknown = unknown
  return result
}

export async function readPhoto(image, classifier, { photoCorners } = {}) {
  const rectified = rectifyPhoto(image, photoCorners)
  if (!rectified) return null
  const corners = { x0: 0, y0: 0, x1: 512, y1: 512 }
  const tiles = smoothTiles(rectified, corners, undefined, true)
  // Average four views of each piece while keeping the board in the same order.
  const views = new Float32Array(tiles.length * 4)
  views.set(tiles)
  for (let turn = 1; turn < 4; turn++) {
    const tileLength = TILE_SIZE * TILE_SIZE * 3
    for (let tile = 0; tile < 64; tile++) {
      const base = turn * tiles.length + tile * tileLength
      for (let y = 0; y < TILE_SIZE; y++) {
        for (let x = 0; x < TILE_SIZE; x++) {
          const from = base - tiles.length + 3 * (y * TILE_SIZE + x)
          const to = base + 3 * (x * TILE_SIZE + TILE_SIZE - 1 - y)
          for (let c = 0; c < 3; c++) views[to + c] = views[from + c]
        }
      }
    }
  }
  // A square below 3/4 of the network's native size needs substantial
  // upsampling. Prefer the network trained for optical blur in this case.
  const [cx, cy] = rectified.project(0, 0)
  const spacing = (u, v) => {
    const [x, y] = rectified.project(u, v)
    return Math.hypot(x - cx, y - cy)
  }
  const lowResolution = Math.min(spacing(1, 0), spacing(0, 1)) < TILE_SIZE * 0.75
  const predictions = await classifier.predict(views, { rgb: true, lowResolution })
  const mean = new Float32Array(64 * LABELS.length)
  for (let i = 0; i < predictions.length; i++) mean[i % mean.length] += predictions[i] / 4
  const unknown = rectified.unknown ?? []
  for (const tile of unknown) mean.fill(0, tile * LABELS.length, (tile + 1) * LABELS.length)
  const uncertain = decodeBoard(mean).confidences.flatMap((p, i) => p < 0.9 && !unknown.includes(i) ? [i] : [])
  for (let start = 0; start < uncertain.length; start += 8) {
    const indices = uncertain.slice(start, start + 8)
    const offsets = [-4, -2, 0, 2, 4]
    const crops = offsets.flatMap(x => offsets.map(y => smoothTiles(rectified,
      { x0: x, y0: y, x1: 512 + x, y1: 512 + y }, indices, true)))
    const batch = new Float32Array(crops.length * crops[0].length)
    crops.forEach((crop, i) => batch.set(crop, i * crop.length))
    const scores = await classifier.predict(batch, { rgb: true, lowResolution })
    const stride = LABELS.length * indices.length
    const shifted = new Float32Array(stride)
    for (let i = 0; i < scores.length; i++) shifted[i % stride] += scores[i] / crops.length
    for (let i = 0; i < stride; i++) {
      const tile = indices[Math.floor(i / LABELS.length)]
      const index = tile * LABELS.length + i % LABELS.length
      mean[index] = (mean[index] + 2 * shifted[i]) / 3
    }
  }
  const result = decodeBoard(mean)
  const plausible = isPlausible(result.placement)
  // A composed position may have no meaningful pawn direction. Manual
  // corners already specify a8, h8, h1, a1, so never override their order.
  const sideHint = photoCorners ? 'white' :
    rankHint(image, rectified.project) ?? (plausible && !unknown.length ? undefined : 'white')
  const { placement: orientedPlacement, orientation } = orientPlacement(result.placement, { sideHint })
  const alternatives = result.confidences.map((confidence, tile) => {
    if (unknown.includes(tile) || confidence >= 0.9) return null
    const start = tile * LABELS.length
    const scores = mean.subarray(start, start + LABELS.length)
    const second = Array.from(scores.keys()).sort((a, b) => scores[b] - scores[a])[1]
    return scores[second] >= 0.08 ? { piece: second ? LABELS[second] : '', confidence: scores[second] } : null
  })
  return { ...result, orientedPlacement, orientation, corners, rectified, unknown, alternatives, plausible,
    reliable: plausible && result.minConfidence >= UNCERTAIN_BELOW }
}
