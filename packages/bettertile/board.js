export const LABELS = '1KQRBNPkqrbnp'
export const TILE_SIZE = 32
const TILE_AREA = TILE_SIZE ** 2
const BOARD_SIZE = 8 * TILE_SIZE

export function summedArea({ width, height, data }) {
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

function axis(start, end, limit) {
  const low = new Int32Array(BOARD_SIZE)
  const high = new Int32Array(BOARD_SIZE)
  const fraction = new Float64Array(BOARD_SIZE)
  for (let i = 0; i < BOARD_SIZE; i++) {
    const pixel = start + (i + 0.5) * (end - start) / BOARD_SIZE - 0.5
    const base = Math.floor(pixel)
    low[i] = Math.max(0, Math.min(limit - 1, base))
    high[i] = Math.max(0, Math.min(limit - 1, base + 1))
    fraction[i] = pixel - base
  }
  return { low, high, fraction }
}

export function extractTiles(image, bounds) {
  return sampleTiles(image, bounds)
}

// A large screenshot can put several source pixels under one CNN pixel.
// Four bilinear samples keep fine outlines from disappearing between samples.
// Fade the offset out near native resolution to avoid blurring small pieces.
// Callers assembling a batch can supply an empty slice of its storage.
export function smoothTiles(image, bounds, indices, rgb = false, out) {
  const { x0, y0, x1, y1 } = bounds
  const width = (x1 - x0) / BOARD_SIZE
  const height = (y1 - y0) / BOARD_SIZE
  if (Math.min(width, height) < 1.3) return sampleTiles(image, bounds, indices, rgb, out)
  const dx = Math.sqrt(width ** 2 - 1) / 4
  const dy = Math.sqrt(height ** 2 - 1) / 4
  // Accumulate into one buffer. Round each sample as if the four views
  // had been written to separate Float32Arrays before averaging.
  const view = (x, y, out) => sampleTiles(image, {
    x0: x0 + x, y0: y0 + y, x1: x1 + x, y1: y1 + y,
  }, indices, rgb, out)
  const mean = view(-dx, -dy, out)
  view(-dx, dy, mean)
  view(dx, -dy, mean)
  view(dx, dy, mean)
  for (let i = 0; i < mean.length; i++) mean[i] *= 0.25
  return mean
}

// The second pass only needs the tiles whose initial prediction was uncertain.
export function sampleTiles({ data, width, height, rgba }, { x0, y0, x1, y1 }, indices, rgb = false, out) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 ||
      height < 1 || data.length !== width * height ||
      (rgb && rgba?.length !== 4 * width * height) ||
      ![x0, y0, x1, y1].every(Number.isFinite) || x1 <= x0 || y1 <= y0) {
    throw new RangeError('Expected valid image data and nonempty board bounds')
  }
  const columns = axis(x0, x1, width)
  const rows = axis(y0, y1, height)
  const count = indices?.length ?? 64
  const channels = rgb ? 3 : 1
  const tiles = out ?? new Float32Array(count * TILE_AREA * channels)

  // Write directly to the tile batch, in screenshot A1-to-H8 order.
  for (let index = 0; index < count; index++) {
    const tile = indices ? indices[index] : index
    const firstColumn = (tile % 8) * TILE_SIZE
    const firstRow = (7 - Math.floor(tile / 8)) * TILE_SIZE
    for (let row = 0; row < TILE_SIZE; row++) {
      const y = firstRow + row
      const top = rows.low[y] * width
      const bottom = rows.high[y] * width
      const dy = rows.fraction[y]
      const firstTilePixel = index * TILE_AREA + row * TILE_SIZE
      for (let column = 0; column < TILE_SIZE; column++) {
        const x = firstColumn + column
        const left = columns.low[x]
        const right = columns.high[x]
        const dx = columns.fraction[x]
        if (rgb) {
          // Bilinear sampling after compositing alpha on white, matching rgbaToGray.
          const a = 4 * (top + left), b = 4 * (top + right)
          const c = 4 * (bottom + left), d = 4 * (bottom + right)
          const wa = rgba[a + 3] * (1 - dx) * (1 - dy)
          const wb = rgba[b + 3] * dx * (1 - dy)
          const wc = rgba[c + 3] * (1 - dx) * dy
          const wd = rgba[d + 3] * dx * dy
          for (let k = 0; k < 3; k++) {
            const ink = wa * (255 - rgba[a + k]) + wb * (255 - rgba[b + k]) +
              wc * (255 - rgba[c + k]) + wd * (255 - rgba[d + k])
            tiles[(firstTilePixel + column) * 3 + k] += Math.fround(1 - ink / 65025)
          }
          continue
        }
        const upper = data[top + left] * (1 - dx) + data[top + right] * dx
        const lower = data[bottom + left] * (1 - dx) + data[bottom + right] * dx
        tiles[firstTilePixel + column] += Math.fround((upper * (1 - dy) + lower * dy) / 255)
      }
    }
  }
  return tiles
}

export function argmax(values, offset) {
  let best = 0
  for (let i = 1; i < LABELS.length; i++) {
    if (values[offset + i] > values[offset + best]) best = i
  }
  return best
}

export function decodeBoard(probabilities) {
  if (probabilities.length !== 64 * LABELS.length) {
    throw new RangeError('Board decoding requires probabilities for 64 tiles')
  }
  const confidences = []
  const ranks = Array.from({ length: 8 }, () => '')
  for (let tile = 0; tile < 64; tile++) {
    const start = tile * LABELS.length
    const best = argmax(probabilities, start)
    ranks[7 - Math.floor(tile / 8)] += LABELS[best]
    confidences.push(probabilities[start + best])
  }

  return {
    placement: ranks.map(rank => rank.replace(/1+/g, run => String(run.length))).join('/'),
    confidences,
    minConfidence: Math.min(...confidences),
    meanConfidence: confidences.reduce((sum, confidence) => sum + confidence, 0) / 64,
  }
}
