// Checks the crop fallback and the refusal and uncertainty paths of readRegion on labeled screenshots.
// Usage: node scripts/vision/crop-fallback.mjs <fixture directory with testset-manifest.json>
// Needs the `sharp` dev dependency. Exits non-zero when a check fails.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { createTileClassifier, orientPlacement, readBoard, readRegion, UNCERTAIN_BELOW } from '../../packages/bettertile/node.js'

const dir = process.argv[2]
if (!dir) throw new Error('Pass the fixture directory')
const manifest = JSON.parse(await readFile(join(dir, 'testset-manifest.json'), 'utf8'))
const classifier = await createTileClassifier()
const failures = []
const check = (ok, message) => { if (!ok) failures.push(message) }

async function gray(input) {
  const { data, info } = await sharp(input).flatten({ background: '#fff' }).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })
  return {
    data: Float32Array.from({ length: info.width * info.height }, (_, i) =>
      0.299 * data[i * 3] + 0.587 * data[i * 3 + 1] + 0.114 * data[i * 3 + 2]),
    width: info.width, height: info.height,
  }
}

let viaCropCorrect = 0
let tightCrops = 0
let tightCorrect = 0
let forcedCorrect = 0
let confidentWrong = 0
for (const [name, { fen }] of Object.entries(manifest)) {
  const file = await readFile(join(dir, name))
  const full = await gray(file)
  const found = await readBoard(full, classifier)
  if (!found) continue
  const { x0, y0, x1, y1 } = found.corners
  for (const [label, inset] of [['tight', 0], ['cuts squares', 0.06 * (x1 - x0)]]) {
    const left = Math.round(x0 + inset), top = Math.round(y0 + inset)
    const width = Math.round(x1 - inset) - left, height = Math.round(y1 - inset) - top
    const crop = await gray(await sharp(file).flatten({ background: '#fff' }).extract({ left, top, width, height }).toBuffer())
    const read = await readRegion(crop, classifier, { cropped: true })
    check(read, `${name} (${label}): cropped read returned nothing`)
    if (!read) continue
    const correct = result => result &&
      orientPlacement(result.placement, { image: crop, bounds: result.corners }).placement === fen
    const ok = correct(read)
    if (label === 'tight') {
      tightCrops++
      if (ok) tightCorrect++
      if (read.viaCrop && ok) viaCropCorrect++
      // Even if the grid finder locates every tight crop, exercise the
      // fallback on the same pixels with the grid search disabled.
      const forced = await readRegion(crop, classifier, { cropped: true, limit: 0 })
      check(forced?.viaCrop, `${name}: forced whole-crop fallback failed`)
      if (correct(forced)) forcedCorrect++
      else if (forced?.reliable) failures.push(`${name}: wrong and reliable on forced fallback`)
    }
    if (read.clipped) {
      check(!read.reliable, `${name}: incomplete crop was trusted`)
      check(read.confidences.every((score, tile) => score < UNCERTAIN_BELOW ||
        (tile >= 8 && tile < 56 && tile % 8 !== 0 && tile % 8 !== 7)), `${name}: unflagged edge`)
    }
    // A wrong read must carry at least one flagged square.
    if (!ok && read.reliable) { confidentWrong++; failures.push(`${name} (${label}): wrong and reliable`) }
  }
}
check(tightCorrect >= 1, 'no tight crop produced a correct result')
check(forcedCorrect >= 1, 'no correct result from the whole-crop fallback')

// Refusal: with no board and no crop, there is no result. With a crop, the read is never reliable.
const size = 300
const noise = { data: Float32Array.from({ length: size * size }, (_, i) => (i * 2654435761 % 4294967296) / 4294967296 * 255), width: size, height: size }
const blank = { data: new Float32Array(size * size).fill(200), width: size, height: size }
for (const [label, image] of [['noise', noise], ['blank', blank]]) {
  check((await readRegion(image, classifier, { cropped: false })) === null, `${label}: expected no board without a crop`)
  const read = await readRegion(image, classifier, { cropped: true })
  check(!read || (!read.reliable && !read.plausible), `${label}: cropped read must be unreliable and implausible`)
}

await classifier.dispose()
console.log({ tightCrops, tightCorrect, viaCropCorrect, forcedCorrect, confidentWrong })
if (failures.length) { console.error(failures.join('\n')); process.exit(1) }
console.log('crop fallback and refusal checks passed')
