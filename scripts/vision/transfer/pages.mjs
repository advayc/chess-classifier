// Supplemental replay of the primary files in the app worker(s). See pages.md.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync } from 'node:fs'
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises'
import { cpus } from 'node:os'
import { delimiter, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { createGunzip, gunzipSync, gzipSync } from 'node:zlib'
import sharp from 'sharp'
import { checkPlacement, rotate, sourceName } from '../evaluation/archive.mjs'
import { scorePlacement } from '../evaluation/metrics.mjs'
import { loadEngine } from '../evaluation/run.mjs'
import { sha256 } from '../evaluation/scenes.mjs'
import { addBaseline, pairedRows, pairedSummary } from './pair-worker.mjs'
import { PAIR_WARMUPS, runWorker } from './worker-chrome.mjs'
import { runtime, score, summarize, workerImage } from './worker.mjs'

const batchSize = 192, batches = 32
const digest = /^[0-9a-f]{64}$/
const worker = new URL('../../../src/vision.worker.ts', import.meta.url)
const model = 'f0e41421adc24ac008fc3b8f02c9bd707610776e1fb90691bb47524ddec70908'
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

// Stop exactly at the last primary newline, even if a live journal has a partial tail.
export async function prefix(stream, expectedHash, count = batches * batchSize) {
  const parts = []
  for await (const chunk of stream) {
    let end = -1
    while ((end = chunk.indexOf(10, end + 1)) !== -1) {
      if (--count === 0) {
        parts.push(chunk.subarray(0, end + 1))
        const bytes = Buffer.concat(parts)
        assert.equal(sha256(bytes), expectedHash, 'Changed primary rows')
        return bytes.toString('utf8').slice(0, -1).split('\n')
      }
    }
    parts.push(chunk)
  }
  throw new Error('Incomplete primary archive')
}

export function primaryPage(row, i) {
  const group = i < 4096 ? 'seen' : 'busy'
  const index = i < 4096 ? i : i - 4096
  assert.equal(row.id, group + '-' + index)
  assert.equal(row.group, group)
  assert.equal(row.index, index)
  assert.equal(row.seed, 17839 * 100003 + index * 7919 + (group === 'busy' ? 2 : 0))
  assert.match(row.sha256, digest)
  const p = page(row)
  checkPlacement(p.raw, p.id)
  assert.ok(['white', 'black'].includes(p.orientation))
  assert.equal(rotate(p.raw, p.orientation), p.placement, p.id)
  return p
}

async function accuracySource(input) {
  const measurements = new URL('../../../docs/vision/v4/measurements.json', import.meta.url)
  const { primaryRowsSha256 } = JSON.parse(await readFile(measurements))
  const packed = join(input, 'rows.jsonl.gz')
  const final = existsSync(packed) && existsSync(join(input, 'summary.json'))
  const run = final ? JSON.parse(await readFile(join(input, 'summary.json'))).run
    : JSON.parse(await readFile(join(input, 'run.json')))
  assert.equal(run.suite, 'all')
  assert.equal(run.siteSeed, 17839)
  assert.equal(run.candidate.version, '0.4.0')
  assert.equal(run.candidate.sha256, model)
  const stream = final ? createReadStream(packed).pipe(createGunzip()) : createReadStream(join(input, 'rows.jsonl'))
  const first = await prefix(stream, primaryRowsSha256)
  const plan = first.map((line, i) => primaryPage(JSON.parse(line), i))
  assert.equal(plan.length, 6144)
  assert.equal(new Set(plan.map(p => p.sha256)).size, plan.length)
  const settings = {
    schemaVersion: 1, suite: 'primary', mode: 'candidate-only', primaryRowsSha256,
    batches, batchSize, threadsPerWorker: 1, crop: false, timing: false,
  }
  return { plan, settings, run }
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
  assert.equal(run.candidate.sha256, model)
  const bytes = await readFile(join(input, 'rows.jsonl.gz'))
  assert.equal(sha256(bytes), rowsSha256)
  const plan = lines(bytes).slice(0, batches * batchSize).map((line, i) => primaryPage(JSON.parse(line), i))
  assert.equal(plan.length, 6144)
  const settings = {
    suite: 'primary', sourceSuite: run.suite, sourceSummarySha256: sha256(source), sourceRowsSha256: rowsSha256,
    batches, batchSize, warmupPairsPerBatch: PAIR_WARMUPS, rounds: 1, threadsPerWorker: 1, crop: false,
    timing: 'Chrome performance.now() from scan postMessage through the terminal reply, in milliseconds',
  }
  return { plan, settings, run }
}

function checkReaders(protocol, run) {
  const solo = protocol.mode === 'candidate-only'
  if (solo) {
    assert.equal(protocol.baseline, undefined)
    assert.equal(protocol.candidate.workerSourceSha256, 'b2f3c2a1eeffcd7fa63f876e73962269cc9bb5890816cceb0a48d0c01234fd49')
  } else {
    assert.equal(protocol.baseline.revision, '93787747445eec7cad204208460a4be42f3c1848')
    assert.equal(protocol.baseline.workerSourceSha256, '0ad51e607ea2d002ac9ed4fc8047768705a0cce682fea0720c693aa2e0c42248')
  }
  for (const key of solo ? ['candidate'] : ['baseline', 'candidate']) {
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

export function candidateRows(plan, images, replies, cutoff) {
  assert.equal(replies.length, plan.length)
  assert.equal(images.length, plan.length)
  return replies.map((reply, i) => {
    assert.equal(reply.id, i)
    for (const tile of reply.result?.detection.tiles ?? []) {
      assert.ok(Number.isFinite(tile.confidence) && tile.confidence >= 0 && tile.confidence <= 1)
      assert.equal(tile.uncertain, tile.confidence < cutoff)
    }
    const { id, file, sha256, width, height, ...read } = score(plan[i], images[i], reply)
    return { id, file, sha256, width, height, candidate: { ...read, sourceId: i } }
  })
}

// Check the facts needed to recompute every aggregate from saved worker output.
export function checkRows(plan, rows, solo = false) {
  assert.equal(rows.length, plan.length)
  for (const [i, expected] of plan.entries()) {
    const { id, file, sha256, width, height, raw, placement, orientation } = expected
    const { baseline, candidate, ...image } = rows[i]
    const first = i % 2 ? 'candidate' : 'baseline'
    assert.deepEqual(image, { id, file, sha256, width, height, ...(!solo && { first }) }, id)
    if (solo) assert.equal(baseline, undefined, id)
    else assert.equal(baseline.orientationUncertain, false, id)
    for (const [key, read] of Object.entries(solo ? { candidate } : { baseline, candidate })) {
      if (solo) {
        assert.equal(read.sourceId, i % batchSize, id)
        assert.equal(read.ms, undefined, id)
      } else {
        assert.equal(read.sourceId, 2 * (PAIR_WARMUPS + i % batchSize) + Number(key !== first), id)
        assert.ok(Number.isFinite(read.ms) && read.ms > 0 && Number(read.ms.toFixed(4)) === read.ms, id)
      }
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

export function summary(rows, solo = false) {
  if (solo) return { candidate: summarize(rows.map(row => row.candidate)) }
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
  const solo = settings.mode === 'candidate-only'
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
  checkRows(plan, rows, solo)
  assert.equal(report.batchSha256.length, batches)
  for (let i = 0; i < batches; i++) {
    const batch = { browser, rows: rows.slice(i * batchSize, (i + 1) * batchSize) }
    assert.equal(batchHash(protocol, i, batch), report.batchSha256[i], 'Changed batch ' + i)
  }
  assert.deepEqual(summary(rows, solo), report.summary)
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
  const solo = settings.mode === 'candidate-only'
  const previous = !solo && (await loadEngine(baseline)).metadata
  const current = (await loadEngine()).metadata
  if (!solo) assert.deepEqual(previous, run.baseline)
  assert.deepEqual(current, run.candidate)
  const { assets, hashes } = await runtime()
  const scripts = ['pages.mjs', 'pair-worker.mjs', 'worker-chrome.mjs', 'worker.mjs', '../evaluation/metrics.mjs']
  const protocol = {
    ...settings, platform: process.platform, arch: process.arch, cpu: cpus()[0].model,
    runnerSha256: sha256(Buffer.concat(await Promise.all(scripts.map(name => readFile(new URL(name, import.meta.url)))))),
    executableSha256: await executableHash(),
    ...(!solo && { baseline: await addBaseline(assets, baseline, previous) }),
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
      const { browser, replies } = await runWorker(out, assets, inputs, { paired: !solo })
      batch = { browser, rows: solo ? candidateRows(pages, inputs, replies, current.uncertainBelow)
        : pairedRows(pages, inputs, replies, protocol) }
      batch.sha256 = batchHash(protocol, index, batch)
    }
    browser ??= batch.browser
    assert.match(browser, /Chrome\//)
    assert.equal(batch.browser, browser, 'Changed browser')
    checkRows(pages, batch.rows, solo)
    if (!reuse) await save(path, JSON.stringify(batch))
    batchSha256.push(batch.sha256)
    rows.push(...batch.rows)
    console.error(reuse ? 'Verified' : 'Completed', index + 1, 'of', batches, 'batches')
  }
  checkRows(plan, rows, solo)
  const bytes = gzipSync(rows.map(row => JSON.stringify(row) + '\n').join(''), { level: 9 })
  const report = { protocol: { ...protocol, browser }, batchSha256, rowsSha256: sha256(bytes), summary: summary(rows, solo) }
  await save(join(out, 'rows.jsonl.gz'), bytes)
  await save(join(out, 'summary.json'), JSON.stringify(report, null, 2) + '\n')
  return report.summary
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: {
    input: { type: 'string' }, out: { type: 'string' }, baseline: { type: 'string' },
    'images-dir': { type: 'string' }, resume: { type: 'boolean' }, verify: { type: 'boolean' }, 'candidate-only': { type: 'boolean' },
  } })
  const solo = values['candidate-only']
  if (!values.input || !values.out || (values.verify ? values.resume || values.baseline || values['images-dir']
    : solo ? values.baseline : !values.baseline)) {
    throw new Error('Pass --input <archive> --out <app directory> [--candidate-only | --baseline <0.3 package>] [--images-dir <dir>] [--resume | --verify]')
  }
  const source = await (solo ? accuracySource : primary)(values.input)
  const result = values.verify ? await verify(values.out, source) : await replay(values, source)
  console.log(JSON.stringify(result, null, 2))
}
