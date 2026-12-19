// Supplemental replay of the primary files in both app workers. See pages.md.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { cpus } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { gunzipSync, gzipSync } from 'node:zlib'
import sharp from 'sharp'
import { checkPlacement, rotate, sourceName } from '../evaluation/archive.mjs'
import { scorePlacement } from '../evaluation/metrics.mjs'
import { loadEngine } from '../evaluation/run.mjs'
import { sha256 } from '../evaluation/scenes.mjs'
import { addBaseline, pairedRows, pairedSummary } from './pair-worker.mjs'
import { PAIR_WARMUPS, runWorker } from './worker-chrome.mjs'
import { runtime, workerImage } from './worker.mjs'

const batchSize = 192, batches = 32
const digest = /^[0-9a-f]{64}$/
const worker = new URL('../../../src/vision.worker.ts', import.meta.url)
const lines = bytes => gunzipSync(bytes).toString('utf8').trimEnd().split('\n')

export function page(row) {
  const { id, sha256, sourceWidth: width, sourceHeight: height, jpeg, expected } = row
  assert.equal(typeof jpeg, 'boolean', id)
  assert.ok([width, height].every(n => Number.isInteger(n) && n > 0), id)
  return {
    id, file: sourceName(row), sha256, width, height, format: jpeg ? 'jpeg' : 'png',
    raw: expected.placement, placement: expected.fen, orientation: expected.orientation,
  }
}

async function primary(input) {
  // The existing verifier checks all 7,860 records, the seed plan, labels and totals.
  const verifier = fileURLToPath(new URL('../evaluation/verify.mjs', import.meta.url))
  execFileSync(process.execPath, [verifier, input], { stdio: 'inherit' })
  const source = await readFile(join(input, 'summary.json'))
  const { run, rowsSha256 } = JSON.parse(source)
  assert.equal(run.suite, 'all')
  assert.equal(run.cases, 7860)
  assert.equal(run.candidate.version, '0.4.0')
  assert.equal(run.candidate.sha256, 'f0e41421adc24ac008fc3b8f02c9bd707610776e1fb90691bb47524ddec70908')
  const bytes = await readFile(join(input, 'rows.jsonl.gz'))
  assert.equal(sha256(bytes), rowsSha256)
  const plan = lines(bytes).slice(0, batches * batchSize).map((line, i) => {
    const row = JSON.parse(line)
    assert.equal(row.id, i < 4096 ? 'seen-' + i : 'busy-' + (i - 4096))
    return page(row)
  })
  assert.equal(plan.length, 6144)
  const settings = {
    suite: 'primary', sourceSuite: run.suite, sourceSummarySha256: sha256(source), sourceRowsSha256: rowsSha256,
    batches, batchSize, warmupPairsPerBatch: PAIR_WARMUPS, rounds: 1, threadsPerWorker: 1, crop: false,
    timing: 'Chrome performance.now() from scan postMessage through the terminal reply, in milliseconds',
  }
  return { plan, settings, run }
}

function checkReaders(protocol, run) {
  assert.equal(protocol.baseline.revision, '93787747445eec7cad204208460a4be42f3c1848')
  assert.equal(protocol.baseline.workerSourceSha256, '0ad51e607ea2d002ac9ed4fc8047768705a0cce682fea0720c693aa2e0c42248')
  for (const key of ['baseline', 'candidate']) {
    const { assets, workerSourceSha256, revision, ...metadata } = protocol[key]
    assert.deepEqual(metadata, run[key], 'Different ' + key + ' from the primary comparison')
    assert.match(workerSourceSha256, digest)
    assert.equal(assets[key === 'baseline' ? 'chess-tile-cnn-v2.onnx' : 'chess-tile-cnn-v4.onnx'], metadata.sha256)
    assert.match(assets['position-vision.js'], digest)
    for (const name of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
      assert.match(assets[name], digest)
      assert.equal(assets[name], protocol.candidate.assets[name])
    }
  }
}

// Check the facts needed to recompute every aggregate from saved worker output.
export function checkRows(plan, rows) {
  assert.equal(rows.length, plan.length)
  for (const [i, expected] of plan.entries()) {
    const { id, file, sha256, width, height, raw, placement, orientation } = expected
    const { baseline, candidate, ...image } = rows[i]
    const first = i % 2 ? 'candidate' : 'baseline'
    assert.deepEqual(image, { id, file, sha256, width, height, first }, id)
    assert.equal(baseline.orientationUncertain, false, id)
    for (const [key, read] of Object.entries({ baseline, candidate })) {
      assert.equal(read.sourceId, 2 * (PAIR_WARMUPS + i % batchSize) + Number(key !== first), id)
      assert.ok(Number.isFinite(read.ms) && read.ms > 0 && Number(read.ms.toFixed(4)) === read.ms, id)
      const missed = read.placement === null
      assert.equal(typeof read.reliable, 'boolean', id)
      assert.equal(typeof read.orientationUncertain, 'boolean', id)
      if (missed) {
        assert.match(read.error, /find a complete board/, id)
        for (const key of ['orientation', 'bounds', 'uncertain']) assert.equal(read[key], null, id)
        assert.ok(!read.reliable && !read.orientationUncertain, id)
      } else {
        checkPlacement(read.placement, id)
        assert.ok(['white', 'black'].includes(read.orientation), id)
        assert.equal(read.error, null, id)
        const b = read.bounds
        assert.ok(b && [b.x, b.y, b.width, b.height].every(Number.isFinite) && b.width > 0 && b.height > 0, id)
        const indices = read.uncertain
        assert.ok(Array.isArray(indices) && indices.every(n => Number.isInteger(n) && n >= 0 && n < 64), id)
        assert.equal(new Set(indices).size, indices.length, id)
        assert.ok(!read.reliable || indices.length === 0, id)
      }
      const orientationCorrect = read.orientation === orientation
      const orientedPlacement = rotate(read.placement, read.orientation)
      assert.deepEqual(read, {
        ...read, ...scorePlacement(read.placement, raw), missed, exact: read.placement === raw,
        orientationCorrect, orientedPlacement, orientedExact: orientationCorrect && orientedPlacement === placement,
      }, id)
    }
  }
}

export function summary(rows) {
  const result = pairedSummary(rows)
  for (const [name, field] of [['raw', 'exact'], ['oriented', 'orientedExact']]) {
    const before = result.baseline[name + 'Errors'], after = result.candidate[name + 'Errors']
    result.paired[name] = {
      fixed: rows.filter(r => !r.baseline[field] && r.candidate[field]).length,
      regressions: rows.filter(r => r.baseline[field] && !r.candidate[field]).length,
      errorReductionFactor: after ? Number((before / after).toFixed(4)) : null,
    }
  }
  return result
}

async function verify(out, { settings, plan, run }) {
  const report = JSON.parse(await readFile(join(out, 'summary.json')))
  const { browser, ...protocol } = report.protocol
  for (const [key, value] of Object.entries(settings)) assert.deepEqual(protocol[key], value, key)
  checkReaders(protocol, run)
  assert.match(browser, /Chrome\//)
  assert.match(protocol.executableSha256, digest)
  assert.match(protocol.runnerSha256, digest)
  const bytes = await readFile(join(out, 'rows.jsonl.gz'))
  assert.equal(sha256(bytes), report.rowsSha256)
  const rows = lines(bytes).map(line => JSON.parse(line))
  checkRows(plan, rows)
  assert.equal(report.batchSha256.length, batches)
  for (let i = 0; i < batches; i++) {
    const batch = { browser, rows: rows.slice(i * batchSize, (i + 1) * batchSize) }
    assert.equal(batchHash(protocol, i, batch), report.batchSha256[i], 'Changed batch ' + i)
  }
  assert.deepEqual(summary(rows), report.summary)
  return report.summary
}

async function executableHash() {
  const name = process.env.CHROME_BIN || 'google-chrome'
  const path = name.includes('/') ? name : process.env.PATH.split(delimiter).map(dir => join(dir, name)).find(existsSync)
  assert.ok(path, 'Set CHROME_BIN to a Chrome executable')
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

async function save(path, bytes) {
  await writeFile(path + '.tmp', bytes)
  await rename(path + '.tmp', path)
}

// Bind each completed batch to the readers, browser, input archive and batch index.
export function batchHash(protocol, index, { browser, rows }) {
  return sha256(JSON.stringify([protocol, index, browser, rows]))
}

async function replay({ input, out, baseline, resume, 'images-dir': images = join(input, 'images') }, { plan, settings, run }) {
  const previous = (await loadEngine(baseline)).metadata
  const current = (await loadEngine()).metadata
  assert.deepEqual(previous, run.baseline)
  assert.deepEqual(current, run.candidate)
  const { assets, hashes } = await runtime()
  const scripts = ['pages.mjs', 'pair-worker.mjs', 'worker-chrome.mjs', 'worker.mjs', '../evaluation/metrics.mjs']
  const protocol = {
    ...settings, platform: process.platform, arch: process.arch, cpu: cpus()[0].model,
    runnerSha256: sha256(Buffer.concat(await Promise.all(scripts.map(name => readFile(new URL(name, import.meta.url)))))),
    executableSha256: await executableHash(),
    baseline: await addBaseline(assets, baseline, previous),
    candidate: { ...current, workerSourceSha256: sha256(await readFile(worker)), assets: hashes },
  }
  checkReaders(protocol, run)
  await mkdir(out, { recursive: true })
  const files = await readdir(out)
  assert.ok(!files.length || resume, 'Choose an empty --out directory or use --resume')
  assert.ok(!files.includes('summary.json'), 'Report already exists. Use --verify.')
  const manifest = join(out, 'run.json')
  if (resume) assert.deepEqual(JSON.parse(await readFile(manifest)), protocol, 'Changed replay settings or assets')
  else await writeFile(manifest, JSON.stringify(protocol, null, 2) + '\n', { flag: 'wx' })
  const rows = [], batchSha256 = []
  let browser
  for (let index = 0; index < batches; index++) {
    const pages = plan.slice(index * batchSize, (index + 1) * batchSize)
    const path = join(out, 'batch-' + index + '.json')
    const reuse = resume && existsSync(path)
    const inputs = []
    for (const p of pages) {
      const image = await workerImage(p, p, await readFile(join(images, p.file)))
      const { width, height, format } = await sharp(image.bytes).metadata()
      assert.deepEqual({ width, height, format }, { width: p.width, height: p.height, format: p.format }, p.id)
      if (!reuse) inputs.push(image)
    }
    let batch
    if (reuse) {
      batch = JSON.parse(await readFile(path))
      assert.equal(batch.sha256, batchHash(protocol, index, batch), 'Changed run or corrupted batch ' + index)
    } else {
      const result = await runWorker(out, assets, inputs, { paired: true })
      batch = { browser: result.browser, rows: pairedRows(pages, inputs, result.replies, protocol) }
      batch.sha256 = batchHash(protocol, index, batch)
    }
    browser ??= batch.browser
    assert.match(browser, /Chrome\//)
    assert.equal(batch.browser, browser, 'Changed browser')
    checkRows(pages, batch.rows)
    if (!reuse) await save(path, JSON.stringify(batch))
    batchSha256.push(batch.sha256)
    rows.push(...batch.rows)
    console.error(reuse ? 'Verified' : 'Completed', index + 1, 'of', batches, 'batches')
  }
  checkRows(plan, rows)
  const bytes = gzipSync(rows.map(row => JSON.stringify(row) + '\n').join(''), { level: 9 })
  const report = { protocol: { ...protocol, browser }, batchSha256, rowsSha256: sha256(bytes), summary: summary(rows) }
  await save(join(out, 'rows.jsonl.gz'), bytes)
  await save(join(out, 'summary.json'), JSON.stringify(report, null, 2) + '\n')
  return report.summary
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: {
    input: { type: 'string' }, out: { type: 'string' }, baseline: { type: 'string' },
    'images-dir': { type: 'string' }, resume: { type: 'boolean' }, verify: { type: 'boolean' },
  } })
  if (!values.input || !values.out || (values.verify ? values.resume || values.baseline || values['images-dir'] : !values.baseline)) {
    throw new Error('Pass --input <all archive> --out <app directory> and either --verify or --baseline <0.3 package> [--images-dir <dir>] [--resume]')
  }
  const source = await primary(values.input)
  const result = values.verify ? await verify(values.out, source) : await replay(values, source)
  console.log(JSON.stringify(result, null, 2))
}
