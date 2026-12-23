// Run from the repository root or from a downloaded Hugging Face snapshot.
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { createTileClassifier, orientPlacement, readPhoto, readRegion, rgbaToGray } from '@advayc/bettertile'

const [mode, file] = process.argv.slice(2)
if (!['photo', 'screenshot'].includes(mode) || !file) {
  console.error('Usage: node examples/read.mjs <photo|screenshot> <image>')
  process.exit(1)
}

const { data, info } = await sharp(file).rotate()
  .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
  .toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true })
const image = rgbaToGray(data, info.width, info.height)
const photo = mode === 'photo'
const weights = photo ? await readFile(new URL(import.meta.resolve('@advayc/bettertile/photo-model'))) : undefined
const classifier = await createTileClassifier(weights)

try {
  const read = photo ? await readPhoto(image, classifier) : await readRegion(image, classifier)
  if (!read) {
    console.error('No board found. Try a clearer image with all four corners visible.')
    process.exitCode = 1
  } else if (read.unknown?.length || read.clipped) {
    console.error('Incomplete grid. Align the corners and review missing squares before using the position.')
    process.exitCode = 1
  } else {
    const placement = photo ? read.orientedPlacement
      : orientPlacement(read.placement, { image, bounds: read.corners }).placement
    console.log(placement)
    console.error('Check the pieces and orientation. This is only the piece-placement field of FEN.')
  }
} finally {
  await classifier.dispose()
}
