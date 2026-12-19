import assert from 'node:assert/strict'
import test from 'node:test'
import { Readable } from 'node:stream'
import { createGunzip, gzipSync } from 'node:zlib'
import { sha256 } from '../evaluation/scenes.mjs'
import { rotate } from '../evaluation/archive.mjs'
import { pairedRows } from './pair-worker.mjs'
import { batchHash, candidateRows, checkRows, page, prefix, primaryPage, summary } from './pages.mjs'

const raw = '7k/8/8/8/8/8/8/K7'
const wrong = '7k/8/8/8/8/8/P7/K7'
const readers = { baseline: { uncertainBelow: 0.7 }, candidate: { uncertainBelow: 0.98 } }
const plan = Array.from({ length: 4 }, (_, i) => page({
  id: 'seen-' + i, sha256: String(i).repeat(64), jpeg: i % 2 === 0,
  sourceWidth: 2400, sourceHeight: 1200, width: 1600, height: 800,
  expected: { placement: raw, fen: rotate(raw, 'black'), orientation: 'black' },
}))

function sample() {
  function read(id, ms, placement = raw, orientation = 'black', flag = false) {
    const tiles = Array.from({ length: 64 }, (_, i) => ({
      confidence: flag && !i ? 0.3 : 1, uncertain: flag && !i,
    }))
    return {
      type: 'result', id, ms, result: {
        orientation, placement: rotate(placement, orientation), orientationUncertain: orientation === 'white',
        uncertain: flag ? [63] : [], reliable: !flag,
        detection: { source: { width: 2400, height: 1200 }, placement, tiles, bounds: { x: 10, y: 10, width: 800, height: 800 } },
      },
    }
  }
  return pairedRows(plan, plan, [
    { first: 'baseline', baseline: { type: 'error', message: 'Couldn’t find a complete board.', id: 8, ms: 20 },
      candidate: read(9, 10, raw, 'white') },
    { first: 'candidate', candidate: read(10, 10, wrong, 'black', true), baseline: read(11, 30) },
    { first: 'baseline', baseline: read(12, 20, wrong), candidate: read(13, 10) },
    { first: 'candidate', candidate: read(14, 10), baseline: read(15, 10) },
  ], readers)
}

test('score full original files and keep missing, rotated and flagged placements distinct', () => {
  const rows = sample()
  checkRows(plan, rows)
  assert.deepEqual(rows.slice(0, 2).map(r => r.file), ['seen-0.jpg', 'seen-1.png'])
  const { baseline, candidate, paired } = summary(rows)
  assert.equal(baseline.missed, 1)
  assert.equal(baseline.rawTileErrors, 65)
  assert.equal(candidate.orientationWarnings, 1)
  assert.equal(candidate.wrongWithoutWarning, 0)
  assert.deepEqual(paired.raw, { fixed: 2, regressions: 1, errorReductionFactor: 2 })
  assert.deepEqual(paired.oriented, { fixed: 1, regressions: 1, errorReductionFactor: 1 })
  assert.equal(paired.medianSpeedup, 2)
  assert.equal(summary(rows.slice(3)).paired.raw.errorReductionFactor, null)
})

test('offline check rejects reordered, changed, incomplete and mis-scored rows', () => {
  for (const corrupt of [
    rows => rows.pop(), rows => rows.reverse(),
    rows => { rows[0].width = 1600 }, rows => { rows[1].sha256 = 'a'.repeat(64) },
    rows => { rows[0].candidate.orientedExact = true }, rows => { rows[0].baseline.missed = false },
    rows => { rows[1].candidate.reliable = true }, rows => { rows[2].baseline.errors = [] },
    rows => { rows[3].first = 'baseline' }, rows => { rows[1].baseline.ms = 0 },
  ]) {
    const rows = sample()
    corrupt(rows)
    assert.throws(() => checkRows(plan, rows), assert.AssertionError)
  }
})

test('source IDs restart after each 192 pairs and the checkpoint binds the run and its rows', () => {
  const sampleRows = sample()
  const pages = Array.from({ length: 194 }, (_, i) => plan[i % 4])
  const rows = pages.map((_, i) => {
    const row = structuredClone(sampleRows[i % 4])
    for (const key of ['baseline', 'candidate']) row[key].sourceId += 8 * Math.floor((i % 192) / 4)
    return row
  })
  checkRows(pages, rows)
  const batch = { browser: 'HeadlessChrome/159.0.0.0', rows: rows.slice(192) }
  const hash = batchHash(readers, 1, batch)
  assert.notEqual(batchHash(readers, 0, batch), hash)
  assert.notEqual(batchHash({ ...readers, sourceRowsSha256: 'changed' }, 1, batch), hash)
  assert.notEqual(batchHash(readers, 1, { ...batch, browser: 'changed' }), hash)
  rows[192].candidate.sourceId += 384
  assert.notEqual(batchHash(readers, 1, batch), hash)
  assert.throws(() => checkRows(pages, rows), assert.AssertionError)
})

test('live and compressed archives bind the exact same leading lines, excluding the tail', async () => {
  const bytes = Buffer.from('one\ntwo\n')
  const part = Buffer.concat([bytes, Buffer.from('incomplete')])
  const hash = sha256(bytes)
  const live = Readable.from([part.subarray(0, 6), part.subarray(6)])
  const packed = Readable.from([gzipSync(part)]).pipe(createGunzip())
  for (const stream of [live, packed]) assert.deepEqual(await prefix(stream, hash, 2), ['one', 'two'])
  await assert.rejects(prefix(Readable.from([part]), hash, 3), /Incomplete/)
  await assert.rejects(prefix(Readable.from([Buffer.from('one\r\ntwo\n')]), hash, 2), /Changed/)
})

test('primary plan enforces exact group, order, seed and orientation at the boundary', () => {
  const row = {
    id: 'busy-0', group: 'busy', index: 0, seed: 17839 * 100003 + 2, sha256: 'b'.repeat(64),
    sourceWidth: 2000, sourceHeight: 1400, jpeg: true,
    expected: { placement: raw, fen: rotate(raw, 'black'), orientation: 'black' },
  }
  assert.equal(primaryPage(row, 4096).width, 2000)
  assert.throws(() => primaryPage(row, 4095))
  assert.throws(() => primaryPage({ ...row, seed: row.seed + 1 }, 4096))
  assert.throws(() => primaryPage({ ...row, expected: { ...row.expected, fen: raw } }, 4096))
})

test('accuracy-only archives keep every board and contain no baseline, pair order or times', () => {
  const pages = plan.slice(0, 2)
  const replies = [
    { id: 0, type: 'error', message: 'Couldn’t find a complete board.' },
    { id: 1, type: 'result', result: {
      orientation: 'white', placement: raw, orientationUncertain: true, reliable: true, uncertain: [],
      detection: { source: { width: 2400, height: 1200 }, placement: raw,
        tiles: Array.from({ length: 64 }, () => ({ confidence: 1, uncertain: false })),
        bounds: { x: 0, y: 0, width: 500, height: 500 } },
    } },
  ]
  const rows = candidateRows(pages, pages, replies, 0.98)
  checkRows(pages, rows, true)
  const totals = summary(rows, true)
  assert.deepEqual(Object.keys(totals), ['candidate'])
  assert.equal(totals.candidate.missed, 1)
  assert.equal(totals.candidate.rawExact, 1)
  assert.equal(totals.candidate.orientedExact, 0)
  assert.equal(totals.candidate.orientationWarnings, 1)
  assert.equal(totals.candidate.wrongWithoutWarning, 0)
  for (const inject of [
    r => { r.baseline = r.candidate }, r => { r.first = 'candidate' },
    r => { r.candidate.ms = 1 }, r => { r.candidate.sourceId = 2 },
  ]) {
    const changed = structuredClone(rows)
    inject(changed[0])
    assert.throws(() => checkRows(pages, changed, true))
  }
  replies[1].result.detection.tiles[0].confidence = 0.97
  assert.throws(() => candidateRows(pages, pages, replies, 0.98))
})
