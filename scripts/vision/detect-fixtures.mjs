// Checks BetterTile's own board finder against labeled screenshots.
// Usage: node scripts/vision/detect-fixtures.mjs <fixture directory with testset-manifest.json>
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { createTileClassifier, orientPlacement, readBoard } from '../../packages/bettertile/node.js'

const dir = process.argv[2]
if (!dir) throw new Error('Pass the fixture directory')
const manifest = JSON.parse(await readFile(join(dir, 'testset-manifest.json'), 'utf8'))
const classifier = await createTileClassifier()

async function gray(file) {
  let image = sharp(file).flatten({ background: '#fff' }).toColourspace('srgb')
  const { width, height } = await image.metadata()
  const scale = Math.min(1, 1600 / Math.max(width, height))
  if (scale < 1) image = image.resize(Math.round(width * scale), Math.round(height * scale))
  const { data: rgb, info } = await image.raw().toBuffer({ resolveWithObject: true })
  const data = Float32Array.from({ length: info.width * info.height }, (_, i) =>
    0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2])
  return { data, width: info.width, height: info.height }
}

let exact = 0
const rows = []
for (const [name, { fen, orientation }] of Object.entries(manifest)) {
  const image = await gray(await readFile(join(dir, name)))
  const started = performance.now()
  const read = await readBoard(image, classifier)
  const ms = performance.now() - started
  const oriented = read && orientPlacement(read.placement)
  const ok = oriented?.placement === fen && oriented.orientation === orientation
  if (ok) exact++
  rows.push({ name, ok, ms: Math.round(ms), reliable: read?.reliable, got: oriented?.placement, orientation: oriented?.orientation, corners: read?.corners })
}
const golden = JSON.parse(await readFile(join(dir, 'example-meta.json'), 'utf8'))
const grayRead = await readBoard({
  width: golden.width, height: golden.height,
  data: Float32Array.from(await readFile(join(dir, 'example-gray.u8.bin'))),
}, classifier)
const grayOriented = grayRead && orientPlacement(grayRead.placement)
const grayOk = grayOriented?.placement === golden.expectedFen
if (grayOk) exact++
rows.push({ name: 'example-gray.u8.bin', ok: grayOk, reliable: grayRead?.reliable, corners: grayRead?.corners, got: grayOriented?.placement, orientation: grayOriented?.orientation, ms: 0 })
const negative = await gray(await readFile(join(dir, 'reddit-chrome-no-board.png')))
const none = await readBoard(negative, classifier)
console.table(rows.map(({ name, ok, ms, reliable, orientation }) => ({ name, ok, ms, reliable, orientation })))
for (const row of rows.filter(r => !r.ok)) console.log('MISS', row.name, row.got, row.orientation, JSON.stringify(row.corners))
console.log(`exact ${exact}/${rows.length}`)
console.log('no-board fixture:', none ? `plausible=${none.plausible} reliable=${none.reliable} (${none.placement})` : 'no candidate')
await classifier.dispose()
