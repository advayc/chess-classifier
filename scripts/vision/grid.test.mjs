import assert from 'node:assert/strict'
import { test } from 'node:test'
import { extractTiles, findBoards, LABELS, readBoard, readRegion, rgbaToGray, UNCERTAIN_BELOW } from '@advayc/bettertile'
import { sampleTiles, smoothTiles } from '../../packages/bettertile/board.js'
import { projectedGrid } from '../../packages/bettertile/grid.js'
import { boardTextures, pieceThemes, randomFromSeed, renderPage } from '../../packages/bettertile/training/site-boards.mjs'
import sharp from 'sharp'

function checker({ width = 890, height = 651, side = 444, x = 137, y = 116, inverted = false } = {}) {
  const data = new Float32Array(width * height).fill(29)
  const edge = i => Math.round(i * side / 8)
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const value = ((r + c) % 2 === 0) !== inverted ? 202 : 116
      for (let row = y + edge(r); row < y + edge(r + 1); row++) {
        data.fill(value, row * width + x + edge(c), row * width + x + edge(c + 1))
      }
    }
  }
  return { data, width, height }
}

test('the projected grid resolves a fractional square and a strong frame without losing a file', () => {
  for (const inverted of [false, true]) {
    const image = checker({ inverted })
    for (let r = 0; r < image.height; r++) image.data.fill(250, r * image.width + 93, r * image.width + 116)
    const grid = projectedGrid(image)
    assert.ok(grid)
    for (const [key, expected] of Object.entries({ x0: 137, y0: 116, x1: 581, y1: 560 })) {
      assert.ok(Math.abs(grid[key] - expected) <= 2, key + ' ' + grid[key])
    }
    assert.deepEqual(findBoards(image, { limit: 1 }), [grid])
    assert.deepEqual(findBoards(image, { limit: 0 }), [])
    assert.equal(projectedGrid(image, 656), null)
  }
})

test('coarse search never rounds down the requested minimum side', () => {
  const image = checker({ width: 482, height: 482, x: 0, y: 0, side: 482 })
  for (const limit of [1, 6]) {
    assert.equal(findBoards(image, { limit, minSide: 482 })[0].x1, 482)
    assert.deepEqual(findBoards(image, { limit, minSide: 483 }), [])
  }
})

test('the fallback scores the same fractional grid in either color order', () => {
  for (const inverted of [false, true]) {
    const image = checker({ width: 213, height: 182, x: 37, y: 21, side: 131, inverted })
    const [{ score, ...bounds }] = findBoards(image, { limit: 3 })
    assert.deepEqual(bounds, { x0: 37, y0: 21, x1: 168, y1: 152 })
    assert.ok(Math.abs(score - 2.257254901960784) < 1e-12)
  }
})

test('the projected grid works at all four image edges and passes ambiguous images to the fallback', () => {
  const image = checker({ x: 0, y: 0, width: 448, height: 448, side: 448 })
  const found = projectedGrid(image)
  assert.deepEqual([found.x0, found.y0, found.x1, found.y1], [0, 0, 448, 448])
  image.data.fill(127)
  assert.equal(projectedGrid(image), null)
  for (let y = 0; y < image.height; y++) {
    if (Math.floor(y / 56) % 2) image.data.fill(210, y * image.width, (y + 1) * image.width)
  }
  assert.equal(projectedGrid(image), null)
})

test('compressed screenshots with aligned sidebars retain all eight files', async () => {
  const textures = boardTextures()
  for (const { theme, seed, scale, busy, blur, quality } of [
    { theme: 'space', seed: 962659438, scale: 0.8, busy: true, blur: 0.7, quality: 45 },
    { theme: 'newspaper', seed: 963680987, scale: 0.85 },
    // Refining the ranks reveals that the initial file alignment was one square off.
    { theme: 'wood', seed: 970364623, scale: 0.8866, blur: 0.614, quality: 66 },
  ]) {
    const themes = pieceThemes(null).filter(t => t.name === theme)
    const { image, bounds } = await renderPage(randomFromSeed(seed), { textures, themes, busy })
    const page = sharp(image).flatten({ background: '#fff' }).toColourspace('srgb')
    const { width, height } = await page.metadata()
    page.resize(Math.round(width * scale), Math.round(height * scale))
    const compressed = blur ? await page.blur(blur).jpeg({ quality }).toBuffer()
      : await page.linear(0.64, 39).png().toBuffer()
    const { data, info } = await sharp(compressed).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    const result = projectedGrid(rgbaToGray(data, info.width, info.height))
    assert.ok(result, theme)
    for (const [edge, original] of Object.entries(bounds)) {
      const ratio = edge.startsWith('x') ? info.width / width : info.height / height
      assert.ok(Math.abs(result[edge] - original * ratio) < 3, theme + ' ' + edge)
    }
  }
})

test('sparse resampling matches the full tensor even for clamped, repeated and out-of-order tiles', () => {
  const image = checker()
  const bounds = { x0: -3.75, y0: -1, x1: 891.5, y1: 653.5 }
  const full = extractTiles(image, bounds)
  const indices = [60, 0, 7, 8, 55, 12, 31, 0, 63]
  const sparse = sampleTiles(image, bounds, indices)
  assert.equal(full.length, 64 * 1024)
  assert.equal(sparse.length, indices.length * 1024)
  for (const [i, tile] of indices.entries()) {
    assert.deepEqual(sparse.subarray(i * 1024, (i + 1) * 1024), full.subarray(tile * 1024, (tile + 1) * 1024))
  }
})

test('a repeated one-pixel stripe cannot alias into a solid color on a large board', () => {
  const side = 768
  const data = Float32Array.from({ length: side * side }, (_, i) => i % 3 === 1 ? 255 : 0)
  const image = { data, width: side, height: side }
  const bounds = { x0: 0, y0: 0, x1: side, y1: side }
  const raw = extractTiles(image, bounds)
  assert.equal(raw.length, 64 * 1024)
  assert.ok(raw.every(v => v === 1))
  const whole = smoothTiles(image, bounds)
  assert.equal(whole.length, 64 * 1024)
  assert.ok(whole.every(v => Math.abs(v - 1 / 3) < 0.05))
  assert.deepEqual(smoothTiles(image, bounds, [24]), whole.subarray(24 * 1024, 25 * 1024))
  const smaller = { x0: -1, y0: 2, x1: 255, y1: 258 }
  const small = smoothTiles(image, smaller)
  assert.equal(small.length, 64 * 1024)
  assert.deepEqual(small, extractTiles(image, smaller))
})

test('RGB tiles match composited per-channel sampling, including transparent and fractional edges', () => {
  const width = 281, height = 352
  const rgba = Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => i * 71 % 256)
  const image = rgbaToGray(rgba, width, height)
  const bounds = { x0: 0.45, y0: -0.83, x1: width, y1: height + 1 }
  const rgb = sampleTiles(image, bounds, undefined, true)
  assert.equal(rgb.length, 64 * 3072)
  for (let channel = 0; channel < 3; channel++) {
    const data = Float32Array.from(image.data, (_, i) =>
      255 + (rgba[4 * i + channel] - 255) * rgba[4 * i + 3] / 255,
    )
    const expected = extractTiles({ width, height, data }, bounds)
    assert.equal(expected.length, 64 * 1024)
    assert.ok(expected.every((value, i) => Math.abs(value - rgb[3 * i + channel]) < 1e-6))
  }
  const sparse = sampleTiles(image, bounds, [53], true)
  assert.deepEqual(sparse, rgb.subarray(53 * 3072, 54 * 3072))
  assert.throws(() => sampleTiles({ ...image, rgba: undefined }, bounds, [53], true), RangeError)
})

test('in-place smoothing is identical to averaging four separate float32 samples', () => {
  const width = 549, height = 538
  const rgba = Uint8ClampedArray.from({ length: width * height * 4 }, (_, i) => i * 53 % 239)
  const image = rgbaToGray(rgba, width, height)
  const bounds = { x0: -0.4, x1: 548.5, y0: 0.24, y1: 539.6 }
  const dx = Math.sqrt(((bounds.x1 - bounds.x0) / 256) ** 2 - 1) / 4
  const dy = Math.sqrt(((bounds.y1 - bounds.y0) / 256) ** 2 - 1) / 4
  for (const rgb of [false, true]) {
    const indices = [63, 0, 29, 56, 7, 0]
    const sum = new Float32Array(indices.length * 1024 * (rgb ? 3 : 1))
    for (const x of [-dx, dx]) for (const y of [-dy, dy]) {
      const sample = sampleTiles(image, {
        x0: bounds.x0 + x, x1: bounds.x1 + x, y0: bounds.y0 + y, y1: bounds.y1 + y,
      }, indices, rgb)
      for (let i = 0; i < sum.length; i++) sum[i] += sample[i]
    }
    const expected = sum.map(v => v / 4)
    assert.deepEqual(smoothTiles(image, bounds, indices, rgb), expected)
    const storage = new Float32Array(expected.length + 2)
    storage[0] = storage[storage.length - 1] = 42
    const view = storage.subarray(1, -1)
    assert.equal(smoothTiles(image, bounds, indices, rgb, view), view)
    assert.deepEqual(view, expected)
    assert.equal(storage[0], 42)
    assert.equal(storage.at(-1), 42)
  }
})

function predictions(labels, uncertain = -1) {
  const result = new Float32Array(labels.length * LABELS.length)
  for (const [i, label] of labels.entries()) {
    const index = LABELS.indexOf(label)
    result[i * LABELS.length + index] = i === uncertain ? 0.55 : 1
    if (i === uncertain) result[i * LABELS.length + LABELS.indexOf('P')] = 0.45
  }
  return result
}

test('a stable board needs one pass, and only the uncertain square gets four extra views', async () => {
  for (const tile of [-1, 15]) {
    const batches = []
    const read = await readBoard(checker(), {
      async predict(input) {
        batches.push(input.length / 1024)
        if (batches.length === 1) {
          const labels = Array(64).fill('1')
          labels[4] = 'K'
          labels[60] = 'k'
          return predictions(labels, tile)
        }
        return predictions(['P', 'P', 'P', 'P'])
      },
    })
    assert.deepEqual(batches, tile === -1 ? [64] : [64, 4])
    assert.equal(read.placement, tile === -1 ? '4k3/8/8/8/8/8/8/4K3' : '4k3/8/8/8/8/8/7P/4K3')
    assert.equal(read.reliable, tile === -1)
    assert.equal(read.confidences.filter(p => p < UNCERTAIN_BELOW).length, tile === -1 ? 0 : 1)
    assert.equal(read.meanConfidence, read.confidences.reduce((a, b) => a + b, 0) / 64)
    if (tile !== -1) assert.ok(read.confidences[tile] < UNCERTAIN_BELOW)
  }
})

test('a dimmed region can hide grid corners while leaving enough visible pieces to review', async () => {
  const width = 256
  const data = Float32Array.from({ length: width * width }, (_, i) => {
    const col = Math.floor(i % width / 32), row = Math.floor(i / width / 32)
    if (col < 6 && row < 5) return 128
    return (col + row) % 2 ? 134 : 122
  })
  const image = { data, width, height: width }
  assert.equal(projectedGrid(image), null)
  const labels = Array(64).fill('1')
  labels[4] = 'K'
  labels[62] = 'k'
  const result = await readRegion(image, { predict: async () => predictions(labels) }, { limit: 2 })
  assert.equal(result?.placement, '6k1/8/8/8/8/8/8/4K3')
  assert.equal(result.reliable, true)

  // The two kings remain clear, and one uncertain pawn needs correction.
  labels[11] = 'P'
  const dimmed = await readRegion(image, {
    async predict(input, { board }) {
      const cells = board ? labels : Array(input.length / 1024).fill('P')
      const values = predictions(cells)
      for (const [i, piece] of cells.entries()) {
        if (piece !== 'P') continue
        values[i * LABELS.length + LABELS.indexOf(piece)] = 0.8
        values[i * LABELS.length] = 0.2
      }
      return values
    },
  }, { limit: 2 })
  assert.equal(dimmed?.placement, '6k1/8/8/8/8/8/3P4/4K3')
  assert.equal(dimmed.reliable, false)
  assert.ok(dimmed.confidences[11] < UNCERTAIN_BELOW)
})

test('supplemental views reuse the unshifted grid as context and remain private to the reader', async () => {
  let grid
  const cards = Array(64).fill('1')
  cards[4] = 'K'
  cards[60] = 'k'
  const read = await readBoard(checker(), {
    supportsContext: true,
    async predict(input, options) {
      if (options.board) {
        grid = input
        return predictions(cards, 28)
      }
      assert.equal(options.context, grid)
      assert.equal(input.length, 4 * 1024)
      return predictions(['P', 'P', 'P', 'P'])
    },
  })
  assert.ok(grid)
  assert.equal(read.placement, '4k3/8/8/8/4P3/8/8/4K3')
  assert.equal(read.reliable, false)
  assert.equal('tiles' in read, false)
})

test('empty-square certainty cannot turn a blank image or an empty checkerboard into a position', async () => {
  const classifier = { predict: async x => predictions(Array(x.length / 1024).fill('1')) }
  const image = checker({ x: 0, y: 0, width: 128, height: 128, side: 128 })
  assert.equal(await readRegion(image, classifier), null)
  assert.equal(await readRegion(image, classifier, { cropped: true }), null)
  image.data.fill(128)
  assert.equal(await readRegion(image, classifier), null)
  assert.equal(await readRegion(image, classifier, { cropped: true }), null)
})

test('an exact user crop preserves the shifted correction and its instability warning', async () => {
  const image = checker({ x: 0, y: 0, width: 256, height: 256, side: 256 })
  for (const limit of [6, 0]) {
    const labels = Array(64).fill('1')
    labels[4] = 'K'
    labels[60] = 'k'
    labels[12] = 'P'
    const batches = []
    const read = await readRegion(image, {
      supportsContext: true,
      async predict(input, { board, context }) {
        batches.push(input.length / 1024)
        if (!board) {
          assert.equal(context.length, 64 * 1024)
          return predictions(Array(4).fill('1'))
        }
        const scores = predictions(labels)
        scores[12 * LABELS.length + LABELS.indexOf('P')] = 0.9
        scores[12 * LABELS.length] = 0.1
        return scores
      },
    }, { cropped: true, limit })
    // limit=0 bypasses the grid finder and forces the full-frame fallback.
    assert.equal(Boolean(read.viaCrop), limit === 0)
    assert.deepEqual(batches, [64, 4])
    assert.equal(read.placement, '4k3/8/8/8/8/8/8/4K3')
    assert.equal(read.reliable, false)
    assert.equal(read.confidences[12], 0.5)
    assert.ok(!('tiles' in read))
  }
})

test('a padded manual crop cannot erase a shifted-view warning on a verified grid', async () => {
  const image = checker({ x: 3, y: 3, width: 262, height: 262, side: 256 })
  const attempts = []
  const read = await readRegion(image, {
    async predict(input, { board }) {
      const labels = Array(input.length / 1024).fill('1')
      if (!board) return predictions(labels)
      labels[4] = 'K'
      labels[60] = 'k'
      labels[12] = 'P'
      const scores = predictions(labels)
      if (attempts.at(-1).x0 === 3) {
        scores[12 * LABELS.length + LABELS.indexOf('P')] = 0.91
        scores[12 * LABELS.length] = 0.09
      }
      return scores
    },
  }, { cropped: true, onCandidate: bounds => attempts.push(bounds) })
  assert.equal(attempts.length, 1)
  assert.equal(read.placement, '4k3/8/8/8/8/8/8/4K3')
  assert.equal(read.reliable, false)
  assert.equal(read.confidences[12], 0.5)
})

test('a loose manual crop without alternating colors can improve even when both kings were visible', async () => {
  const width = 256
  const image = { width, height: width, data: new Float32Array(width * width).fill(128) }
  const attempts = []
  const result = await readRegion(image, {
    async predict(input, { board }) {
      const inset = attempts.at(-1).x0 > 0
      const labels = Array(input.length / 1024).fill(board ? '1' : 'N')
      if (board) {
        labels[4] = 'K'
        labels[60] = 'k'
        labels[11] = inset ? 'P' : 'N'
      }
      const p = predictions(labels)
      for (const [i, piece] of labels.entries()) {
        if (piece !== 'N') continue
        p[i * LABELS.length + LABELS.indexOf('N')] = 0.6
        p[i * LABELS.length + LABELS.indexOf('P')] = 0.4
      }
      return p
    },
  }, { cropped: true, limit: 0, onCandidate: bounds => attempts.push(bounds) })
  assert.equal(attempts.length, 2)
  assert.equal(result.placement, '4k3/8/8/8/8/8/3P4/4K3')
  assert.equal(result.reliable, false)
  assert.equal(result.confidences[11], 0.5)
})

test('automatic crop guesses never repeat a region already evaluated', async () => {
  for (const margin of [0, 32]) {
    const image = checker({ x: margin, y: margin, width: 320, height: 320, side: 320 - 2 * margin })
    const attempts = []
    const read = await readRegion(image, {
      predict: async () => predictions(Array(64).fill('1')),
    }, { limit: 0, onCandidate: bounds => attempts.push(JSON.stringify(bounds)) })
    assert.equal(read, null)
    // An aligned empty checkerboard needs no inset guesses. With padding,
    // try the inset that actually has alternating squares.
    if (margin) assert.ok(attempts.length > 1)
    else assert.equal(attempts.length, 1)
    assert.equal(attempts.length, new Set(attempts).size)
  }
})

test('a stronger empty grid cannot obscure a second playable board or mutate the screenshot', async () => {
  const width = 864, height = 456
  const image = checker({ width, height, x: 15, y: 17, side: 400 })
  const right = checker({ width, height, x: 450, y: 33, side: 376 })
  for (let r = 33; r < 409; r++) {
    for (let x = 450; x < 826; x++) {
      const i = r * width + x
      image.data[i] = right.data[i] === 202 ? 163 : 140
    }
  }
  const copy = image.data.slice()
  const candidates = []
  const classifier = {
    async predict(tiles) {
      const labels = Array(64).fill('1')
      // The two grids have different luminance ranges.
      if (tiles[0] > 0.5 && tiles[0] < 0.7) {
        labels[4] = 'K'
        labels[60] = 'k'
      }
      return predictions(labels)
    },
  }
  const read = await readRegion(image, classifier, { onCandidate: bounds => candidates.push(bounds.x0) })
  assert.deepEqual(candidates, [15, 450])
  assert.equal(read.corners.x0, 450)
  assert.equal(read.reliable, true)
  assert.deepEqual(image.data, copy)
  assert.equal(await readRegion(image, classifier, { limit: 1 }), null)
  // Even a partially populated editor can have a stronger grid than the game.
  const besideEditor = await readRegion(image, {
    async predict(tiles) {
      const labels = Array(64).fill('1')
      labels[4] = 'K'
      if (tiles[0] > 0.5 && tiles[0] < 0.7) labels[60] = 'k'
      return predictions(labels)
    },
  })
  assert.equal(besideEditor?.corners.x0, 450)
  assert.equal(besideEditor.reliable, true)
  // If one king is obscured, show the other grid for manual correction.
  const partial = await readRegion(image, {
    async predict(tiles) {
      const labels = Array(64).fill('1')
      if (tiles[0] > 0.5 && tiles[0] < 0.7) {
        labels[4] = 'K'
        labels[9] = 'P'
        labels[50] = 'p'
      }
      return predictions(labels)
    },
  })
  assert.equal(partial?.corners.x0, 450)
  assert.equal(partial.placement, '8/2p5/8/8/8/8/1P6/4K3')
  assert.equal(partial.reliable, false)
})

test('high confidence in empty cells cannot support a pair of uncertain kings', async () => {
  const image = checker({ x: 0, y: 0, side: 320, width: 320, height: 320 })
  const classifier = {
    async predict(tiles, options) {
      const labels = Array(tiles.length / 1024).fill('1')
      const kings = options.board ? [4, 60] : labels.map((_, i) => i)
      for (const [j, index] of kings.entries()) labels[index] = j % 2 ? 'k' : 'K'
      const result = predictions(labels)
      for (const tile of kings) {
        result[tile * LABELS.length + LABELS.indexOf(labels[tile])] = 0.55
        result[tile * LABELS.length] = 0.45
      }
      return result
    },
  }
  for (const cropped of [true, false]) assert.equal(await readRegion(image, classifier, { cropped }), null)
})

test('a cropped grid with missing edges preserves its interior and flags every exposed square', async () => {
  const full = checker({ width: 384, height: 384, x: 0, y: 0, side: 384 })
  for (const [left, top, width, height] of [
    [24, 24, 336, 336], [19, 28, 342, 340], [0, 0, 359, 384],
    [9, 9, 366, 366], [12, 12, 360, 360], [0, 8, 384, 376],
  ]) {
    const data = Float32Array.from({ length: width * height }, (_, i) =>
      full.data[(Math.floor(i / width) + top) * full.width + i % width + left])
    const labels = Array(64).fill('1')
    labels[26] = 'K'
    labels[54] = 'k'
    const result = await readRegion({ width, height, data }, { predict: async () => predictions(labels) }, { cropped: true })
    assert.ok(result?.clipped)
    assert.equal(result.viaCrop, true)
    assert.equal(result.reliable, false)
    assert.equal(result.placement, '8/6k1/8/8/2K5/8/8/8')
    assert.deepEqual(result.corners, { x0: -left || 0, y0: -top || 0, x1: 384 - left, y1: 384 - top })
    for (const [i, score] of result.confidences.entries()) {
      assert.equal(score < UNCERTAIN_BELOW, i < 8 || i >= 56 || i % 8 === 0 || i % 8 === 7)
    }
    assert.equal(result.minConfidence, Math.min(...result.confidences))
    assert.equal(result.meanConfidence, result.confidences.reduce((a, b) => a + b, 0) / 64)
  }
})

test('a page gutter cannot replace a complete rank or file even with two confident kings', async () => {
  const side = 256
  const full = checker({ width: side, height: side, x: 0, y: 0, side })
  const labels = Array(64).fill('1')
  labels[4] = 'K'
  labels[60] = 'k'
  const classifier = { predict: async () => predictions(labels) }
  for (const [x, y] of [[32, 0], [-32, 0], [0, -32], [0, 32], [-30, 0], [34, 0]]) {
    const data = Float32Array.from(full.data, (_, i) => {
      const col = i % side + x, row = Math.floor(i / side) + y
      return col < 0 || col >= side || row < 0 || row >= side ? 37 : full.data[row * side + col]
    })
    const image = { data, width: side, height: side }
    assert.equal(await readBoard(image, classifier), null)
    for (const cropped of [true, false]) {
      assert.equal(await readRegion(image, classifier, { cropped }), null)
      assert.equal(await readRegion(image, classifier, { cropped, limit: 0 }), null)
    }
  }
})

test('a small grid in a larger image needs enough contrast to outrank page furniture', () => {
  const image = checker({ width: 860, height: 600, side: 245, x: 142, y: 146 })
  const grid = projectedGrid(image)
  assert.ok(grid)
  assert.deepEqual([grid.x0, grid.y0, grid.x1, grid.y1], [142, 146, 387, 391])
  assert.equal(projectedGrid(image, 280), null)
  // A faint pattern the size of a thumbnail should go to the wider search.
  for (let i = 0; i < image.data.length; i++) image.data[i] *= 0.22
  assert.equal(projectedGrid(image), null)
})

test('two kings in a weak automatic crop do not block an aligned inset', async () => {
  const image = checker({ width: 320, height: 320, x: 32, y: 32, side: 256 })
  const attempts = []
  const scan = await readRegion(image, {
    async predict(input, { board }) {
      const labels = Array(input.length / 1024).fill(board ? '1' : 'P')
      if (board) {
        labels[4] = 'K'
        labels[60] = 'k'
        labels[12] = 'P'
      }
      const scores = predictions(labels)
      if (attempts.at(-1).x0 === 32) return scores.map(p => p * .995 + (1 - p) * .005 / 12)
      for (const [i, label] of labels.entries()) {
        if (label !== 'P') continue
        scores[i * LABELS.length + LABELS.indexOf('P')] = .93
        scores[i * LABELS.length] = .07
      }
      return scores
    },
  }, { limit: 0, onCandidate: bounds => attempts.push(bounds) })
  assert.equal(attempts[0].x0, 0)
  assert.equal(scan?.corners.x0, 32)
  assert.equal(scan.placement, '4k3/8/8/8/8/8/4P3/4K3')
})

test('a supported inset can displace a false second king in a padded manual crop', async () => {
  const image = checker({ x: 13, y: 13, side: 283, width: 308, height: 308 })
  const attempts = []
  const scan = await readRegion(image, {
    async predict(input, { board }) {
      const labels = Array(input.length / 1024).fill(board ? '1' : 'k')
      const aligned = attempts.at(-1).x0 === 13 && attempts.at(-1).y0 === 13
      if (board) {
        labels[4] = 'K'
        labels[12] = 'P'
        if (!aligned) labels[60] = 'k'
      }
      const p = predictions(labels)
      for (const [i, label] of labels.entries()) {
        if (label !== 'k') continue
        p[i * LABELS.length + LABELS.indexOf('k')] = 0.72
        p[i * LABELS.length] = 0.28
      }
      return p
    },
  }, { cropped: true, limit: 0, onCandidate: bounds => attempts.push(bounds) })
  assert.equal(scan?.placement, '8/8/8/8/8/8/4P3/4K3')
  assert.equal(scan.corners.x0, 13)
  assert.equal(scan.reliable, false)
})

test('a borderline score gets four small shifts, with double weight on the original and a warning on disagreement', async () => {
  const image = checker({ width: 800, height: 800, side: 800, x: 0, y: 0 })
  const tile = 12
  const labels = Array(64).fill('1')
  labels[4] = 'K'
  labels[60] = 'k'
  labels[tile] = 'P'
  const pawn = LABELS.indexOf('P')
  for (const [first, shifted] of [[0.982, 0.3], [0.97, 0.97], [0.97, 0.99]]) {
    let calls = 0
    const read = await readBoard(image, {
      async predict(batch, { board }) {
        calls++
        const result = predictions(board ? labels : Array(4).fill('P'))
        const scores = board ? [tile] : [0, 1, 2, 3]
        for (const i of scores) {
          const p = board ? first : shifted
          result[i * LABELS.length + pawn] = p
          result[i * LABELS.length] = 1 - p
        }
        if (!board) {
          for (const [i, [dx, dy]] of [[2, 0], [-2, 0], [0, 2], [0, -2]].entries()) {
            const bounds = { x0: dx, y0: dy, x1: 800 + dx, y1: 800 + dy }
            assert.deepEqual(batch.subarray(i * 1024, (i + 1) * 1024), sampleTiles(image, bounds, [tile]))
          }
        }
        return result
      },
    })
    assert.equal(calls, 2)
    assert.equal(read.placement, '4k3/8/8/8/8/8/4P3/4K3')
    const expected = (2 * first + 4 * shifted) / 6
    assert.ok(Math.abs(read.confidences[tile] - (shifted === 0.3 ? 0.5 : expected)) < 1e-6)
    assert.equal(read.reliable, shifted === 0.99)
  }
})
