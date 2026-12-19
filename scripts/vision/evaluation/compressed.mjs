// Direct scores on the heavily compressed 8-bit development set. No grid
// finder or shifted rechecks. These boards were used to select the model.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import * as ort from 'onnxruntime-web/wasm'
import { LABELS, TILE_SIZE } from '../../../packages/bettertile/board.js'
import { loadEngine } from './run.mjs'

const [baseline, folder, model] = process.argv.slice(2)
if (!folder) throw new Error('Pass the baseline package and the compressed 8-bit corpus directory')
ort.env.wasm.numThreads = 1
const sha256 = {}
async function read(name) {
  const bytes = await readFile(join(folder, name))
  sha256[name] = createHash('sha256').update(bytes).digest('hex')
  return bytes
}
const data = JSON.parse(await read('site.json'))
assert.equal(data.seed, 3278802594)
assert.equal(data.boards.length, 1024)
assert.ok(data.transcode && data.rgb && data.boards.every(b => b.theme === '8_bit'))
const labels = await read('site-labels.u8')
assert.equal(labels.length, data.boards.length * 64)
assert.ok(labels.every(n => n < LABELS.length))

async function measure(engine, bytes, rgb = false) {
  const size = 64 * TILE_SIZE ** 2 * (rgb ? 3 : 1)
  assert.equal(bytes.length, data.boards.length * size)
  const classifier = await engine.start()
  const errors = []
  try {
    for (let i = 0; i < data.boards.length; i++) {
      const tiles = Float32Array.from(bytes.subarray(i * size, (i + 1) * size), v => v / 255)
      const scores = await classifier.predict(tiles, { board: true, rgb })
      assert.equal(scores.length, 64 * LABELS.length)
      assert.ok(scores.every(Number.isFinite))
      for (let j = 0; j < 64; j++) {
        const row = scores.subarray(j * LABELS.length, (j + 1) * LABELS.length)
        if (row.indexOf(Math.max(...row)) !== labels[64 * i + j]) errors.push(64 * i + j)
      }
    }
  } finally {
    await classifier.dispose()
  }
  return {
    modelSha256: engine.metadata.sha256, failedBoards: new Set(errors.map(i => Math.floor(i / 64))).size,
    wrongSquares: errors.length, errorIndices: errors,
  }
}

const old = await loadEngine(baseline)
const current = await loadEngine(null, model)
const gray = await read('site-tiles.u8')
console.log(JSON.stringify({
  seed: data.seed, boards: data.boards.length, sha256,
  baseline: await measure(old, gray),
  candidate: await measure(current, gray),
  color: await measure(current, await read('site-rgb.u8'), true),
}, null, 2))
