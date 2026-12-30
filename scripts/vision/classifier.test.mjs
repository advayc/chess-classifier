import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createTileClassifier, decodeBoard, extractTiles, findBoards, isPlausible, LABELS, orientPlacement, readRegion, rgbaToGray,
  UNCERTAIN_BELOW,
} from '@advayc/bettertile'
import { env } from 'onnxruntime-web'
import { startClassifier } from '../../packages/bettertile/runtime.js'

env.wasm.numThreads = 1

// Plain bilinear sampling, one pixel at a time, for comparison with the optimized extractTiles.
function referenceTiles({ data, width, height }, { x0, y0, x1, y1 }) {
  const tiles = new Float32Array(64 * 32 * 32)
  const clamp = (value, limit) => Math.max(0, Math.min(limit - 1, value))
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const px = x0 + (x + 0.5) * (x1 - x0) / 256 - 0.5
      const py = y0 + (y + 0.5) * (y1 - y0) / 256 - 0.5
      const left = Math.floor(px), top = Math.floor(py)
      const dx = px - left, dy = py - top
      const at = (column, row) => data[clamp(row, height) * width + clamp(column, width)]
      const upper = at(left, top) * (1 - dx) + at(left + 1, top) * dx
      const lower = at(left, top + 1) * (1 - dx) + at(left + 1, top + 1) * dx
      const rank = 7 - Math.floor(y / 32)
      tiles[(rank * 8 + Math.floor(x / 32)) * 1024 + (y % 32) * 32 + x % 32] = (upper * (1 - dy) + lower * dy) / 255
    }
  }
  return tiles
}

test('tile extraction matches reference crop geometry, edge padding, and tile order', () => {
  const width = 277
  const height = 234
  const data = Float32Array.from({ length: width * height }, (_, i) => (i * 11 % 512) / 2)
  const image = { data, width, height }
  const bounds = { x0: -9.25, y0: 5.125, x1: 286.75, y1: 239.75 }
  const expected = referenceTiles(image, bounds)
  const actual = extractTiles(image, bounds)
  assert.equal(actual.length, 64 * 1024)
  assert.ok(actual.every((value, index) => Math.abs(value - expected[index]) < 1e-7))
  assert.throws(() => extractTiles(image, { ...bounds, x1: bounds.x0 }), RangeError)
})

test('board decoding preserves rank order and per-square confidence', () => {
  const probabilities = new Float32Array(64 * LABELS.length)
  for (let tile = 0; tile < 64; tile++) probabilities[tile * LABELS.length] = 0.25
  probabilities[LABELS.indexOf('K')] = 0.5
  probabilities[63 * LABELS.length + LABELS.indexOf('k')] = 0.75
  const result = decodeBoard(probabilities)
  assert.equal(result.placement, '7k/8/8/8/8/8/8/K7')
  assert.equal(result.confidences[0], 0.5)
  assert.equal(result.confidences[63], 0.75)
  assert.equal(result.minConfidence, 0.25)
  assert.throws(() => decodeBoard(probabilities.subarray(1)), RangeError)
})

test('the Node entry loads the bundled model, which supports arbitrary batch sizes and returns normalized probabilities', async () => {
  const classifier = await createTileClassifier()
  try {
    for (const batchSize of [1, 3, 64]) {
      const probabilities = await classifier.predict(new Float32Array(batchSize * 1024).fill(0.65))
      assert.equal(probabilities.length, batchSize * LABELS.length)
      for (let start = 0; start < probabilities.length; start += LABELS.length) {
        const sum = probabilities.subarray(start, start + LABELS.length).reduce((a, b) => a + b, 0)
        assert.ok(Math.abs(sum - 1) < 1e-6)
        assert.ok(probabilities[start] > 0.7)
      }
    }
    await assert.rejects(classifier.predict(new Float32Array(1023)), RangeError)
  } finally {
    await classifier.dispose()
  }
})

test('grayscale reference tiles reach color models as equal RGB channels and legacy readers unchanged', async () => {
  const grid = Float32Array.from({ length: 64 * 1024 }, (_, i) => (i % 173) / 173)
  const extra = grid.slice(31 * 1024, 32 * 1024)
  for (const width of [1024, 'gray_or_rgb', 3072]) {
    const color = width !== 1024
    const tileSize = color ? 3072 : 1024
    const output = new Float32Array(65 * LABELS.length)
    output[64 * LABELS.length + 1] = 1
    class Tensor {
      constructor(type, data, shape) {
        assert.equal(type, 'float32')
        assert.deepEqual(shape, [65, tileSize])
        assert.equal(data.length, 65 * tileSize)
        assert.ok(data.every((value, i) => {
          const index = color ? Math.floor(i / 3) : i
          return value === (index < grid.length ? grid[index] : extra[index - grid.length])
        }))
      }
    }
    const model = await startClassifier({
      Tensor,
      InferenceSession: { create: async () => ({
        inputMetadata: [{ shape: ['tile_count', width] }],
        outputNames: ['probs', 'boardProbs'],
        async run({ tiles }) {
          assert.ok(tiles instanceof Tensor)
          return { boardProbs: { data: output } }
        },
      }) },
    })
    assert.equal(model.supportsRgb, color)
    assert.deepEqual(await model.predict(extra, { context: grid }), output.slice(-LABELS.length))
    if (!color) await assert.rejects(model.predict(extra, { rgb: true }), RangeError)
  }
})

function paintBoard({ data, width }, left, top, side, dark = 118, light = 214) {
  const cell = side / 8
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      data[(top + y) * width + left + x] = (Math.floor(x / cell) + Math.floor(y / cell)) % 2 ? dark : light
    }
  }
}

test('board finding locates a drawn checkerboard with pieces on it', () => {
  const width = 640, height = 480, side = 320, left = 150, top = 70
  const data = new Float32Array(width * height).fill(235)
  const cell = side / 8
  paintBoard({ data, width }, left, top, side, 120, 220)
  // Fill the middle of many squares, the way pieces do.
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    if ((r * 3 + c * 5) % 4) continue
    for (let y = 12; y < 28; y++) for (let x = 12; x < 28; x++) data[(top + r * cell + y) * width + left + c * cell + x] = 30
  }
  const [found] = findBoards({ data, width, height })
  assert.ok(found, 'expected a board')
  for (const [got, want] of [[found.x0, left], [found.y0, top], [found.x1, left + side], [found.y1, top + side]]) {
    assert.ok(Math.abs(got - want) <= 2, `edge ${got} is not near ${want}`)
  }
})

test('board finding returns nothing for a flat image', () => {
  assert.deepEqual(findBoards({ data: new Float32Array(300 * 300).fill(200), width: 300, height: 300 }), [])
})

test('orientation puts White at the bottom using pawn direction', () => {
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'
  assert.deepEqual(orientPlacement(start), { placement: start, orientation: 'white' })
  const rotated = 'RNBKQBNR/PPPPPPPP/8/8/8/8/pppppppp/rnbkqbnr'
  assert.deepEqual(orientPlacement(rotated), { placement: start, orientation: 'black' })
  const noPawns = '6k1/2Q5/8/8/8/2q5/8/6K1'
  assert.deepEqual(orientPlacement(noPawns), { placement: noPawns, orientation: 'white' })
})

test('plausible placements have exactly one king per side and legal piece counts', () => {
  assert.equal(isPlausible('4k3/8/8/8/8/8/8/4K3'), true)
  assert.equal(isPlausible('4k3/8/8/8/8/8/8/8'), false)
  assert.equal(isPlausible('4k2k/8/8/8/8/8/8/4K3'), false)
  assert.equal(isPlausible('nnnnknnn/nnnnnnnn/nn6/8/8/8/PPPPPPPP/RNBQKBNR'), false)
  assert.equal(isPlausible('4k3/pppppppp/p7/8/8/8/PPPPPPPP/4K3'), false)
  assert.equal(isPlausible('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR'), true)
})

test('board finding prefers the full board over a one-file shift when the frame is dark', () => {
  const width = 500, height = 480, side = 320, left = 90, top = 80
  const data = new Float32Array(width * height).fill(28)
  paintBoard({ data, width }, left, top, side)
  const [found] = findBoards({ data, width, height })
  assert.ok(found, 'expected a board')
  for (const [got, want] of [[found.x0, left], [found.y0, top], [found.x1, left + side], [found.y1, top + side]]) {
    assert.ok(Math.abs(got - want) <= 3, `edge ${got} is not near ${want}`)
  }
})

test('readRegion keeps the top grid with both kings even when pawn counts are illegal', async () => {
  const image = { width: 176, height: 94, data: new Float32Array(176 * 94).fill(28) }
  paintBoard(image, 8, 10, 72)
  paintBoard(image, 96, 10, 72, 68, 196)
  const extraPawn = '4k3/pppppppp/p7/8/8/8/PPPPPPPP/4K3'
  const legal = '4k3/8/8/8/8/8/8/4K3'
  const scored = []
  const probs = (placement, confidence) => {
    const ranks = placement.split('/').map(rank => rank.replace(/\d/g, digit => '1'.repeat(Number(digit))))
    const out = new Float32Array(64 * LABELS.length).fill((1 - confidence) / (LABELS.length - 1))
    for (let tile = 0; tile < 64; tile++) {
      const start = tile * LABELS.length
      const label = LABELS.indexOf(ranks[7 - Math.floor(tile / 8)][tile % 8])
      out[start + label] = confidence
    }
    return out
  }
  const classifier = {
    async predict(tiles, { board }) {
      let bright = 0
      for (let tile = 0; tile < 64; tile++) {
        let sum = 0
        for (let i = 0; i < 1024; i++) sum += tiles[tile * 1024 + i]
        if (sum / 1024 > 0.3) bright++
      }
      const placement = bright >= 48 ? extraPawn : legal
      if (board) scored.push(placement)
      return probs(placement, placement === extraPawn ? 0.99 : 0.999)
    },
  }
  const read = await readRegion(image, classifier, { limit: 2 })
  assert.deepEqual(scored, [extraPawn, legal])
  assert.deepEqual(read.corners, { x0: 8, y0: 10, x1: 80, y1: 82 })
  assert.equal(read.placement, extraPawn)
  assert.ok(read.minConfidence >= UNCERTAIN_BELOW)
  assert.equal(read.plausible, false)
  assert.equal(read.reliable, false)
})

test('rgbaToGray weights channels and treats transparency as white', () => {
  const gray = rgbaToGray(new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 0, 0]), 2, 1)
  assert.ok(Math.abs(gray.data[0] - 76.245) < 1e-3)
  assert.equal(gray.data[1], 255)
  assert.throws(() => rgbaToGray(new Uint8Array(3), 1, 1), RangeError)
  assert.deepEqual(rgbaToGray(Uint8Array.of(255, 255, 255, 255, 0, 0, 0, 255), 1, 1).data, Float32Array.of(255))
})

test('site screenshots with move dots, arrows and coordinates read exactly', async () => {
  const sharp = (await import('sharp')).default
  const { boardTextures, pieceThemes, placementOf, randomFromSeed, renderPage } =
    await import('../../packages/bettertile/training/site-boards.mjs')
  const themes = pieceThemes(null)
  const textures = boardTextures()
  const classifier = await createTileClassifier()
  try {
    for (let i = 0; i < 12; i++) {
      const page = await renderPage(randomFromSeed(20261201 + i * 7919), { themes, textures })
      const { data, info } = await sharp(page.image).flatten({ background: '#fff' }).ensureAlpha().raw()
        .toBuffer({ resolveWithObject: true })
      const scan = await readRegion(rgbaToGray(data, info.width, info.height), classifier)
      assert.equal(scan?.placement, placementOf(page.labels), `scene ${i} (${page.theme})`)
    }
  } finally {
    await classifier.dispose()
  }
})

test('the bundled network preserves independent scores and reuses one board for extra views', async t => {
  const classifier = await createTileClassifier()
  t.after(() => classifier.dispose())
  assert.equal(classifier.supportsContext, true)
  assert.equal(classifier.supportsRgb, true)
  const gray = Float32Array.from({ length: 64 * 1024 }, (_, i) => ((i * 53 + (i >> 7)) % 251) / 251)
  const rgb = Float32Array.from({ length: gray.length * 3 }, (_, i) => gray[Math.floor(i / 3)])
  const close = (a, b) => {
    assert.equal(a.length, b.length)
    assert.ok(a.every((v, i) => Math.abs(v - b[i]) < 1e-5))
  }
  const scores = await classifier.predict(gray, { board: true })
  close(await classifier.predict(rgb, { board: true, rgb: true }), scores)
  for (const color of [false, true]) {
    const options = { rgb: color }
    const board = color ? rgb : gray
    const width = color ? 3072 : 1024
    const sample = board.subarray(12 * width, 15 * width)
    const local = await classifier.predict(board, options)
    close(await classifier.predict(sample, options), local.subarray(12 * LABELS.length, 15 * LABELS.length))
    const rechecked = await classifier.predict(sample, { ...options, context: board })
    close(rechecked, scores.subarray(12 * LABELS.length, 15 * LABELS.length))
    await assert.rejects(classifier.predict(sample, { ...options, board: true }), RangeError)
    await assert.rejects(classifier.predict(board, { ...options, board: true, context: board }), RangeError)
    await assert.rejects(classifier.predict(sample, { ...options, context: sample }), RangeError)
  }
})
