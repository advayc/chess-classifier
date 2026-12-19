// Audit a published pair of result files without downloading the model or rendering screenshots.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { checkImage, checkPlacement, checkRead, checkSource, rotate } from './archive.mjs'
import { aggregate, median, scorePlacement } from './metrics.mjs'

const [dir, images] = process.argv.slice(2)
if (!dir) throw new Error('Pass the results directory and optionally the source image directory')
const { run, rowsSha256, ...summary } = JSON.parse(await readFile(join(dir, 'summary.json')))
const packed = await readFile(join(dir, 'rows.jsonl.gz'))
assert.equal(createHash('sha256').update(packed).digest('hex'), rowsSha256, 'Wrong or incomplete row archive')
const rows = gunzipSync(packed).toString('utf8').trim().split('\n').map(line => JSON.parse(line))
assert.equal(rows.length, run.cases)
assert.equal(new Set(rows.map(r => r.id)).size, rows.length, 'Duplicate case IDs')
assert.equal(run.environment.wasmThreads, 1)
assert.equal(run.primaryInput, 'grayscale')
assert.equal(run.baseline.version, '0.3.0')
assert.equal(run.baseline.sha256, '38ce0f8aa72ab0cc018638892e5788b4ecd568936311d217a08cf2817326732a')
if (run.schemaVersion >= 3) {
  assert.equal(run.baseline.uncertainBelow, 0.7)
  assert.ok(run.candidate.uncertainBelow > 0 && run.candidate.uncertainBelow < 1)
}

// Rebuild the input plan independently of the renderer. A plausible aggregate
// alone cannot distinguish an omitted hard group from the intended workload.
const plan = rows.map(({ id, group, index, seed, theme }) => {
  if (seed !== undefined) return { id, group, index, seed }
  if (group === 'unseen' || group === 'style-regression') return { id, group, theme, index }
  return { id, group, index }
})
assert.equal(createHash('sha256').update(JSON.stringify(plan)).digest('hex'), run.planSha256)
const site = plan.filter(r => r.seed !== undefined)
if (run.suite !== 'regression') {
  assert.equal(run.siteSeed, run.suite === 'dev' ? 9621 : 17839)
  const counts = run.suite === 'dev' ? Array(3).fill(site.length / 3) : [4096, 2048, 1536]
  let cursor = 0
  for (const [i, group] of ['seen', 'busy', 'separate'].entries()) {
    for (let index = 0; index < counts[i]; index++) {
      const seed = (run.siteSeed * 100003 + index * 7919 + [0, 2, 1][i]) >>> 0
      assert.deepEqual(site[cursor++], { id: group + '-' + index, group, index, seed })
    }
  }
  assert.equal(cursor, site.length)
} else {
  assert.equal(site.length, 0)
}
const history = rows.filter(r => r.seed === undefined)
const regression = ['all', 'regression'].includes(run.suite)
assert.equal(history.filter(r => r.expected).length, regression ? 155 : 0)
assert.equal(history.filter(r => !r.expected).length, regression ? 25 : 0)

for (const [i, row] of rows.entries()) {
  checkSource(row, run)
  if (images) await checkImage(images, row)
  assert.equal(row.first, i % 2 ? 'candidate' : 'baseline', row.id)
  if (row.seed !== undefined) assert.ok(row.expected?.bounds, row.id)
  if (row.expected) {
    checkPlacement(row.expected.placement, row.id)
    assert.ok(['white', 'black'].includes(row.expected.orientation), row.id)
    assert.equal(rotate(row.expected.placement, row.expected.orientation), row.expected.fen, row.id)
  }
  const rgb = Boolean(run.rgbShadow && row.id !== 'example-gray.u8.bin')
  assert.equal(Boolean(row.rgbShadow), rgb, row.id)
  for (const key of rgb ? ['baseline', 'candidate', 'rgbShadow'] : ['baseline', 'candidate']) {
    const scan = row[key]
    const reader = key === 'baseline' ? run.baseline : run.candidate
    if (row.expected) {
      checkRead(row, scan, reader.uncertainBelow ?? 0.7, run.confidences)
      if (key === 'baseline') assert.equal(scan.orientation, scan.pawnOrientation, row.id)
    } else {
      for (const outcome of [scan, scan.region]) {
        for (const field of ['returned', 'plausible', 'reliable']) assert.equal(typeof outcome[field], 'boolean', row.id)
        assert.ok(!outcome.reliable || outcome.plausible, row.id)
        assert.ok(!outcome.plausible || outcome.returned, row.id)
      }
    }
    assert.equal(Boolean(scan.known), Boolean(run.knownBounds && row.expected?.bounds), row.id)
    assert.equal(Boolean(scan.known?.independent), Boolean(run.schemaVersion >= 2 && scan.known && key !== 'baseline'), row.id)
    for (const result of [scan, scan.known, scan.known?.independent].filter(Boolean)) {
      const times = result.samplesMs ?? [result.ms]
      assert.equal(times.length, run.rounds, row.id)
      assert.ok(times.every(ms => Number.isFinite(ms) && ms > 0), row.id)
      assert.equal(median(times), result.ms, row.id)
      if (!row.expected) continue
      if (result !== scan) checkPlacement(result.placement, row.id)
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
console.log(`Verified ${rows.length} paired rows, ${images ? 'source images and ' : ''}all summary metrics (${run.suite}).`)
