import assert from 'node:assert/strict'
import { test } from 'node:test'
import { audit, trainingPositions } from './positions.mjs'

test('novel placements exclude both views of a familiar position, preserving failed scans', () => {
  const labels = new Uint8Array(64)
  labels[0] = 1   // White king at the lower left
  labels[60] = 7  // Black king at the top of the fifth file
  const familiar = '4k3/8/8/8/8/8/8/K7'
  const novel = '4k3/8/8/8/8/8/8/1K6'
  const rows = [familiar, [...familiar].reverse().join(''), novel, novel].map((placement, i) => ({
    expected: { placement },
    baseline: { exact: false, known: { exact: i === 2 } },
    candidate: { exact: i === 3, known: { exact: true } },
  }))
  assert.deepEqual(audit(rows, trainingPositions(labels)), {
    images: 4, distinctPlacements: 2, repeatedFromCorpus: 2, novelImages: 2, distinctNovelPlacements: 1,
    novelFailures: { baseline: 2, candidate: 1 }, novelKnownCropFailures: { baseline: 1, candidate: 0 },
  })
  assert.throws(() => trainingPositions(labels.slice(1)), /Incomplete/)
  assert.throws(() => trainingPositions(labels.fill(13)), /Invalid/)
})
