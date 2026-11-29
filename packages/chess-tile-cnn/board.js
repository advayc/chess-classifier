export const LABELS = '1KQRBNPkqrbnp'
export const TILE_SIZE = 32
const TILE_AREA = TILE_SIZE ** 2
const BOARD_SIZE = 8 * TILE_SIZE

function axis(start, end, limit) {
  const low = new Float64Array(BOARD_SIZE)
  const high = new Float64Array(BOARD_SIZE)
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
    const top = rows.low[y] * width
    const bottom = rows.high[y] * width
    const dy = rows.fraction[y]
    const rankStart = (7 - Math.floor(y / TILE_SIZE)) * 8 * TILE_AREA
    const rowStart = (y % TILE_SIZE) * TILE_SIZE
    for (let file = 0; file < 8; file++) {
      const firstColumn = file * TILE_SIZE
      const firstTilePixel = rankStart + file * TILE_AREA + rowStart
      for (let column = 0; column < TILE_SIZE; column++) {
        const x = firstColumn + column
        const left = columns.low[x]
        const right = columns.high[x]
        const dx = columns.fraction[x]
        const upper = data[top + left] * (1 - dx) + data[top + right] * dx
        const lower = data[bottom + left] * (1 - dx) + data[bottom + right] * dx
        tiles[firstTilePixel + column] = (upper * (1 - dy) + lower * dy) / 255
      }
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
