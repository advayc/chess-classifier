import assert from 'node:assert/strict'
import test from 'node:test'
import { sha256 } from '../evaluation/scenes.mjs'
import { pairedSummary } from './pair-worker.mjs'
import { report } from './run.mjs'
import { verifyReports } from './verify.mjs'
import { score, summarize } from './worker.mjs'

// Two synthetic files, one missed by the old worker and one needing an orientation check.
function copies() {
  const raw = '7k/8/8/8/8/8/8/K7'
  const plan = { hash: sha256('plan'), rows: ['one', 'two'].map(id => ({
    id, raw, placement: raw, orientation: 'white', geometry: { x: 0, y: 0, side: 320, width: 320, height: 320 },
    dpr: 1, format: 'png', layout: 'tight', phase: 'late', pieces: 'classic',
  })) }
  const baseline = { version: '0.3.0', sha256: '38ce0f8aa72ab0cc018638892e5788b4ecd568936311d217a08cf2817326732a' }
  const candidate = { version: '0.4.0', sha256: sha256('weights'), uncertainBelow: 0.98 }
  const assets = reader => ({
    'reader.onnx': reader.sha256, 'position-vision.js': sha256(reader.version),
    'ort-wasm-simd-threaded.mjs': sha256('mjs'), 'ort-wasm-simd-threaded.wasm': sha256('wasm'),
  })
  const protocol = { suite: 'development', planSha256: plan.hash, threads: 1, baseline, candidate }
  const rows = [], app = [], jpeg = [], pairs = []
  for (const [i, row] of plan.rows.entries()) {
    const { id, layout, phase, orientation, dpr, format } = row
    const image = { file: id + '.png', sha256: sha256(id), width: 320, height: 320 }
    const detection = { source: { width: 320, height: 320 }, placement: raw, tiles: Array(64).fill({ confidence: 1, uncertain: false }),
      bounds: { x: 0, y: 0, width: 320, height: 320 } }
    const result = { detection, placement: raw, orientation, reliable: true, uncertain: [] }
    const good = score(row, { id, ...image }, { type: 'result', result }, candidate.uncertainBelow)
    const node = { ...good, plausible: true, pawnOrientation: 'white', minConfidence: 1,
      direct: { placement: raw, exact: true, tilesCorrect: 64, errors: [] } }
    rows.push({ id, ...image, layout, phase, orientation, dpr, format, artwork: '2D', annotation: 'ordinary',
      labeled: 'unlabeled', bounds: { x0: 0, y0: 0, x1: 320, y1: 320 }, baseline: node, candidate: node, rgb: node })
    app.push(good)
    jpeg.push({ ...good, source: image, width: 192, height: 192, file: id + '-small.jpg',
      sha256: sha256('jpeg' + id), orientationUncertain: true })
    const miss = score(row, { id, ...image }, { type: 'error', message: 'Could not find a complete board.' })
    const read = (record, sourceId, ms) => {
      const { id, file, sha256, width, height, ...data } = record
      return { ...data, sourceId, ms }
    }
    pairs.push({ id, ...image, first: i ? 'candidate' : 'baseline',
      baseline: read(i ? good : miss, i ? 11 : 8, i ? 10 : 12), candidate: read(good, i ? 10 : 9, i ? 5 : 3) })
  }
  const source = JSON.stringify({ protocol, rows, summary: report(rows) })
  const common = { suite: protocol.suite, planSha256: plan.hash, crop: false, sourceSummarySha256: sha256(source) }
  const replay = { ...common, candidate, assets: assets(candidate), entry: 'position-vision.js', timing: false }
  const compression = { maxBoardSide: 192, resize: { fit: 'fill', kernel: 'lanczos3' }, jpeg: { quality: 62, chromaSubsampling: '4:2:0' } }
  const paired = {
    ...common, warmupPairs: 4, threadsPerWorker: 1, rounds: 1,
    timing: 'Chrome performance.now() from scan postMessage through the terminal reply, in milliseconds',
    candidate: { ...candidate, assets: assets(candidate), workerSourceSha256: sha256('source') },
    baseline: { ...baseline, assets: assets(baseline), revision: '93787747445eec7cad204208460a4be42f3c1848',
      workerSourceSha256: '0ad51e607ea2d002ac9ed4fc8047768705a0cce682fea0720c693aa2e0c42248' },
  }
  return {
    plan, source, full: { protocol: replay, rows: app, summary: summarize(app) },
    small: { protocol: { ...replay, compression }, rows: jpeg, summary: summarize(jpeg) },
    pair: { protocol: paired, rows: pairs, summary: pairedSummary(pairs) },
  }
}

test('verify linked captures, worker scans, smaller JPEGs and paired timings including misses', async () => {
  assert.deepEqual(await verifyReports(copies()), {
    suite: 'development', boards: 2, meanMs: { baseline: 11, candidate: 4 }, faster: 2, medianSpeedup: 3,
  })
})

test('recompute direct crops and subgroup counts even when the source hash matches', async () => {
  for (const corrupt of [
    ({ rows }) => { rows[0].format = 'jpeg' },
    ({ rows }) => { rows[0].baseline.minConfidence = -1 },
    ({ rows, summary }) => {
      const direct = rows[0].candidate.direct
      direct.placement = direct.placement.replace('7k', '16k')
      direct.exact = false
      Object.assign(summary, report(rows))
    },
    ({ rows }) => { rows[0].candidate.direct.tilesCorrect-- },
    ({ rows }) => { rows[0].rgb.orientedExact = false },
    ({ summary }) => { summary.groups.layout.tight.baseline.rawExact-- },
  ]) {
    const files = copies()
    const source = JSON.parse(files.source)
    corrupt(source)
    files.source = JSON.stringify(source)
    for (const run of [files.full, files.small, files.pair]) run.protocol.sourceSummarySha256 = sha256(files.source)
    await assert.rejects(verifyReports(files), assert.AssertionError)
  }
})

test('reject edited captures, scores, alternate inputs and timing errors', async () => {
  for (const corrupt of [
    files => { files.source += ' ' },
    ({ full }) => { full.rows[0].placement = '8/8/8/8/8/8/8/8' },
    ({ small }) => { small.protocol.compression.jpeg.quality = 90 },
    ({ small }) => { small.rows[1].source.sha256 = sha256('different') },
    ({ small }) => { small.rows[0].width++ },
    ({ small }) => { small.rows[0].bounds.width = -1 },
    ({ small }) => { delete small.rows[0].bounds.x },
    ({ pair }) => { pair.rows[0].baseline.bounds = pair.rows[0].candidate.bounds },
    ({ small }) => { small.summary.orientationWarnings-- },
    ({ pair }) => { pair.protocol.candidate.assets['reader.onnx'] = sha256('other weights') },
    ({ pair }) => { pair.protocol.warmupPairs = 3 },
    ({ pair }) => { pair.rows[0].baseline.sourceId = 4 },
    ({ pair }) => { pair.rows[1].first = 'baseline' },
    ({ pair }) => { pair.rows[1].candidate.orientedExact = false },
    ({ pair }) => { pair.summary.paired.medianSpeedup = 11 / 4 },
  ]) {
    const files = JSON.parse(JSON.stringify(copies()))
    corrupt(files)
    await assert.rejects(verifyReports(files), assert.AssertionError)
  }
})
