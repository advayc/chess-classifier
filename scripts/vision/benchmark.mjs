import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { cpus } from 'node:os'
import { createHash } from 'node:crypto'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { env } from 'onnxruntime-web/wasm'
import { flipPlacement, recognizeGray, resolveOrientation, rgbaToGray } from '@scoriiu/fenshot'
import { createTileClassifier, decodeBoard, extractTiles } from '@advayc/chess-tile-cnn'
import { makeScene } from './scenes.mjs'

const { values: options } = parseArgs({
  options: {
    fixtures: { type: 'string' },
    themes: { type: 'string' },
    model: { type: 'string' },
    output: { type: 'string', default: 'docs/vision/benchmark.json' },
    'fixtures-only': { type: 'boolean' },
    'accuracy-only': { type: 'boolean' },
  },
})
if (!options.fixtures || (!options.themes && !options['fixtures-only'])) {
  throw new Error('Usage: npm run benchmark:vision -- --fixtures <upstream fixture directory> --themes <rasterized themes>')
}

env.wasm.numThreads = 1
const baselinePath = new URL(import.meta.resolve('@scoriiu/fenshot/model/chess-tiles-v2.onnx'))
const candidatePath = options.model ?? new URL(import.meta.resolve('@advayc/chess-tile-cnn/model'))
const order = ['fenshot', 'chessTileCnn']
const metadata = { fenshot: { dependency: '@scoriiu/fenshot@0.1.6' }, chessTileCnn: { dependency: '@advayc/chess-tile-cnn@0.1.0' } }
const models = {}
for (const [name, path] of order.map((name, i) => [name, [baselinePath, candidatePath][i]])) {
  const bytes = await readFile(path)
  models[name] = await createTileClassifier(bytes)
  metadata[name].bytes = bytes.length
  metadata[name].sha256 = createHash('sha256').update(bytes).digest('hex')
}

function expand(placement) {
  return placement.replaceAll('/', '').replace(/[1-8]/g, n => '1'.repeat(Number(n)))
}
function score(placement, expected) {
  if (!placement) return 0
  const actual = expand(placement)
  return [...expand(expected)].filter((symbol, index) => symbol === actual[index]).length
}
function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b)
  const percentile = p => Number(sorted[Math.ceil(samples.length * p) - 1].toFixed(3))
  return { samples: sorted.length, p50Ms: percentile(0.50), p95Ms: percentile(0.95) }
}
async function grayscale(data) {
  const { data: rgba, info } = await sharp(data).ensureAlpha().toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })
  return rgbaToGray(rgba, info.width, info.height)
}

const manifest = JSON.parse(await readFile(join(options.fixtures, 'testset-manifest.json'), 'utf8'))
const fixtureScenes = await Promise.all(Object.entries(manifest).map(async ([name, expected]) => ({
  name, ...expected, gray: await grayscale(join(options.fixtures, name)),
})))
const golden = JSON.parse(await readFile(join(options.fixtures, 'example-meta.json'), 'utf8'))
const [x0, y0, x1, y1] = golden.corners
fixtureScenes.push({
  name: 'example-gray.u8.bin', fen: golden.expectedFen, orientation: 'white',
  bounds: { x0, y0, x1, y1 },
  gray: {
    width: golden.width, height: golden.height,
    data: Float32Array.from(await readFile(join(options.fixtures, 'example-gray.u8.bin'))),
  },
})
const entries = []
const watchedBatches = []

async function evaluate(group, scene) {
  const gray = scene.gray ?? await grayscale(scene.image)
  const fixedTiles = scene.bounds ? extractTiles(gray, scene.bounds) : null
  if (fixedTiles) watchedBatches.push(fixedTiles)
  const entry = { name: scene.name, group, expected: scene.fen, orientation: scene.orientation, models: {} }
  for (const [name, model] of Object.entries(models)) {
    const classify = async bounds => decodeBoard(await model.predict(extractTiles(gray, bounds)))
    const scan = await recognizeGray(gray, classify)
    const oriented = scan && resolveOrientation(scan.placement)
    const fixed = fixedTiles ? decodeBoard(await model.predict(fixedTiles)) : null
    const expectedRaw = scene.orientation === 'black' ? flipPlacement(scene.fen) : scene.fen
    entry.models[name] = {
      placement: oriented?.placement ?? null,
      bounds: scan?.corners ?? null,
      orientation: oriented?.orientation ?? null,
      reliable: scan?.reliable ?? false,
      plausible: scan?.plausible ?? false,
      tilesCorrect: score(oriented?.placement, scene.fen),
      minConfidence: scan ? Number(scan.minConfidence.toFixed(4)) : null,
      fixedTilesCorrect: fixed ? score(fixed.placement, expectedRaw) : null,
    }
  }
  entries.push(entry)
}

const negative = await grayscale(join(options.fixtures, 'reddit-chrome-no-board.png'))
const negativeControl = {}
const aggregate = {}
const measurements = {}
try {
  console.error('Scoring reference screenshots')
  for (const scene of fixtureScenes) await evaluate('upstream-screenshots', scene)
  if (!options['fixtures-only']) {
    for (const [group, count, heldOut] of [['rendered-familiar', 48, false], ['rendered-held-out', 24, true]]) {
      console.error(`Scoring ${group} boards`)
      for (let i = 0; i < count; i++) await evaluate(group, await makeScene(i, options.themes, heldOut))
    }
  }

  for (const [name, model] of Object.entries(models)) {
    const result = await recognizeGray(negative, async bounds => decodeBoard(await model.predict(extractTiles(negative, bounds))))
    negativeControl[name] = { rejected: !result?.plausible }
    aggregate[name] = Object.fromEntries([...new Set(entries.map(row => row.group))].map(group => {
      const boards = entries.filter(row => row.group === group).map(row => row.models[name])
      const fixed = boards.filter(row => row.fixedTilesCorrect !== null)
      return [group, {
        boards: boards.length, exactBoards: boards.filter(row => row.tilesCorrect === 64).length,
        tilesCorrect: boards.reduce((total, row) => total + row.tilesCorrect, 0),
        reliableWrong: boards.filter(row => row.reliable && row.tilesCorrect !== 64).length,
        fixedBoards: fixed.length, fixedTilesCorrect: fixed.reduce((total, row) => total + row.fixedTilesCorrect, 0),
      }]
    }))
    measurements[name] = { inference: [], fullScan: [] }
  }

  if (!options['accuracy-only']) {
    await measureLatency()
  }
} finally {
  await Promise.all(Object.values(models).map(model => model.dispose()))
}

async function measureLatency() {
  console.error('Measuring warm latency')
  // Warm both models and alternate which runs first. The inference timer excludes
  // tile extraction and FEN decoding. Full-scan timing starts at grayscale input.
  for (let i = 0; i < 132; i++) {
    const tiles = watchedBatches[i % watchedBatches.length]
    for (const name of i % 2 ? [...order].reverse() : order) {
      const start = performance.now()
      await models[name].predict(tiles)
      if (i >= 12) measurements[name].inference.push(performance.now() - start)
    }
  }
  for (let i = 0; i < 36; i++) {
    const { gray } = fixtureScenes[i % fixtureScenes.length]
    for (const name of i % 2 ? [...order].reverse() : order) {
      const classify = async bounds => decodeBoard(await models[name].predict(extractTiles(gray, bounds)))
      const start = performance.now()
      await recognizeGray(gray, classify)
      if (i >= 3) measurements[name].fullScan.push(performance.now() - start)
    }
  }
}

const latency = options['accuracy-only'] ? null : Object.fromEntries(Object.entries(measurements).map(([name, times]) => [
  name, { inference: stats(times.inference), fullScan: stats(times.fullScan) },
]))
const output = {
  environment: { node: process.version, platform: process.platform, arch: process.arch, cpu: cpus()[0].model, wasmThreads: env.wasm.numThreads },
  models: metadata, negativeControl, aggregate, latency, entries,
}
await writeFile(options.output, JSON.stringify(output, null, 2) + '\n')
console.log(JSON.stringify({ aggregate, latency, negativeControl }, null, 2))
for (const row of entries.filter(row => row.models.chessTileCnn.tilesCorrect !== 64 || row.models.fenshot.tilesCorrect !== 64)) {
  console.log(row.group, row.name, row.expected, ...order.map(name => row.models[name].placement))
}
