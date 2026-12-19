// Accuracy of BetterTile's own board finder on the same scene set as benchmark.mjs.
// Usage: node scripts/vision/detect-benchmark.mjs --fixtures <dir> --themes <rasterized themes> [--output file.json]
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { createTileClassifier, orientPlacement, readBoard, rgbaToGray } from '../../packages/bettertile/node.js'
import { makeNegativeScene, makeScene, makeStressScene, STRESS_THEMES } from './scenes.mjs'

const { values: options } = parseArgs({ options: { fixtures: { type: 'string' }, themes: { type: 'string' }, output: { type: 'string' } } })
if (!options.fixtures || !options.themes) throw new Error('Pass --fixtures and --themes')

async function grayscale(data) {
  const { data: rgba, info } = await sharp(data).flatten({ background: '#fff' }).ensureAlpha()
    .toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })
  return rgbaToGray(rgba, info.width, info.height)
}
const iou = (a, b) => {
  if (!a || !b) return null
  const overlap = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0))
  const area = box => (box.x1 - box.x0) * (box.y1 - box.y0)
  return overlap / (area(a) + area(b) - overlap)
}

const scenes = []
const manifest = JSON.parse(await readFile(join(options.fixtures, 'testset-manifest.json'), 'utf8'))
for (const [name, { fen, orientation }] of Object.entries(manifest)) {
  scenes.push({ group: 'reference', name, fen, orientation, gray: await grayscale(await readFile(join(options.fixtures, name))) })
}
const golden = JSON.parse(await readFile(join(options.fixtures, 'example-meta.json'), 'utf8'))
const [gx0, gy0, gx1, gy1] = golden.corners
scenes.push({
  group: 'reference', name: 'example-gray.u8.bin', fen: golden.expectedFen, orientation: 'white',
  bounds: { x0: gx0, y0: gy0, x1: gx1, y1: gy1 },
  gray: { width: golden.width, height: golden.height, data: Float32Array.from(await readFile(join(options.fixtures, 'example-gray.u8.bin'))) },
})
for (const [group, count, heldOut] of [['familiar', 48, false], ['prior-hard', 24, true]]) {
  for (let i = 0; i < count; i++) {
    const { image, ...scene } = await makeScene(i, options.themes, heldOut)
    scenes.push({ ...scene, group, gray: await grayscale(image) })
  }
}
for (const theme of STRESS_THEMES) {
  const group = theme === 'lichess-chessboart' ? 'unseen' : 'style-regression'
  for (let i = 0; i < 24; i++) {
    const { image, ...scene } = await makeStressScene(theme, i, options.themes)
    scenes.push({ ...scene, group, gray: await grayscale(image) })
  }
}
const negatives = [{ group: 'no-board', name: 'reddit-chrome-no-board.png', gray: await grayscale(await readFile(join(options.fixtures, 'reddit-chrome-no-board.png'))) }]
for (let i = 0; i < 24; i++) {
  const { image, ...scene } = await makeNegativeScene(i)
  negatives.push({ ...scene, group: 'no-board', gray: await grayscale(image) })
}

const classifier = await createTileClassifier()
const groups = {}
const times = []
const entries = []
for (const scene of scenes) {
  const started = performance.now()
  const read = await readBoard(scene.gray, classifier)
  times.push(performance.now() - started)
  const oriented = read?.plausible ? orientPlacement(read.placement, { image: scene.gray, bounds: read.corners }) : null
  const exact = oriented?.placement === scene.fen && oriented.orientation === scene.orientation
  const outcome = !oriented ? 'missed' : read.reliable ? (exact ? 'exact' : 'wrong-accepted') : (exact ? 'exact-flagged' : 'wrong-flagged')
  const boardIou = iou(scene.bounds, read?.corners)
  const row = groups[scene.group] ??= { total: 0, exact: 0, missed: 0, wrongAccepted: 0, wrongFlagged: 0, exactFlagged: 0, lowIou: 0 }
  row.total++
  if (outcome === 'exact') row.exact++
  if (outcome === 'missed') row.missed++
  if (outcome === 'wrong-accepted') row.wrongAccepted++
  if (outcome === 'wrong-flagged') row.wrongFlagged++
  if (outcome === 'exact-flagged') row.exactFlagged++
  if (boardIou !== null && boardIou < 0.9) row.lowIou++
  entries.push({ group: scene.group, name: scene.name, outcome, boardIou: boardIou && Number(boardIou.toFixed(3)) })
}
const rejected = { total: 0, readAsBoard: 0, readAsReliableBoard: 0 }
for (const scene of negatives) {
  const read = await readBoard(scene.gray, classifier)
  rejected.total++
  if (read?.plausible) rejected.readAsBoard++
  if (read?.reliable) rejected.readAsReliableBoard++
}
times.sort((a, b) => a - b)
const total = Object.values(groups).reduce((sum, g) => ({ total: sum.total + g.total, exact: sum.exact + g.exact + g.exactFlagged }), { total: 0, exact: 0 })
const result = {
  note: 'Own board finder (packages/bettertile/detect.js) on the benchmark.mjs scene set. Accuracy only. Latency here is Node on this machine and is not comparable with the published Apple M3 numbers.',
  groups, all: total, negativeControls: rejected,
  scanMs: { p50: Math.round(times[Math.floor(times.length / 2)]), p95: Math.round(times[Math.ceil(times.length * 0.95) - 1]) },
  misses: entries.filter(e => e.outcome !== 'exact'),
}
console.log(JSON.stringify(result, null, 1))
if (options.output) await writeFile(options.output, JSON.stringify(result, null, 2) + '\n')
await classifier.dispose()
