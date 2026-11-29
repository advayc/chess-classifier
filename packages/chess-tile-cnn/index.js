import * as ort from 'onnxruntime-web/wasm'

export const LABELS = '1KQRBNPkqrbnp'
export const TILE_SIZE = 32
const TILE_AREA = TILE_SIZE ** 2
const BOARD_SIZE = 8 * TILE_SIZE

function axis(start, end, limit) {
  return Array.from({ length: BOARD_SIZE }, (_, index) => {
    const pixel = start + (index + 0.5) * (end - start) / BOARD_SIZE - 0.5
    const left = Math.floor(pixel)
    const clamp = position => Math.max(0, Math.min(limit - 1, position))
    return [clamp(left), clamp(left + 1), pixel - left]
  })
}

export function extractTiles({ data, width, height }, { x0, y0, x1, y1 }) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 ||
      height < 1 || data.length !== width * height ||
      ![x0, y0, x1, y1].every(Number.isFinite) || x1 <= x0 || y1 <= y0) {
    throw new RangeError('Expected a grayscale image and nonempty board bounds')
  }
  const columns = axis(x0, x1, width)
  const rows = axis(y0, y1, height)
  const tiles = new Float32Array(64 * TILE_AREA)

  // Write directly to the tile batch, in screenshot A1-to-H8 order.
  for (let y = 0; y < BOARD_SIZE; y++) {
    const [top, bottom, dy] = rows[y]
    const rankStart = (7 - Math.floor(y / TILE_SIZE)) * 8 * TILE_AREA
    const rowStart = (y % TILE_SIZE) * TILE_SIZE
    for (let x = 0; x < BOARD_SIZE; x++) {
      const [left, right, dx] = columns[x]
      const upper = data[top * width + left] * (1 - dx) + data[top * width + right] * dx
      const lower = data[bottom * width + left] * (1 - dx) + data[bottom * width + right] * dx
      const index = rankStart + Math.floor(x / TILE_SIZE) * TILE_AREA + rowStart + x % TILE_SIZE
      tiles[index] = (upper * (1 - dy) + lower * dy) / 255
    }
  }
  return tiles
}

export function decodeBoard(probabilities) {
  if (probabilities.length !== 64 * LABELS.length) {
    throw new RangeError('Board decoding requires probabilities for 64 tiles')
  }
  const confidences = []
  const ranks = Array.from({ length: 8 }, () => '')
  for (let tile = 0; tile < 64; tile++) {
    const start = tile * LABELS.length
    let best = 0
    for (let label = 1; label < LABELS.length; label++) {
      if (probabilities[start + label] > probabilities[start + best]) best = label
    }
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

export async function createTileClassifier(source) {
  const session = await ort.InferenceSession.create(source, { executionProviders: ['wasm'] })
  return {
    async predict(tiles) {
      if (!tiles.length || tiles.length % TILE_AREA) {
        throw new RangeError('Expected one or more contiguous 32 × 32 tiles')
      }
      const input = new ort.Tensor('float32', tiles, [tiles.length / TILE_AREA, TILE_AREA])
      const { probs } = await session.run({ tiles: input })
      return probs.data
    },
    dispose: () => session.release(),
  }
}
