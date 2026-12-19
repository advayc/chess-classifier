import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { cpus } from 'node:os'
import { createHash } from 'node:crypto'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { env } from 'onnxruntime-web/wasm'
// Historical comparison only. The app no longer depends on Fenshot; to re-run the old comparison, install it
// without saving: npm install --no-save @scoriiu/fenshot@0.1.6
const {
  extractTiles: referenceTiles, flipPlacement, probsToPlacement, recognizeGray, resolveOrientation, rgbaToGray,
} = await import('@scoriiu/fenshot').catch(() => {
  throw new Error('benchmark.mjs compares against Fenshot 0.1.6. Run: npm install --no-save @scoriiu/fenshot@0.1.6')
})
// Use the browser entry to time the same WASM backend as the screenshot worker.
import { createTileClassifier, decodeBoard, extractTiles } from '../../packages/bettertile/index.js'
import { makeNegativeScene, makeScene, makeStressScene, STRESS_THEMES } from './scenes.mjs'

const { values: options } = parseArgs({
  options: {
    fixtures: { type: 'string' },
    themes: { type: 'string' },
    model: { type: 'string' },
    legacy: { type: 'string' },
    output: { type: 'string', default: 'out/vision/benchmark.json' },
    'images-dir': { type: 'string' },
    'fixtures-only': { type: 'boolean' },
    'accuracy-only': { type: 'boolean' },
  },
})
if (!options.fixtures || (!options.themes && !options['fixtures-only'])) {
  throw new Error('Usage: npm run benchmark:vision -- --fixtures <reference fixture directory> --themes <rasterized themes>')
}

const BASELINE = 'fenshot'
const CURRENT = 'chessTileCnn'
const LEGACY = 'chessTileCnnV1'
const INFERENCE_SAMPLES = 144
const WARMUP = 12
const pkg = JSON.parse(await readFile(new URL('../../packages/bettertile/package.json', import.meta.url)))
const measured = options.model ? 'custom ONNX' : pkg.name + '@' + pkg.version
const specs = [
  [BASELINE, '@scoriiu/fenshot@0.1.6', new URL(import.meta.resolve('@scoriiu/fenshot/model/chess-tiles-v2.onnx'))],
  [CURRENT, measured, options.model ?? new URL(import.meta.resolve('@advayc/bettertile/model'))],
]
if (options.legacy) specs.push([LEGACY, '@advayc/bettertile@0.1.0', options.legacy])

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const roundedMs = ms => Number(ms.toFixed(3))
function ordered(items, offset) {
  const start = offset % items.length
  const rotated = [...items.slice(start), ...items.slice(0, start)]
  return items.length % 2 && offset % 2 ? rotated.reverse() : rotated
}

function expand(placement) {
  return placement.replaceAll('/', '').replace(/[1-8]/g, n => '1'.repeat(Number(n)))
}

function errors(placement, expected) {
  if (!placement) return null
  const actual = expand(placement)
  return Array.from(expand(expected)).flatMap((label, i) => label === actual[i] ? [] : [{
    square: 'abcdefgh'[i % 8] + (8 - Math.floor(i / 8)),
    expected: label,
    read: actual[i],
  }])
}

function summarizeTimes(samples) {
  const sorted = [...samples].sort((a, b) => a - b)
  const percentile = p => roundedMs(sorted[Math.ceil(samples.length * p) - 1])
  return { samples: sorted.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95) }
}

function iou(a, b) {
  if (!a || !b) return null
  const overlap = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) *
    Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0))
  const area = box => (box.x1 - box.x0) * (box.y1 - box.y0)
  return Math.round(overlap / (area(a) + area(b) - overlap) * 10000) / 10000
}

async function grayscale(data) {
  const { data: rgba, info } = await sharp(data).flatten({ background: '#fff' }).ensureAlpha()
    .toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })
  return rgbaToGray(rgba, info.width, info.height)
}

async function prepare(group, scene) {
  const { image, gray: prepared, ...metadata } = scene
  const gray = prepared ?? await grayscale(image)
  if (image && options['images-dir']) {
    const file = metadata.name.endsWith('.png') ? metadata.name : metadata.name + '.png'
    await writeFile(join(options['images-dir'], file), image)
  }
  return { ...metadata, group, gray, sha256: sha256(image ?? Buffer.from(gray.data)), width: gray.width, height: gray.height }
}

if (options['images-dir']) await mkdir(options['images-dir'], { recursive: true })
const manifest = JSON.parse(await readFile(join(options.fixtures, 'testset-manifest.json'), 'utf8'))
const fixtures = await Promise.all(Object.entries(manifest).map(async ([name, { fen, orientation }]) => prepare(
  'reference', { name, fen, orientation, image: await readFile(join(options.fixtures, name)) },
)))
const golden = JSON.parse(await readFile(join(options.fixtures, 'example-meta.json'), 'utf8'))
const [x0, y0, x1, y1] = golden.corners
const grayFixture = await readFile(join(options.fixtures, 'example-gray.u8.bin'))
fixtures.push(await prepare('reference', {
  name: 'example-gray.u8.bin', fen: golden.expectedFen, orientation: 'white',
  bounds: { x0, y0, x1, y1 },
  gray: { width: golden.width, height: golden.height, data: Float32Array.from(grayFixture) },
}))

const scenes = [...fixtures]
const negatives = [await prepare('no-board', {
  name: 'reddit-chrome-no-board.png',
  image: await readFile(join(options.fixtures, 'reddit-chrome-no-board.png')),
})]
if (!options['fixtures-only']) {
  for (const [group, count, heldOut] of [['familiar', 48, false], ['prior-hard', 24, true]]) {
    for (let i = 0; i < count; i++) scenes.push(await prepare(group, await makeScene(i, options.themes, heldOut)))
  }
  for (const theme of STRESS_THEMES) {
    const group = theme === 'lichess-chessboart' ? 'unseen' : 'style-regression'
    for (let i = 0; i < 24; i++) scenes.push(await prepare(group, await makeStressScene(theme, i, options.themes)))
  }
  for (let i = 0; i < 24; i++) negatives.push(await prepare('no-board', await makeNegativeScene(i)))
}

// Interleave input cohorts with a seeded shuffle. No timing-dependent case selection.
let randomSeed = 23031
function shuffle(items) {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    randomSeed = (Math.imul(randomSeed, 1664525) + 1013904223) >>> 0
    const other = Math.floor(randomSeed / 2 ** 32 * (i + 1))
    const item = result[i]
    result[i] = result[other]
    result[other] = item
  }
  return result
}

function scanImage(model, gray, measure) {
  let classifierCalls = 0
  const start = measure ? performance.now() : 0
  const promise = recognizeGray(gray, async bounds => {
    classifierCalls++
    const tiles = model.extract(gray, bounds)
    return model.decode(await model.session.predict(tiles))
  })
  return promise.then(scan => {
    const orientation = scan?.plausible ? resolveOrientation(scan.placement) : null
    return { scan, orientation, classifierCalls, ms: measure ? roundedMs(performance.now() - start) : null }
  })
}

async function evaluate(scene, model, measure) {
  const { scan, orientation, ms, classifierCalls } = await scanImage(model, scene.gray, measure)
  const common = { scanMs: ms, classifierCalls, bounds: scan?.corners ?? null }
  if (!scene.fen) return { ...common, rejected: !orientation, rawPlacement: scan?.placement ?? null }
  const placement = orientation?.placement ?? null
  const mismatches = errors(placement, scene.fen)
  const expectedRaw = scene.orientation === 'black' ? flipPlacement(scene.fen) : scene.fen
  const fixed = scene.fixedTiles && model.decode(await model.session.predict(scene.fixedTiles))
  const fixedErrors = fixed ? errors(fixed.placement, expectedRaw) : null
  const boardIou = iou(scene.bounds, scan?.corners)
  const exact = mismatches?.length === 0
  const reliable = Boolean(orientation && scan.reliable)
  return {
    ...common,
    rawPlacement: scan?.placement ?? null, placement, exact, reliable,
    orientation: orientation?.orientation ?? null,
    tilesCorrect: placement ? 64 - mismatches.length : 0,
    fixedTilesCorrect: fixedErrors ? 64 - fixedErrors.length : null,
    fixedPlacement: fixed?.placement ?? null,
    boardIou, mismatches,
    minConfidence: scan ? Number(scan.minConfidence.toFixed(4)) : null,
    confidences: scan?.confidences.map(score => Number(score.toFixed(3))) ?? null,
    outcome: !placement ? 'missed' : reliable ? (exact ? 'exact' : 'wrong-accepted') : (exact ? 'exact-flagged' : 'wrong-flagged'),
    failureStage: exact ? null : !placement ? 'no-plausible-board' :
      scan.placement === expectedRaw ? 'orientation' :
      boardIou !== null && boardIou < 0.9 ? 'bounds' : 'tile-labels',
  }
}

const models = {}
const metadata = {}
const entries = new Map()
const negativeControls = []
const inference = []
const timed = !options['accuracy-only']
env.wasm.numThreads = 1
try {
  for (const [name, dependency, path] of specs) {
    const bytes = await readFile(path)
    models[name] = {
      session: await createTileClassifier(bytes),
      extract: name === BASELINE ? referenceTiles : extractTiles,
      decode: name === BASELINE ? probsToPlacement : decodeBoard,
    }
    metadata[name] = { dependency, bytes: bytes.length, sha256: sha256(bytes) }
  }
  const names = Object.keys(models)
  for (const scene of scenes) scene.fixedTiles = scene.bounds && extractTiles(scene.gray, scene.bounds)
  const batches = shuffle(scenes.filter(scene => scene.fixedTiles))
  const scanOrder = shuffle(scenes)
  if (timed) {
    console.error('Warming each WASM session')
    for (let i = 0; i < WARMUP; i++) {
      for (const name of ordered(names, i)) {
        await models[name].session.predict(batches[i % batches.length].fixedTiles)
        await scanImage(models[name], scanOrder[i % scanOrder.length].gray, false)
      }
    }

    console.error('Timing identical pre-cropped 64-tile batches')
    for (let i = 0; i < INFERENCE_SAMPLES; i++) {
      const { name: image, fixedTiles } = batches[i % batches.length]
      const timings = {}
      for (const name of ordered(names, i)) {
        const start = performance.now()
        await models[name].session.predict(fixedTiles)
        timings[name] = roundedMs(performance.now() - start)
      }
      inference.push({ image, timings })
    }
  }

  console.error(`Scoring ${scenes.length} board screenshots and ${negatives.length} negatives`)
  for (const [i, scene] of [...scanOrder, ...negatives].entries()) {
    const { gray, fixedTiles, fen, ...rest } = scene
    const record = { ...rest, expected: fen ?? null, models: {} }
    for (const name of ordered(names, i)) record.models[name] = await evaluate(scene, models[name], timed)
    if (fen) entries.set(scene.name, record)
    else negativeControls.push(record)
    if ((i + 1) % 24 === 0) console.error(`${i + 1}/${scenes.length + negatives.length} screenshots`)
  }
} finally {
  await Promise.all(Object.values(models).map(model => model.session.dispose()))
}

function summarizeAccuracy(rows, name) {
  const subsets = rows.map(row => row.models[name])
  const byOutcome = outcome => subsets.filter(row => row.outcome === outcome).length
  const exactBoards = subsets.filter(row => row.exact).length
  const boards = subsets.length
  return {
    boards, exactBoards, failedBoards: boards - exactBoards,
    failedRate: (boards - exactBoards) / boards,
    missed: byOutcome('missed'),
    exactFlagged: byOutcome('exact-flagged'),
    wrongFlagged: byOutcome('wrong-flagged'),
    wrongAccepted: byOutcome('wrong-accepted'),
    tilesCorrect: subsets.reduce((total, row) => total + row.tilesCorrect, 0),
    fixedBoards: subsets.filter(row => row.fixedTilesCorrect !== null).length,
    fixedTilesCorrect: subsets.reduce((total, row) => total + (row.fixedTilesCorrect ?? 0), 0),
  }
}

const results = scenes.map(scene => entries.get(scene.name))
const groups = [...new Set(results.map(row => row.group))]
const aggregate = Object.fromEntries(Object.keys(models).map(name => [name, {
  all: summarizeAccuracy(results, name),
  cohorts: Object.fromEntries(groups.map(group => [group, summarizeAccuracy(results.filter(row => row.group === group), name)])),
  stressThemes: Object.fromEntries(STRESS_THEMES.flatMap(theme => {
    const rows = results.filter(row => row.theme === theme)
    return rows.length ? [[theme, summarizeAccuracy(rows, name)]] : []
  })),
  negativesRejected: negativeControls.filter(row => row.models[name].rejected).length,
}]))
const latency = timed ? Object.fromEntries(Object.keys(models).map(name => [name, {
  inference: summarizeTimes(inference.map(row => row.timings[name])),
  fullScan: summarizeTimes(results.map(row => row.models[name].scanMs)),
}])) : null
const paired = timed ? Object.fromEntries([BASELINE, LEGACY].filter(name => name in models).map(name => [
  name, Object.fromEntries([
    ['inference', inference.map(row => [row.timings[name], row.timings[CURRENT]])],
    ['fullScan', results.map(row => [row.models[name].scanMs, row.models[CURRENT].scanMs])],
  ].map(([stage, timings]) => [stage, {
    candidateFaster: timings.filter(([base, candidate]) => candidate < base).length,
    samples: timings.length,
    medianSpeedup: summarizeTimes(timings.map(([base, candidate]) => base / candidate)).p50Ms,
  }])),
])) : null
const output = {
  schemaVersion: 2,
  environment: {
    node: process.version, platform: process.platform, arch: process.arch, cpu: cpus()[0].model,
    runtime: 'onnxruntime-web@1.27.0', wasmThreads: env.wasm.numThreads,
  },
  models: metadata, aggregate, latency, paired, inference, negativeControls, entries: results,
}
await mkdir(dirname(options.output), { recursive: true })
await writeFile(options.output, JSON.stringify(output, null, 2) + '\n')
console.log(JSON.stringify({ aggregate, latency, paired }, null, 2))
