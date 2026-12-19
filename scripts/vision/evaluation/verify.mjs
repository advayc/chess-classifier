// Audit a published pair of result files without downloading the model or rendering screenshots.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { aggregate, median, scorePlacement } from './metrics.mjs'

const dir = process.argv[2]
if (!dir) throw new Error('Pass the directory containing summary.json and rows.jsonl.gz')
const { run, rowsSha256, ...summary } = JSON.parse(await readFile(join(dir, 'summary.json')))
const packed = await readFile(join(dir, 'rows.jsonl.gz'))
assert.equal(createHash('sha256').update(packed).digest('hex'), rowsSha256, 'Wrong or incomplete row archive')
const rows = gunzipSync(packed).toString('utf8').trim().split('\n').map(line => JSON.parse(line))
assert.equal(rows.length, run.cases)
assert.equal(new Set(rows.map(r => r.id)).size, rows.length, 'Duplicate case IDs')

for (const [i, row] of rows.entries()) {
  assert.equal(row.first, i % 2 ? 'candidate' : 'baseline', row.id)
  const rgb = Boolean(run.rgbShadow && row.id !== 'example-gray.u8.bin')
  assert.equal(Boolean(row.rgbShadow), rgb, row.id)
  for (const key of rgb ? ['baseline', 'candidate', 'rgbShadow'] : ['baseline', 'candidate']) {
    const scan = row[key]
    assert.equal(Boolean(scan.known), Boolean(run.knownBounds && row.expected?.bounds), row.id)
    assert.equal(Boolean(scan.known?.independent), Boolean(run.schemaVersion >= 2 && scan.known && key !== 'baseline'), row.id)
    for (const result of [scan, scan.known, scan.known?.independent].filter(Boolean)) {
      const times = result.samplesMs ?? [result.ms]
      assert.equal(times.length, run.rounds, row.id)
      assert.ok(times.every(ms => Number.isFinite(ms) && ms > 0), row.id)
      assert.equal(median(times), result.ms, row.id)
      if (!row.expected) continue
      const raw = scorePlacement(result.placement, row.expected.placement)
      assert.deepEqual(raw.errors, result.errors, row.id)
      assert.equal(raw.tilesCorrect, result.tilesCorrect, row.id)
      const historical = result === scan && row.seed === undefined
      const exact = historical
        ? scan.plausible && scan.orientation === row.expected.orientation && scan.orientedPlacement === row.expected.fen
        : raw.placement === row.expected.placement
      assert.equal(result.exact, exact, row.id)
    }
  }
}
assert.deepEqual(aggregate(rows), summary, 'Aggregate metrics differ from row data')
console.log(`Verified ${rows.length} paired rows and all summary metrics (${run.suite}).`)
