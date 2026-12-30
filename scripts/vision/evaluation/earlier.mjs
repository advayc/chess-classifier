// The 0.3 README names two seeds but does not specify the number of pages from each.
// Report the default seed and a balanced reconstruction of the named streams separately.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as ort from 'onnxruntime-web/wasm'
import { loadEngine } from './run.mjs'
import { prepare, sha256 } from './scenes.mjs'

const [snapshot, baseline, pieces] = process.argv.slice(2)
if (!pieces) throw new Error('Pass the 5946763 snapshot root, 0.3 package directory and Lichess artwork directory')
const source = join(snapshot, 'packages/bettertile/training/site-boards.mjs')
const renderer = sha256(await readFile(source))
assert.equal(renderer, '6f957daee7608fcff715f3398d8e7c566a2e07f56f537edf47f2d243d6f57ca0')
const { boardTextures, pieceThemes, placementOf, randomFromSeed, renderPage } = await import(pathToFileURL(source))
const themes = pieceThemes(pieces), textures = boardTextures()
assert.equal(themes.length, 70)
ort.env.wasm.numThreads = 1
const engines = { baseline: await loadEngine(baseline), candidate: await loadEngine() }
const plan = [[913, 400], [4242, 200], [777, 200]].flatMap(([stream, count]) =>
  Array.from({ length: count }, (_, index) => ({ stream, index, seed: stream * 100003 + index * 7919 })))
assert.equal(new Set(plan.map(r => r.seed)).size, plan.length)
const rows = []
try {
  for (const e of Object.values(engines)) e.session = await e.start()
  for (const { stream, index, seed } of plan) {
    const page = await renderPage(randomFromSeed(seed), { themes, textures })
    const { gray, row: prepared } = await prepare({ seed }, page, engines.baseline.rgbaToGray)
    const expected = placementOf(page.labels)
    const row = { stream, index, seed, theme: page.theme, sha256: prepared.sha256, expected }
    for (const [name, e] of Object.entries(engines)) {
      const result = await e.readRegion(gray, e.session)
      row[name] = { placement: result?.placement ?? null, reliable: Boolean(result?.reliable) }
    }
    rows.push(row)
    if (rows.length % 25 === 0) console.error(`${rows.length}/${plan.length} earlier pages`)
  }
} finally {
  await Promise.all(Object.values(engines).map(e => e.session?.dispose()))
}

function summarize(batch) {
  const report = { images: batch.length, distinctImages: new Set(batch.map(row => row.sha256)).size }
  for (const [name, e] of Object.entries(engines)) {
    const wrong = batch.filter(row => row[name].placement !== row.expected)
    report[name] = {
      model: e.metadata.sha256, exact: batch.length - wrong.length,
      missed: wrong.filter(row => !row[name].placement).length,
      wrongReliable: wrong.filter(row => row[name].reliable).length,
    }
  }
  return report
}
console.log(JSON.stringify({
  renderer,
  default: summarize(rows.filter(r => r.stream === 913)),
  balanced: summarize(rows.filter(r => r.stream !== 913)),
  rows,
}, null, 2))
