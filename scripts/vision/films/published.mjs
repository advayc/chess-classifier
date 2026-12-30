import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

// The full archive can include additional suites. Bind the film to the exact
// timed lines, before JSON parsing or whitespace normalization.
export function checkPublished(rows, summary, published) {
  assert.deepEqual(summary.primary, published.primary, 'The published primary results have changed')
  assert.deepEqual(summary.run.environment, published.environment, 'The measured environment has changed')
  let end = -1
  for (let i = 0; i < published.primary.boards; i++) {
    end = rows.indexOf(10, end + 1)
    assert.ok(end >= 0, 'Incomplete primary rows')
  }
  const hash = createHash('sha256').update(rows.subarray(0, end + 1)).digest('hex')
  assert.equal(hash, published.primaryRowsSha256, 'Film measurements differ from the published primary rows')
}

export async function checkRelease(rows, summary) {
  const { run } = summary
  assert.ok(run.warmups && ['site', 'all'].includes(run.suite), 'Production films require the warmed primary comparison')
  assert.equal(run.candidate.version, '0.4.0')
  const path = new URL('../../../docs/vision/v4/measurements.json', import.meta.url)
  checkPublished(rows, summary, JSON.parse(await readFile(path)))
}
