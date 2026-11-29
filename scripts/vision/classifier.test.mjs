import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { createTileClassifier, decodeBoard, extractTiles, LABELS } from '@advayc/chess-tile-cnn'
import { extractTiles as referenceTiles } from '@scoriiu/fenshot'
import { env } from 'onnxruntime-web/wasm'

env.wasm.numThreads = 1

test('tile extraction matches reference crop geometry, edge padding, and tile order', () => {
  const width = 277
  const height = 234
  const data = Float32Array.from({ length: width * height }, (_, i) => (i * 11 % 512) / 2)
  const image = { data, width, height }
  const bounds = { x0: -9.25, y0: 5.125, x1: 286.75, y1: 239.75 }
  const expected = referenceTiles(image, bounds)
  const actual = extractTiles(image, bounds)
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

test('the released model supports arbitrary batch sizes and returns normalized probabilities', async () => {
  const classifier = await createTileClassifier(await readFile(new URL(import.meta.resolve('@advayc/chess-tile-cnn/model'))))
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
