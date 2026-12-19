import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import * as ort from 'onnxruntime-web/wasm'
import sharp from 'sharp'
import { scorePlacement, scoreRead } from '../evaluation/metrics.mjs'
import { loadEngine } from '../evaluation/run.mjs'
import { sha256 } from '../evaluation/scenes.mjs'
import { makePlan } from './plan.mjs'
import { render } from './render.mjs'

export function options(args) {
  const { values } = parseArgs({ args, options: {
    baseline: { type: 'string' }, out: { type: 'string' }, model: { type: 'string' }, cohort: { type: 'boolean' },
    'original-layout': { type: 'boolean' },
  } })
  if (!values.baseline || !values.out || values.model === '') {
    throw new Error('Pass --baseline <0.3.0 package> --out <new directory> [--model <file.onnx>] [--cohort] [--original-layout]')
  }
  return { ...values, suite: values.cohort ? 'cohort' : 'development' }
}

async function scan(engine, image, row, tiles, decode, rgb = false) {
  let calls = 0
  const reader = {
    ...engine.session,
    predict(input, settings) {
      assert.equal(Boolean(settings?.rgb), rgb, 'Unexpected color path')
      calls++
      return engine.session.predict(input, settings)
    },
  }
  const read = await engine.readRegion(image, reader)
  // Use site semantics (raw screen order), with the textual key that generated this game.
  const expected = { placement: row.raw, orientation: row.orientation, fen: row.placement }
  const score = scoreRead({ seed: row.id, expected }, read, engine, false, image)
  const orientationCorrect = score.orientation === row.orientation
  // The model-only diagnostic uses known bounds. It never supplies a location hint to readRegion.
  const probs = await engine.session.predict(tiles.slice(), { board: true, rgb })
  const direct = scorePlacement(decode(probs).placement, row.raw)
  return {
    ...score, calls, viaCrop: Boolean(read?.viaCrop), orientationCorrect,
    orientedExact: orientationCorrect && score.orientedPlacement === row.placement,
    direct: { ...direct, exact: direct.placement === row.raw },
  }
}

export async function compare(row, bytes, engines, index) {
  // Preserve Chrome's native pixels, including viewports above the site benchmark's resize limit.
  const { data: rgba, info: { width, height } } = await sharp(bytes).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const { x, y, side } = row.geometry
  assert(Math.abs(width - row.geometry.width * row.dpr) <= 1 && Math.abs(height - row.geometry.height * row.dpr) <= 1)
  const bounds = { x0: x * row.dpr, y0: y * row.dpr, x1: (x + side) * row.dpr, y1: (y + side) * row.dpr }
  const { baseline, candidate } = engines
  const gray = { width, height, data: baseline.rgbaToGray(rgba, width, height).data }
  const tiles = baseline.extractTiles(gray, bounds)
  const result = { id: row.id, width, height, bounds }
  for (const key of index % 2 ? ['candidate', 'baseline'] : ['baseline', 'candidate']) {
    result[key] = await scan(engines[key], gray, row, tiles, baseline.decodeBoard)
  }
  if (candidate.session.supportsRgb) {
    const native = candidate.rgbaToGray(rgba, width, height)
    assert.equal(native.rgba, rgba)
    const colorTiles = candidate.sampleTiles(native, bounds, undefined, true)
    result.rgb = await scan(candidate, native, row, colorTiles, baseline.decodeBoard, true)
  }
  return result
}

function summarize(rows) {
  const result = { changes: {} }
  for (const key of rows[0].rgb ? ['baseline', 'candidate', 'rgb'] : ['baseline', 'candidate']) {
    const scans = rows.map(row => row[key])
    const count = test => scans.filter(test).length
    const rawExact = count(scan => scan.exact)
    result[key] = {
      boards: rows.length, rawExact, rawErrors: rows.length - rawExact, missed: count(scan => scan.missed),
      orientationCorrect: count(scan => scan.orientationCorrect), orientedExact: count(scan => scan.orientedExact),
      reliable: count(scan => scan.reliable), reliableCorrect: count(scan => scan.reliable && scan.orientedExact),
      reliableWrongRaw: count(scan => scan.reliable && !scan.exact),
      reliableWrongOriented: count(scan => scan.reliable && !scan.orientedExact),
      wrongFlagged: count(scan => !scan.reliable && !scan.missed && !scan.orientedExact),
      rawTilesCorrect: scans.reduce((n, scan) => n + scan.tilesCorrect, 0), totalTiles: 64 * rows.length,
      knownBoundsExact: count(scan => scan.direct.exact),
      knownBoundsTilesCorrect: scans.reduce((n, scan) => n + scan.direct.tilesCorrect, 0),
    }
    if (key === 'baseline') continue
    const changes = metric => ({
      recovered: rows.filter(row => !row.baseline[metric] && row[key][metric]).length,
      regressed: rows.filter(row => row.baseline[metric] && !row[key][metric]).length,
      wrongBoth: rows.filter(row => !row.baseline[metric] && !row[key][metric]).length,
    })
    result.changes[key] = { raw: changes('exact'), oriented: changes('orientedExact') }
  }
  return result
}

export function report(rows) {
  const groups = {}
  for (const field of ['annotation', 'layout', 'artwork', 'orientation', 'labeled', 'dpr', 'phase', 'format']) {
    const subsets = Object.groupBy(rows, row => row[field])
    groups[field] = Object.fromEntries(Object.entries(subsets).map(([name, subset]) => [name, summarize(subset)]))
  }
  return { all: summarize(rows), groups }
}

async function main({ baseline, model, out, suite, 'original-layout': originalLayout = false }) {
  ort.env.wasm.numThreads = 1
  sharp.concurrency(1)
  sharp.cache(false)
  const engines = { baseline: await loadEngine(baseline), candidate: await loadEngine(null, model) }
  const plan = makePlan(suite)
  await mkdir(out, { recursive: true })
  await writeFile(join(out, 'plan.json'), plan.text, { flag: 'wx' })
  const { browser, images } = await render(plan, resolve(out), { originalLayout })
  const rows = []
  try {
    for (const engine of Object.values(engines)) engine.session = await engine.start()
    for (const [index, row] of plan.rows.entries()) {
      const image = images[index]
      const bytes = await readFile(join(out, 'images', image.file))
      assert.equal(row.id, image.id)
      assert.equal(sha256(bytes), image.sha256)
      rows.push({
        ...image, annotation: row.annotated ? 'annotated' : 'ordinary', layout: row.layout,
        artwork: row.pieces.startsWith('3d_') ? '3D' : '2D', orientation: row.orientation,
        labeled: row.coordinates ? 'coordinates' : 'unlabeled', dpr: row.dpr, phase: row.phase, format: row.format,
        ...await compare(row, bytes, engines, index),
      })
      if ((index + 1) % 16 === 0) console.error('Compared', index + 1, 'of', plan.rows.length)
    }
  } finally {
    for (const engine of Object.values(engines)) await engine.session?.dispose()
  }
  const protocol = {
    layout: originalLayout ? 'original' : 'contained',
    suite, planSha256: plan.hash, browser, node: process.version, platform: process.platform, arch: process.arch,
    ort: ort.env.versions.web, threads: ort.env.wasm.numThreads, sharp: sharp.versions.sharp,
    baseline: engines.baseline.metadata, candidate: engines.candidate.metadata,
  }
  const summary = report(rows)
  await writeFile(join(out, 'summary.json'), JSON.stringify({ protocol, summary, rows }, null, 2) + '\n', { flag: 'wx' })
  console.log(JSON.stringify(summary.all, null, 2))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(options(process.argv.slice(2)))
}
