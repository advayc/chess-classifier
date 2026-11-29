import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { extractTiles } from '../../packages/bettertile/board.js'
import { rgbaToGray } from '../../packages/bettertile/detect.js'

const [folder, ref = 'chess-tile-cnn-v0.2.0'] = process.argv.slice(2)
if (!folder) throw new Error('Pass the benchmark image directory')
const original = execFileSync('git', ['show', ref + ':packages/bettertile/board.js'], { encoding: 'utf8' })
const { extractTiles: before } = await import('data:text/javascript;base64,' + Buffer.from(original).toString('base64'))
const scenes = JSON.parse(await readFile(new URL('../../docs/vision/benchmark.json', import.meta.url))).entries
const names = new Set(await readdir(folder))
const cases = []
for (const scene of scenes) {
  const file = scene.name.endsWith('.png') ? scene.name : scene.name + '.png'
  const bounds = scene.models.chessTileCnn.bounds
  if (!bounds || !names.has(file)) continue
  const { data, info } = await sharp(join(folder, file)).flatten({ background: '#fff' }).ensureAlpha()
    .toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })
  cases.push([rgbaToGray(data, info.width, info.height), bounds])
}
assert.ok(cases.length, 'No matching crops found')
for (const args of cases) assert.deepEqual(extractTiles(...args), before(...args))

let checksum = 0
function time(fn, args, repeats) {
  const start = performance.now()
  for (let i = 0; i < repeats; i++) checksum += fn(...args)[i]
  return (performance.now() - start) / repeats
}
for (const args of cases) {
  time(before, args, 2)
  time(extractTiles, args, 2)
}
const pairs = cases.map((args, index) => {
  if (index % 2) {
    const after = time(extractTiles, args, 8)
    return [time(before, args, 8), after]
  }
  return [time(before, args, 8), time(extractTiles, args, 8)]
})
function percentile(samples, p) {
  return [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * p) - 1]
}
const summary = samples => ({ p50Ms: percentile(samples, .50), p95Ms: percentile(samples, .95) })
console.log(JSON.stringify({
  node: process.version, crops: cases.length, repeatsPerCrop: 8, identical: true,
  before: summary(pairs.map(pair => pair[0])), after: summary(pairs.map(pair => pair[1])),
  medianPairedSpeedup: percentile(pairs.map(([a, b]) => a / b), .50), checksum,
}, null, 2))
