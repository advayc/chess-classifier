import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { sha256 } from '../evaluation/scenes.mjs'
import { runtime, score, summarize, workerImage } from './worker.mjs'

const image = { id: 'sample', width: 320, height: 320 }
const row = { raw: '7k/8/8/8/8/8/8/K7', orientation: 'white', placement: '7k/8/8/8/8/8/8/K7' }

test('compressed replay scales the full verified capture by physical board size and scores the JPEG bytes', async () => {
  sharp.concurrency(1)
  const input = { width: 611, height: 417, channels: 3, background: '#3f7654' }
  const bytes = await sharp({ create: input }).png().toBuffer()
  const source = { file: '001.png', width: 611, height: 417, sha256: sha256(bytes) }
  const capture = { id: 'sample', ...source }
  const plan = { ...row, id: capture.id, geometry: { side: 211 }, dpr: 1.5, format: 'png' }
  const original = await workerImage(plan, capture, bytes)
  assert.deepEqual(original, { ...capture, format: 'png', bytes })
  const small = await workerImage(plan, capture, bytes, true)
  const info = await sharp(small.bytes).metadata()
  assert.equal(small.format, 'jpeg')
  assert.deepEqual([info.format, info.width, info.height], ['jpeg', 371, 253])
  const report = score(plan, small, { type: 'error', message: 'Couldn’t find a complete board.' })
  assert.deepEqual(report.source, source)
  assert.deepEqual([report.file, report.sha256, report.width, report.height], ['001-small.jpg', sha256(small.bytes), 371, 253])
  await assert.rejects(workerImage(plan, capture, small.bytes, true), /Changed screenshot/)
  await assert.rejects(workerImage(plan, { ...capture, width: 612 }, bytes, true), /Wrong source dimensions/)
})

test('boards below 192 physical pixels are re-encoded at quality 62 without enlarging the screenshot', async () => {
  const bytes = await sharp({ create: { width: 190, height: 210, channels: 3, background: '#806740' } })
    .jpeg({ quality: 89 }).toBuffer()
  const plan = { id: 'test', geometry: { side: 182 }, dpr: 1, format: 'jpeg' }
  const capture = { id: plan.id, file: '002.jpg', width: 190, height: 210, sha256: sha256(bytes) }
  const small = await workerImage(plan, capture, bytes, true)
  assert.deepEqual([small.file, small.width, small.height], ['002-small.jpg', 190, 210])
  assert.deepEqual(small.bytes, await sharp(bytes).jpeg({ quality: 62 }).toBuffer())
})

function result(orientation, raw, reliable) {
  const detection = {
    source: { width: 320, height: 320 }, placement: raw,
    tiles: Array.from({ length: 64 }, (_, i) => ({ uncertain: !reliable && i === 1 })),
  }
  const placement = orientation === 'white' ? raw : [...raw].reverse().join('')
  const uncertain = reliable ? [] : [orientation === 'white' ? 1 : 62]
  return score(row, image, { type: 'result', result: { detection, orientation, placement, reliable, uncertain } })
}

test('worker errors, missed boards, uncertain squares and incorrect rotations stay distinct', () => {
  const rotated = result('black', row.raw, true)
  const incorrect = result('black', '7q/8/8/8/8/8/8/K7', false)
  const miss = score(row, image, { type: 'error', message: 'Couldn’t find a complete board.' })
  assert.deepEqual(incorrect.errors, [7])
  assert.deepEqual(incorrect.uncertain, [62])
  assert.equal(miss.tilesCorrect, 0)
  assert.deepEqual(summarize([rotated, incorrect, miss]), {
    boards: 3, rawExact: 1, rawErrors: 2, missed: 1, orientationCorrect: 0, orientedExact: 0,
    orientedErrors: 3, reliable: 1, reliableCorrect: 0, reliableWrongRaw: 0, reliableWrongOriented: 1,
    orientationWarnings: 0, wrongWithoutWarning: 1,
    wrongFlagged: 1, rawTilesCorrect: 127, rawTileErrors: 65, totalTiles: 192,
  })
  const reviewed = summarize([{ ...rotated, orientationUncertain: true }])
  assert.equal(reviewed.orientationWarnings, 1)
  assert.equal(reviewed.reliableWrongOriented, 1)
  assert.equal(reviewed.wrongWithoutWarning, 0)
  assert.throws(() => score(row, image, { type: 'error', message: 'Model failed to start.' }))
})

test('missing and stale runtime assets fail before Chrome starts', async t => {
  const out = fileURLToPath(new URL('../../../out/', import.meta.url))
  await mkdir(out, { recursive: true })
  const dir = await mkdtemp(join(out, 'worker-preflight-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const model = basename(fileURLToPath(import.meta.resolve('@advayc/bettertile/model')))
  await assert.rejects(runtime(dir), /Cannot read .*\.onnx.*prepare-assets/)
  await writeFile(join(dir, model), 'stale')
  await assert.rejects(runtime(dir), /Stale .*\.onnx.*prepare-assets/)
})
