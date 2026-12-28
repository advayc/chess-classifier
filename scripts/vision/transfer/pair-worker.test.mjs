import assert from 'node:assert/strict'
import test from 'node:test'
import { pairedRows, pairedSummary } from './pair-worker.mjs'

const raw = '7k/8/8/8/8/8/8/K7'
const readers = { baseline: { uncertainBelow: 0.7 }, candidate: { uncertainBelow: 0.8 } }
const plan = Array.from({ length: 4 }, () => ({ raw, placement: raw, orientation: 'white' }))
const images = plan.map((_, i) => ({ id: String(i), width: 300, height: 300 }))

function replies() {
  function read(id, ms, rotated = false) {
    const tiles = Array.from({ length: 64 }, () => ({ confidence: 0.95, uncertain: false }))
    return {
      id, ms, type: 'result', result: {
        detection: { source: { width: 300, height: 300 }, placement: raw, tiles },
        placement: rotated ? [...raw].reverse().join('') : raw, orientation: rotated ? 'black' : 'white',
        orientationUncertain: rotated, uncertain: [], reliable: true,
      },
    }
  }
  return [
    { first: 'baseline', baseline: { id: 8, type: 'error', message: 'Couldn’t find a complete board.', ms: 120 },
      candidate: read(9, 2) },
    { first: 'candidate', candidate: read(10, 30, true), baseline: read(11, 30) },
    { first: 'baseline', baseline: read(12, 40), candidate: read(13, 20) },
    { first: 'candidate', candidate: read(14, 25), baseline: read(15, 100) },
  ]
}

test('paired browser metrics keep misses, warm-up IDs, orientation prompts and the per-image median distinct', () => {
  const pairs = replies()
  pairs[1].baseline.result.detection.tiles[0].confidence = 0.7
  const rows = pairedRows(plan, images, pairs, readers)
  const { baseline, candidate, paired } = pairedSummary(rows)
  assert.deepEqual(rows.map(row => row.baseline.sourceId), [8, 11, 12, 15])
  assert.equal(baseline.missed, 1)
  assert.equal(baseline.rawTileErrors, 64)
  assert.equal(candidate.rawExact, 4)
  assert.equal(candidate.orientedExact, 3)
  assert.equal(candidate.orientationWarnings, 1)
  assert.equal(candidate.wrongWithoutWarning, 0)
  assert.deepEqual([baseline.p50Ms, baseline.p95Ms, candidate.p50Ms, candidate.p95Ms], [70, 120, 22.5, 30])
  assert.deepEqual(paired, { faster: 3, medianSpeedup: 3 })
})

test('reject partial, reordered, stale, untimed or incorrectly flagged worker replies', () => {
  assert.throws(() => pairedRows(plan, images.slice(1), replies(), readers), assert.AssertionError)
  for (const corrupt of [
    rows => rows.pop(),
    rows => { rows[1].first = 'baseline' },
    rows => { rows[0].candidate.id = 1 },
    rows => { rows[0].baseline.ms = 0 },
    rows => { rows[1].candidate.result.detection.tiles[0].confidence = 0.75 },
  ]) {
    const input = replies()
    corrupt(input)
    assert.throws(() => pairedRows(plan, images, input, readers), assert.AssertionError)
  }
})
