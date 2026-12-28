import assert from 'node:assert/strict'
import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { gunzipSync } from 'node:zlib'
import sharp from 'sharp'
import { orientPlacement, rgbaToGray, UNCERTAIN_BELOW } from '../../../packages/bettertile/detect.js'
import { checkPlacement, checkRead, checkSource, sourceName } from './archive.mjs'
import { aggregate, scoreRead } from './metrics.mjs'
import { journal, loadEngine } from './run.mjs'
import { prepare, sha256, siteCases } from './scenes.mjs'

const engine = { orientPlacement, UNCERTAIN_BELOW }
const placement = 'r3k3/7p/8/8/8/8/P7/4K3'
const expected = { placement, fen: placement, orientation: 'white' }
const sample = { id: 'seen-0', group: 'seen', seed: 962128863, expected, sha256: sha256('image') }
const read = { placement, plausible: true, reliable: true, confidences: Array(64).fill(0.99), minConfidence: 0.99 }

test('development seeds preserve the renderer offsets and avoid overlap across cohorts', () => {
  const scenes = siteCases(2)
  assert.deepEqual(scenes.map(s => s.seed - sample.seed), [0, 7919, 2, 7921, 1, 7920])
  assert.equal(new Set(scenes.map(s => s.id)).size, 6)
})

test('an empty baseline path cannot select the candidate reader', async () => {
  await assert.rejects(loadEngine(''), /baseline package directory/)
})

test('the registered site split excludes training and all development seeds', async () => {
  const cases = siteCases()
  const development = new Set(siteCases(4096).map(s => s.seed))
  for (const offset of [0, 1, 2]) {
    for (let i = 0; i < 100; i++) development.add(913 * 100003 + i * 7919 + offset)
  }
  assert.equal(cases.length, 7680)
  assert.equal(cases.filter(s => s.group === 'seen').length, 4096)
  assert.equal(cases.filter(s => s.group === 'busy').length, 2048)
  assert.equal(cases.filter(s => s.group === 'separate').length, 1536)
  assert.equal(cases[0].seed, 17839 * 100003)
  assert.ok(cases.every(s => !development.has(s.seed)))

  const manifest = JSON.parse(await readFile(new URL('../../../docs/vision/v4/training-tensors.json', import.meta.url)))
  const registered = new Set(cases.map(s => s.seed))
  for (const [name, { seed, tiles }] of Object.entries(manifest)) {
    if (name === 'sprites' || name === 'raised') continue
    for (let i = 0; i < tiles / 64; i++) {
      const board = (seed + i * 6007) >>> 0
      assert.ok(!registered.has(board) && !development.has(board), `Overlapping ${name} seed ${board}`)
    }
  }
})

test('preparing a site page keeps raw source bounds and scales the known crop on each axis', async () => {
  const image = await sharp({ create: { width: 2000, height: 801, channels: 3, background: '#dedede' } }).png().toBuffer()
  const bounds = { x0: 120, y0: 41, x1: 840, y1: 761 }
  const fen = '3K4/7P/8/8/8/8/p7/3k3r'
  const { row, crop, gray, rgba } = await prepare(sample, { image, fen, orientation: 'black', bounds }, rgbaToGray)
  assert.deepEqual([gray.width, gray.height], [1600, 641])
  assert.equal(gray.rgba, undefined)
  assert.equal(rgba.length, 1600 * 641 * 4)
  assert.equal(row.expected.placement, placement)
  assert.equal(row.sha256, sha256(image))
  assert.deepEqual(row.expected.bounds, bounds)
  assert.deepEqual(crop, { x0: 96, x1: 672, y0: 41 * 641 / 801, y1: 761 * 641 / 801 })
})

test('error and warning indices use the same top-left screen origin', () => {
  const confidences = [0.5, ...Array(62).fill(0.99), 0.6]
  const actual = { ...read, placement: 'r3k2N/7p/8/8/8/8/P7/p3K3', confidences, minConfidence: 0.5, reliable: false }
  const result = scoreRead(sample, actual, engine, true)
  assert.deepEqual(result.uncertain, [7, 56])
  assert.deepEqual(result.errors, [7, 56])
  assert.equal(result.confidences[7], 0.6)
  assert.equal(result.confidences[56], 0.5)
  assert.equal(result.tilesCorrect, 62)
  assert.equal(result.exact, false)
})

test('site scoring uses raw placement while historical scoring also requires plausibility and orientation', () => {
  const opposite = { ...expected, orientation: 'black' }
  assert.equal(scoreRead({ ...sample, expected: opposite }, read, engine).exact, true)
  assert.equal(scoreRead({ expected: opposite }, read, engine).exact, false)
  assert.equal(scoreRead({ expected }, read, engine).exact, true)
  assert.equal(scoreRead({ expected }, { ...read, plausible: false }, engine).missed, true)
  assert.equal(scoreRead(sample, null, engine).tilesCorrect, 0)
})

test('a confident screen-order read can be wrong after the orientation guess', () => {
  const row = { ...sample, expected: { ...expected, orientation: 'black' } }
  const scan = { ...scoreRead(row, read, engine), ms: 8 }
  const { primary } = aggregate([{ ...row, baseline: scan, candidate: { ...scan, orientationUncertain: true } }])
  assert.equal(primary.candidate.exact, 1)
  assert.equal(primary.candidate.orientedExact, 0)
  assert.equal(primary.candidate.wrongReliable, 0)
  assert.equal(primary.candidate.reliableWrongOriented, 1)
  assert.equal(primary.baseline.wrongWithoutWarning, 1)
  assert.equal(primary.candidate.orientationWarnings, 1)
  assert.equal(primary.candidate.wrongWithoutWarning, 0)
})

test('paired metrics include misses and regressions, separate themes stay out of the primary cohort', () => {
  const exact = scoreRead(sample, read, engine)
  const missed = scoreRead(sample, null, engine)
  const wrong = scoreRead(sample, { ...read, placement: placement.replace('r', 'R') }, engine)
  const result = aggregate([
    { ...sample, baseline: { ...wrong, ms: 10 }, candidate: { ...exact, ms: 1 } },
    { ...sample, baseline: { ...missed, ms: 30 }, candidate: { ...exact, ms: 10 } },
    { ...sample, group: 'busy', baseline: { ...exact, ms: 80 }, candidate: { ...wrong, ms: 2 } },
    { ...sample, group: 'separate', theme: 'other', baseline: { ...wrong, ms: 40 }, candidate: { ...exact, ms: 5 } },
  ])
  const { primary } = result
  assert.deepEqual(primary.paired, { fixed: 2, regressions: 1, errorReductionFactor: 2, faster: 3, medianSpeedup: 10 })
  assert.equal(primary.baseline.tilesCorrect, 127)
  assert.equal(primary.baseline.missed, 1)
  assert.equal(primary.baseline.wrongReliable, 1)
  assert.equal(primary.baseline.p95Ms, 80)
  assert.equal(primary.candidate.p50Ms, 2)
  assert.equal(result.separate.paired.errorReductionFactor, null)
})

test('negative controls distinguish plausible or reliable detections from an unverified fallback', () => {
  const baseline = { plausible: false, reliable: false, region: { returned: true, plausible: false, reliable: false } }
  const candidate = { ...baseline, region: { returned: false, plausible: false, reliable: false } }
  const { negatives } = aggregate([{ group: 'no-board', expected: null, baseline, candidate }])
  assert.equal(negatives.baseline.rejected, 1)
  assert.equal(negatives.baseline.regionReturned, 1)
  assert.equal(negatives.baseline.regionReliable, 0)
  assert.equal(negatives.candidate.regionReturned, 0)
})

test('optional color and independent scores cannot replace either primary grayscale result or its time', () => {
  const exact = { ...scoreRead(sample, read, engine), ms: 10 }
  const wrong = { ...scoreRead(sample, { ...read, placement: placement.replace('r', 'R') }, engine), ms: 40 }
  const pair = {
    ...sample,
    baseline: { ...exact, known: exact },
    candidate: { ...wrong, known: { ...exact, independent: wrong } },
  }
  const shadow = { ...exact, ms: 2, known: { ...exact, independent: exact } }
  const report = aggregate([{ ...pair, rgbShadow: shadow }])
  assert.deepEqual(report.primary, aggregate([pair]).primary)
  assert.equal(report.primary.candidate.exact, 0)
  assert.equal(report.primary.paired.medianSpeedup, 0.25)
  assert.equal(report.primary.known.candidate.contextVsIndependent.fixed, 1)
  assert.equal(report.primary.known.candidate.independent.exact, 0)
  assert.equal(report.rgbShadow.primary.vsGrayscale.fixed, 1)
  assert.equal(report.rgbShadow.primary.vsGrayscale.medianSpeedup, undefined)
  assert.equal(report.rgbShadow.primary.rgb.p50Ms, 2)
  assert.equal(report.rgbShadow.primary.grayscale.p50Ms, 40)
  assert.equal(report.rgbShadow.primary.known.rgb.independent.exact, 1)
})

test('check source digests and reject orientation warnings attributed to the 0.3 API', () => {
  const run = { schemaVersion: 3 }
  const data = scoreRead(sample, read, engine)
  const row = { ...sample, baseline: data, candidate: data }
  assert.equal(sourceName(sample), 'seen-0.png')
  assert.equal(sourceName({ ...sample, jpeg: true }), 'seen-0.jpg')
  assert.equal(sourceName({ id: 'example-gray.u8.bin' }), 'example-gray.u8.bin')
  checkSource(row, run)
  assert.throws(() => checkSource({ ...row, sha256: 'short' }, run), /Invalid source digest/)
  const warning = { ...data, orientationUncertain: true }
  assert.throws(() => checkSource({ ...row, baseline: warning }, run), /Unexpected 0.3/)
  assert.throws(() => checkSource({ ...row, rgbShadow: {} }, run), /Missing orientation/)
  checkSource({ ...row, candidate: warning }, run)
})

test('resume rejects changed inputs and ignores only an interrupted trailing row', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'bettertile-eval-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const cases = [sample, { ...sample, id: 'busy-0', group: 'busy', seed: sample.seed + 2 }]
  const info = { candidate: { sha256: 'original' } }
  const data = { ...scoreRead(sample, read, engine), ms: 8 }
  const rows = cases.map(scene => ({ ...scene, baseline: data, candidate: data }))
  const first = await journal(dir, info, cases)
  await first.record(rows[0])
  await appendFile(join(dir, 'rows.jsonl'), '{"incomplete":')
  await assert.rejects(first.finish(), /incomplete/)
  await assert.rejects(journal(dir, { candidate: { sha256: 'changed' } }, cases, true), /inputs changed/)
  await assert.rejects(journal(dir, info, cases.toReversed(), true), /Unexpected result/)
  const image = join(dir, sourceName(sample))
  await writeFile(image, 'modified')
  await assert.rejects(journal(dir, info, cases, true, dir), /Changed image/)
  await writeFile(image, 'image')
  const resumed = await journal(dir, info, cases, true, dir)
  assert.equal(resumed.offset, 1)
  await resumed.record(rows[1])
  const summary = await resumed.finish()
  const packed = await readFile(join(dir, 'rows.jsonl.gz'))
  assert.equal(sha256(packed), summary.rowsSha256)
  assert.deepEqual(gunzipSync(packed).toString().trim().split('\n').map(s => JSON.parse(s)), rows)
})

test('compact archives allow ambiguous warnings only at the rounded cutoff', () => {
  const compact = scoreRead(sample, read, engine, false)
  for (const cutoff of [0.7, 0.98]) {
    const check = (minConfidence, uncertain) =>
      checkRead(sample, { ...compact, minConfidence, uncertain, reliable: !uncertain.length }, cutoff, false)
    check(cutoff, [])
    check(cutoff, [0])
    assert.throws(() => check(0, []))
    assert.throws(() => check(1, [0]))
  }
})

test('archived misses have no orientation, and warnings must refer to actual squares', () => {
  const validate = scan => checkRead(sample, scan, UNCERTAIN_BELOW, true)
  const empty = scoreRead(sample, null, engine, true)
  validate(empty)
  for (const key of ['orientation', 'pawnOrientation', 'orientedPlacement', 'confidences']) {
    assert.throws(() => validate({ ...empty, [key]: 'stale' }))
  }
  const exact = scoreRead(sample, read, engine, true)
  validate(exact)
  assert.throws(() => validate({ ...exact, pawnOrientation: 'black' }))
  for (const uncertain of [[64], [1, 1], [21, 20], [-1], [0.5]]) {
    assert.throws(() => checkRead(sample, { ...exact, reliable: false, uncertain }, UNCERTAIN_BELOW, false))
  }
  assert.throws(() => validate({
    ...exact, reliable: false, uncertain: [0], confidences: exact.confidences.with(0, null), minConfidence: 0,
  }))
  for (const invalid of [placement + '9', '8/' + placement, placement.replace('P7', 'P6'), placement.replace('P7', 'X7')]) {
    assert.throws(() => checkPlacement(invalid, sample.id))
  }
})
