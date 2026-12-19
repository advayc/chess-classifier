// Paired wall time in a single browser, independent of the grayscale Node comparison.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'
import { median } from '../evaluation/metrics.mjs'
import { loadEngine } from '../evaluation/run.mjs'
import { sha256 } from '../evaluation/scenes.mjs'
import { makePlan } from './plan.mjs'
import { PAIR_WARMUPS, runWorker } from './worker-chrome.mjs'
import { runtime, score, summarize, workerImage } from './worker.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const revision = '93787747445eec7cad204208460a4be42f3c1848'
const workerSource = 'src/vision.worker.ts'
const original = file => execFileSync('git', ['show', revision + ':' + file], { cwd: root })
const rounded = n => Number(n.toFixed(4))

// Compile the actual 0.3 entry with its own browser API. Resolve both imports
// of ONNX Runtime from this checkout, including when the archive is elsewhere.
export async function addBaseline(assets, folder, metadata) {
  assert.equal(metadata.sources['index.js'], sha256(original('packages/bettertile/index.js')), 'Wrong baseline browser API')
  const source = original(workerSource)
  const bundle = await build({
    absWorkingDir: root, bundle: true, write: false, platform: 'browser', format: 'esm',
    stdin: { contents: source, resolveDir: root, loader: 'ts', sourcefile: workerSource },
    alias: {
      '@advayc/bettertile': resolve(folder, 'index.js'),
      'onnxruntime-web/wasm': fileURLToPath(import.meta.resolve('onnxruntime-web/wasm')),
    },
    define: { 'process.env.NODE_ENV': '"production"' },
    external: ['./ort-wasm-simd-threaded.mjs', './ort-wasm-simd-threaded.wasm'],
  })
  const model = 'chess-tile-cnn-v2.onnx'
  const bytes = await readFile(join(folder, 'model', model))
  assert.equal(sha256(bytes), metadata.sha256)
  const files = new Map([
    [model, ['application/octet-stream', bytes]],
    ['position-vision.js', ['text/javascript', bundle.outputFiles[0].contents]],
  ])
  for (const name of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
    files.set(name, assets.get('/runtime/' + name))
  }
  const hashes = {}
  for (const [name, file] of files) {
    assets.set('/baseline/' + name, file)
    hashes[name] = sha256(file[1])
  }
  return { ...metadata, revision, workerSourceSha256: sha256(source), assets: hashes }
}

export function pairedRows(plan, images, replies, readers) {
  assert.equal(images.length, plan.length)
  assert.equal(replies.length, plan.length)
  return replies.map((pair, i) => {
    const { id, file, sha256, width, height } = images[i]
    const order = i % 2 ? ['candidate', 'baseline'] : ['baseline', 'candidate']
    assert.equal(pair.first, order[0], id)
    const row = { id, file, sha256, width, height, first: pair.first }
    for (const [offset, key] of order.entries()) {
      const reply = pair[key]
      assert.equal(reply.id, 2 * (PAIR_WARMUPS + i) + offset, id)
      assert(Number.isFinite(reply.ms) && rounded(reply.ms) > 0, id)
      const tiles = reply.result?.detection.tiles
      for (const tile of tiles ?? []) {
        assert(Number.isFinite(tile.confidence) && tile.confidence >= 0 && tile.confidence <= 1, id)
        assert.equal(tile.uncertain, tile.confidence < readers[key].uncertainBelow, id)
      }
      const { id: _, file: _file, sha256: _hash, width: _w, height: _h, ...read } = score(plan[i], images[i], reply)
      row[key] = { ...read, sourceId: reply.id, ms: rounded(reply.ms) }
    }
    return row
  })
}

export function pairedSummary(rows) {
  function side(key) {
    const reads = rows.map(r => r[key])
    const ms = reads.map(r => r.ms).sort((a, b) => a - b)
    return { ...summarize(reads), p50Ms: rounded(median(ms)), p95Ms: ms[Math.ceil(ms.length * 0.95) - 1] }
  }
  return {
    baseline: side('baseline'), candidate: side('candidate'),
    paired: {
      faster: rows.filter(r => r.candidate.ms < r.baseline.ms).length,
      medianSpeedup: rounded(median(rows.map(r => r.baseline.ms / r.candidate.ms))),
    },
  }
}

export async function pairWorkers({ baseline, input, cohort = false }, directory) {
  const suite = cohort ? 'cohort' : 'development'
  const plan = makePlan(suite)
  assert.equal(sha256(await readFile(join(input, 'plan.json'))), plan.hash, 'Wrong plan for the requested suite')
  const source = await readFile(join(input, 'summary.json'))
  const { protocol, rows: captures } = JSON.parse(source)
  assert.equal(protocol.suite, suite)
  assert.equal(protocol.planSha256, plan.hash)
  assert.equal(captures.length, plan.rows.length)
  const previous = (await loadEngine(baseline)).metadata
  const current = (await loadEngine()).metadata
  assert.deepEqual(protocol.baseline, previous, 'Different baseline from the capture run')
  assert.deepEqual(protocol.candidate, current, 'Run transfer/run.mjs with the current packaged model first')
  if (cohort) {
    assert.match(current.version, /^0\.4\./, 'The full comparison requires BetterTile 0.4')
    assert.notEqual(current.sha256, previous.sha256, 'The full comparison requires new weights')
  }
  const { assets, hashes, modelSha256 } = await runtime(directory)
  assert.equal(modelSha256, current.sha256)
  const readers = {
    baseline: await addBaseline(assets, baseline, previous),
    candidate: { ...current, workerSourceSha256: sha256(await readFile(join(root, workerSource))), assets: hashes },
  }
  const images = []
  for (const [i, row] of plan.rows.entries()) {
    const file = basename(row.id) + (row.format === 'png' ? '.png' : '.jpg')
    const capture = captures[i]
    assert.equal(capture.file, file)
    assert.equal(capture.format, row.format, file)
    assert(Math.abs(capture.width - row.geometry.width * row.dpr) <= 1, file)
    assert(Math.abs(capture.height - row.geometry.height * row.dpr) <= 1, file)
    images.push(await workerImage(row, capture, await readFile(join(input, 'images', file))))
  }
  const { browser, replies } = await runWorker(input, assets, images, { paired: true })
  const rows = pairedRows(plan.rows, images, replies, readers)
  return {
    protocol: {
      suite, planSha256: plan.hash, sourceSummarySha256: sha256(source), browser, ...readers,
      crop: false, warmupPairs: PAIR_WARMUPS, threadsPerWorker: 1, rounds: 1,
      timing: 'Chrome performance.now() from scan postMessage through the terminal reply, in milliseconds',
    },
    summary: pairedSummary(rows), rows,
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: {
    baseline: { type: 'string' }, input: { type: 'string' }, cohort: { type: 'boolean' },
  } })
  if (!values.input || !values.baseline) throw new Error('Pass --baseline <0.3 package> --input <transfer directory> [--cohort]')
  const output = join(values.input, 'worker-paired.json')
  if (existsSync(output)) throw new Error('Worker report already exists at ' + output)
  const result = await pairWorkers(values)
  await writeFile(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' })
  console.log(JSON.stringify(result.summary, null, 2))
}
