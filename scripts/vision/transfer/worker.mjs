// Replay accepted transfer screenshots through the prepared app worker. Accuracy only.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { build } from 'esbuild'
import sharp from 'sharp'
import { checkPlacement, rotate, sha256 } from '../evaluation/archive.mjs'
import { scorePlacement } from '../evaluation/metrics.mjs'
import { loadEngine } from '../evaluation/run.mjs'
import { makePlan } from './plan.mjs'
import { runWorker } from './worker-chrome.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const compression = {
  sharp: sharp.versions.sharp, vips: sharp.versions.vips, mozjpeg: sharp.versions.mozjpeg,
  maxBoardSide: 192, scale: 'min(1, maxBoardSide / (geometry.side * dpr))',
  dimensions: 'Round each full image dimension after scaling',
  resize: { fit: 'fill', kernel: 'lanczos3' }, jpeg: { quality: 62, chromaSubsampling: '4:2:0' },
}

export async function workerImage(row, capture, bytes, compressed = false) {
  const { id, file, sha256: hash, width, height } = capture
  assert.equal(id, row.id)
  assert.equal(sha256(bytes), hash, 'Changed screenshot ' + file)
  if (!compressed) return { id, file, sha256: hash, width, height, format: row.format, bytes }

  const image = sharp(bytes)
  const metadata = await image.metadata()
  assert.deepEqual([metadata.width, metadata.height], [width, height], 'Wrong source dimensions for ' + file)
  const scale = Math.min(1, compression.maxBoardSide / (row.geometry.side * row.dpr))
  const { data, info } = await image.resize(Math.round(width * scale), Math.round(height * scale), compression.resize)
    .jpeg(compression.jpeg).toBuffer({ resolveWithObject: true })
  return {
    id, file: file.replace(/\.\w+$/, '-small.jpg'), format: info.format, bytes: data,
    sha256: sha256(data), width: info.width, height: info.height,
    source: { file, sha256: hash, width, height },
  }
}

// Mirror scripts/prepare-assets.ts in memory, then serve only the prepared files.
// Timestamps alone cannot detect a worker copied from a different branch.
export async function runtime(directory = join(root, 'public/runtime'), photo = false) {
  const assets = new Map(), hashes = {}
  async function check(name, type, expected) {
    const actual = await readFile(join(directory, name)).catch(error => {
      throw new Error('Cannot read ' + name + '. Run npm run prepare-assets.', { cause: error })
    })
    if (!actual.equals(expected)) throw new Error('Stale ' + name + '. Run npm run prepare-assets.')
    hashes[name] = sha256(actual)
    assets.set('/runtime/' + name, [type, actual])
  }
  const model = fileURLToPath(import.meta.resolve(photo ? '@advayc/bettertile/photo-model' : '@advayc/bettertile/model'))
  await check(basename(model), 'application/octet-stream', await readFile(model))
  for (const extension of ['mjs', 'wasm']) {
    const file = 'ort-wasm-simd-threaded.' + extension
    await check(file, extension === 'wasm' ? 'application/wasm' : 'text/javascript',
      await readFile(join(root, 'node_modules/onnxruntime-web/dist', file)))
  }
  const bundle = await build({
    absWorkingDir: root, entryPoints: ['src/vision.worker.ts'], bundle: true, minify: true, write: false,
    platform: 'browser', format: 'esm', define: { 'process.env.NODE_ENV': '"production"' },
    external: ['./ort-wasm-simd-threaded.mjs', './ort-wasm-simd-threaded.wasm'],
  })
  await check('position-vision.js', 'text/javascript', bundle.outputFiles[0].contents)
  return { assets, hashes, modelSha256: hashes[basename(model)] }
}

export function score(row, image, reply, cutoff) {
  const read = reply.result
  const miss = reply.type === 'error'
  assert(miss ? !read && reply.message.includes('find a complete board') : reply.type === 'result' && read)
  const { id, file, sha256, width, height } = image
  if (read) {
    assert.deepEqual(read.detection.source, { width, height }, id)
    assert.equal(read.detection.tiles.length, 64, id)
    assert.equal(typeof read.reliable, 'boolean', id)
    assert(['white', 'black'].includes(read.orientation), id)
    assert.equal(read.placement, rotate(read.detection.placement, read.orientation), id)
    assert.ok(Number.isFinite(cutoff) && cutoff >= 0 && cutoff <= 1, id)
    const uncertain = []
    for (const [i, tile] of read.detection.tiles.entries()) {
      assert.ok(Number.isFinite(tile.confidence) && tile.confidence >= 0 && tile.confidence <= 1, id)
      assert.equal(tile.uncertain, tile.confidence < cutoff, id)
      if (tile.uncertain) uncertain.push(read.orientation === 'black' ? 63 - i : i)
    }
    assert.deepEqual(read.uncertain, uncertain, id)
    assert(!read.reliable || !read.uncertain.length, id)
  }
  const raw = scorePlacement(read?.detection.placement, row.raw)
  const orientationCorrect = read?.orientation === row.orientation
  return {
    id, file, sha256, width, height, ...(image.source && { source: image.source }),
    ...raw, exact: raw.placement === row.raw, missed: miss,
    orientation: read?.orientation ?? null, orientationCorrect, orientedPlacement: read?.placement ?? null,
    orientationUncertain: Boolean(read?.orientationUncertain),
    orientedExact: orientationCorrect && read.placement === row.placement, reliable: read?.reliable ?? false,
    uncertain: read?.uncertain ?? null, bounds: read?.detection.bounds ?? null, error: reply.message ?? null,
  }
}

export function checkWorkerRead({ id, raw, orientation, placement }, read) {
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

export function summarize(rows) {
  const count = predicate => rows.filter(predicate).length
  const rawExact = count(r => r.exact), orientedExact = count(r => r.orientedExact)
  const rawTilesCorrect = rows.reduce((n, r) => n + r.tilesCorrect, 0)
  return {
    boards: rows.length, rawExact, rawErrors: rows.length - rawExact, missed: count(r => r.missed),
    orientationCorrect: count(r => r.orientationCorrect), orientedExact, orientedErrors: rows.length - orientedExact,
    reliable: count(r => r.reliable), reliableCorrect: count(r => r.reliable && r.orientedExact),
    reliableWrongRaw: count(r => r.reliable && !r.exact),
    reliableWrongOriented: count(r => r.reliable && !r.orientedExact),
    orientationWarnings: count(r => r.orientationUncertain),
    wrongWithoutWarning: count(r => r.reliable && !r.orientationUncertain && !r.orientedExact),
    wrongFlagged: count(r => !r.reliable && !r.missed && !r.orientedExact),
    rawTilesCorrect, rawTileErrors: rows.length * 64 - rawTilesCorrect, totalTiles: rows.length * 64,
  }
}

export function checkCapture({ id, format, geometry, dpr }, capture) {
  const file = basename(id) + (format === 'png' ? '.png' : '.jpg')
  assert.equal(capture.id, id)
  assert.equal(capture.file, file)
  assert.equal(capture.format, format, file)
  for (const dimension of ['width', 'height']) {
    assert.ok(Number.isInteger(capture[dimension]) && Math.abs(capture[dimension] - geometry[dimension] * dpr) <= 1, file)
  }
  return file
}

export async function prepareReplay({ input, suite, directory, compressed = false }) {
  const plan = makePlan(suite)
  assert.equal(sha256(await readFile(join(input, 'plan.json'))), plan.hash, 'Wrong plan. Use --cohort only for the full run.')
  const source = await readFile(join(input, 'summary.json'))
  const { protocol, rows: captures } = JSON.parse(source)
  assert.equal(protocol.suite, suite)
  assert.equal(protocol.planSha256, plan.hash)
  assert.equal(captures.length, plan.rows.length)
  const { metadata } = await loadEngine()
  assert.deepEqual(protocol.candidate, metadata, 'Run transfer/run.mjs with the current packaged candidate first.')
  const { assets, hashes, modelSha256 } = await runtime(directory)
  assert.equal(modelSha256, metadata.sha256, 'Installed model differs from the workspace package.')
  const images = []
  if (compressed) sharp.concurrency(1)
  for (const [i, row] of plan.rows.entries()) {
    const capture = captures[i]
    const file = checkCapture(row, capture)
    const bytes = await readFile(join(input, 'images', file))
    images.push(await workerImage(row, capture, bytes, compressed))
  }
  return { plan, sourceSummarySha256: sha256(source), baseline: protocol.baseline, candidate: metadata, assets, hashes, images }
}

export async function replay(input, cohort = false, directory, compressed = false) {
  const suite = cohort ? 'cohort' : 'development'
  const { plan, sourceSummarySha256, candidate, assets, hashes, images } =
    await prepareReplay({ input, suite, directory, compressed })
  const { browser, replies } = await runWorker(input, assets, images)
  assert.equal(replies.length, plan.rows.length)
  const rows = replies.map((reply, i) => {
    assert.equal(reply.id, i)
    return score(plan.rows[i], images[i], reply, candidate.uncertainBelow)
  })
  return {
    protocol: {
      suite, planSha256: plan.hash, sourceSummarySha256, candidate,
      browser, assets: hashes, entry: 'position-vision.js', crop: false, timing: false,
      ...(compressed && { compression }),
    },
    summary: summarize(rows), rows,
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: {
    input: { type: 'string' }, cohort: { type: 'boolean' }, compressed: { type: 'boolean' },
  } })
  if (!values.input) throw new Error('Pass --input <transfer result directory> [--cohort] [--compressed]')
  const output = join(values.input, values.compressed ? 'worker-compressed.json' : 'worker.json')
  if (existsSync(output)) throw new Error('Worker report already exists at ' + output)
  const result = await replay(values.input, values.cohort, undefined, values.compressed)
  await writeFile(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' })
  console.log(JSON.stringify(result.summary, null, 2))
}
