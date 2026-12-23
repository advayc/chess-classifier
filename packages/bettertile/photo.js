import { decodeBoard, LABELS, smoothTiles, TILE_SIZE } from './board.js'
import { isPlausible, rgbaToGray, UNCERTAIN_BELOW } from './detect.js'

// At a grid intersection both diagonals have matching colours. Use the
// weakest of the four transitions to suppress individual edges and pieces.
function intersections({ width, height, data }) {
  const size = Math.min(width, height)
  const radius = Math.max(2, Math.round(size / 110))
  const stride = width + 1
  const sum = new Float64Array(stride * (height + 1))
  for (let y = 0; y < height; y++) {
    let row = 0
    for (let x = 0; x < width; x++) {
      row += data[y * width + x]
      sum[(y + 1) * stride + x + 1] = row + sum[y * stride + x + 1]
    }
  }
  const down = radius * stride
  const patch = i => sum[i] + sum[i + radius + down] - sum[i + radius] - sum[i + down]
  const candidates = []
  for (let y = radius; y <= height - radius; y++) {
    for (let x = radius; x <= width - radius; x++) {
      const i = y * stride + x
      const a = patch(i - radius - down), b = patch(i - down)
      const c = patch(i - radius), d = patch(i)
      const light = a + d > b + c
      const score = light ? Math.min(a, d) - Math.max(b, c) : Math.min(b, c) - Math.max(a, d)
      if (score > 28 * radius ** 2) candidates.push({ x, y, light, score })
    }
  }
  const points = []
  for (const p of candidates.sort((a, b) => b.score - a.score)) {
    if (points.every(q => (q.x - p.x) ** 2 + (q.y - p.y) ** 2 > (size / 32) ** 2)) points.push(p)
    if (points.length === 90) break
  }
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
  for (const tolerance of [0.22, 0.12, 0.07]) {
    const project = fit(matches)
    if (!project) return null
    matches = []
    for (let u = -3; u <= 3; u++) {
      for (let v = -3; v <= 3; v++) {
        const [x, y] = project(u, v)
        const p = points.find(p => p.light === parity(light, u, v) &&
          (p.x - x) ** 2 + (p.y - y) ** 2 < (step * tolerance) ** 2)
        if (p) matches.push({ u, v, x: p.x, y: p.y })
      }
    }
    if (matches.length < 20) return null
  }
  const project = fit(matches)
  if (!project) return null
  for (const u of [-4, 4]) for (const v of [-4, 4]) {
    const [x, y] = project(u, v)
    if (x < -0.12 * step || x > image.width + 0.12 * step || y < -0.12 * step || y > image.height + 0.12 * step) return null
  }
  return light ? project : (u, v) => project(v, -u)
}

// A tight crop can clip the outer edges by a few pixels. Accept the frame
// itself only when the interior intersections confirm its scale and parity.
function tightGrid({ width, height }, points) {
  if (Math.abs(width - height) > Math.min(width, height) * 0.05) return null
  let votes = 0
  for (const p of points) {
    const x = p.x * 8 / width, y = p.y * 8 / height
    const col = Math.round(x), row = Math.round(y)
    if (col < 1 || col > 7 || row < 1 || row > 7) continue
    if (Math.hypot(x - col, y - row) > 0.1) continue
    votes += parity(p.light, col, row) ? 1 : -1
  }
  if (Math.abs(votes) < 25) return null
  const project = (u, v) => [(u + 4) * width / 8, (v + 4) * height / 8]
  return votes > 0 ? project : (u, v) => project(v, -u)
}

export function rectifyPhoto(image) {
  const { width, height, rgba } = image
  if (!rgba || rgba.length !== width * height * 4 || image.data.length !== width * height) {
    throw new RangeError('A board photo requires RGBA pixels')
  }
  if (Math.min(width, height) < 160) return null
  const points = intersections(image)
  const project = grid(image, points) ?? tightGrid(image, points)
  if (!project) return null
  const pixels = new Uint8ClampedArray(512 * 512 * 4)
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const [px, py] = project((x + 0.5) / 64 - 4, (y + 0.5) / 64 - 4)
      const i = Math.min(width - 1, Math.max(0, Math.floor(px)))
      const j = Math.min(height - 1, Math.max(0, Math.floor(py)))
      for (let c = 0; c < 4; c++) pixels[4 * (y * 512 + x) + c] = rgba[4 * (j * width + i) + c]
    }
  }
  return rgbaToGray(pixels, 512, 512)
}

export async function readPhoto(image, classifier) {
  const rectified = rectifyPhoto(image)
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
  const predictions = await classifier.predict(views, { rgb: true })
  const mean = new Float32Array(64 * LABELS.length)
  for (let i = 0; i < predictions.length; i++) mean[i % mean.length] += predictions[i] / 4
  const uncertain = decodeBoard(mean).confidences.flatMap((p, i) => p < 0.9 ? [i] : [])
  for (let start = 0; start < uncertain.length; start += 8) {
    const indices = uncertain.slice(start, start + 8)
    const offsets = [-4, -2, 0, 2, 4]
    const crops = offsets.flatMap(x => offsets.map(y => smoothTiles(rectified,
      { x0: x, y0: y, x1: 512 + x, y1: 512 + y }, indices, true)))
    const batch = new Float32Array(crops.length * crops[0].length)
    crops.forEach((crop, i) => batch.set(crop, i * crop.length))
    const scores = await classifier.predict(batch, { rgb: true })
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
  return { ...result, corners, rectified, plausible, reliable: plausible && result.minConfidence >= UNCERTAIN_BELOW }
}
