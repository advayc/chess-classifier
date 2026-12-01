// End-to-end accuracy on site-style screenshots: page chrome, eval bar, coordinates, move dots, arrows.
// Each scene runs the same path as the app's vision worker (scale to 1600 px, find, read, orient).
// Usage: node scripts/vision/site-benchmark.mjs <lichess themes dir> [scenes] [--model file.onnx]
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { createTileClassifier, readRegion, rgbaToGray } from '../../packages/bettertile/node.js'
import { boardTextures, pieceThemes, placementOf, randomFromSeed, renderPage } from '../../packages/bettertile/training/site-boards.mjs'

const { values, positionals } = parseArgs({ allowPositionals: true, options: { model: { type: 'string' }, seed: { type: 'string' }, verbose: { type: 'boolean' } } })
const [lichessRoot, count = '150'] = positionals
if (!lichessRoot) throw new Error('Pass the Lichess themes directory')
const classifier = await createTileClassifier(values.model ? await readFile(values.model) : undefined)
const textures = boardTextures()
const seenThemes = pieceThemes(lichessRoot)
// Busy boards carry most of a live game's clutter at once: dots, rings, arrows, badges, a cursor.
const groups = {
  seen: { themes: seenThemes, scenes: Number(count) },
  busy: { themes: seenThemes, scenes: Math.ceil(Number(count) / 2), busy: true },
  'held-out pieces': { themes: pieceThemes(lichessRoot, { heldOut: true }), scenes: Math.ceil(Number(count) / 3) },
}
const seed = Number(values.seed ?? 913)

async function gray(buffer) {
  let image = sharp(buffer).flatten({ background: '#fff' }).toColourspace('srgb')
  const { width, height } = await image.metadata()
  const scale = Math.min(1, 1600 / Math.max(width, height))
  if (scale < 1) image = image.resize(Math.round(width * scale), Math.round(height * scale))
  const { data, info } = await image.ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { ...rgbaToGray(data, info.width, info.height), scale }
}

let failures = 0
for (const [group, { themes, scenes, busy }] of Object.entries(groups)) {
  let exact = 0, flagged = 0, silentWrong = 0, missing = 0
  for (let i = 0; i < scenes; i++) {
    const salt = { seen: 0, 'held-out pieces': 1, busy: 2 }[group]
    const page = await renderPage(randomFromSeed(seed * 100003 + i * 7919 + salt), { themes, textures, ...(busy ? { busy } : {}) })
    const image = await gray(page.image)
    const scan = await readRegion(image, classifier)
    const want = placementOf(page.labels)
    const ok = scan?.placement === want
    if (ok) exact++
    else if (!scan) missing++
    else if (scan.reliable) silentWrong++
    else flagged++
    if (!ok && values.verbose) {
      const got = scan && Object.values(scan.corners).map(v => Math.round(v / image.scale))
      console.log(`  ${group} #${i} ${page.theme} side=${page.side}${page.jpeg ? ' jpeg' : ''} want ${Object.values(page.bounds)} got ${got}`)
      console.log(`    want ${want}\n    got  ${scan?.placement}`)
    }
  }
  if (group !== 'held-out pieces') failures += scenes - exact
  console.log(`${group}: exact ${exact}/${scenes}, wrong but flagged ${flagged}, wrong and marked reliable ${silentWrong}, no board ${missing}`)
}
await classifier.dispose()
process.exitCode = failures ? 1 : 0
