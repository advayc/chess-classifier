import sharp from 'sharp'
import { createTileClassifier, orientPlacement, readRegion } from '/Users/AdvayChandorkar/.t3/projects/chess/packages/bettertile/node.js'
const classifier = await createTileClassifier()
async function gray(file, crop) {
  let image = sharp(file).flatten({ background: '#fff' }).toColourspace('srgb')
  if (crop) image = sharp(await image.extract(crop).png().toBuffer())
  const { width, height } = await image.metadata()
  const scale = Math.min(1, 1600 / Math.max(width, height))
  if (scale < 1) image = image.resize(Math.round(width * scale), Math.round(height * scale))
  const { data: rgb, info } = await image.raw().toBuffer({ resolveWithObject: true })
  const c = info.channels
  const data = Float32Array.from({ length: info.width * info.height }, (_, i) =>
    0.299 * rgb[i * c] + 0.587 * rgb[i * c + 1] + 0.114 * rgb[i * c + 2])
  return { data, width: info.width, height: info.height }
}
for (const arg of process.argv.slice(2)) {
  const [file, cropStr] = arg.split('@')
  const crop = cropStr && Object.fromEntries(cropStr.split(',').map((v, i) => [['left','top','width','height'][i], +v]))
  const t = performance.now()
  const r = await readRegion(await gray(file, crop), classifier, { cropped: !!crop })
  console.log(file.split('/').pop(), cropStr ?? '', Math.round(performance.now() - t) + 'ms', r ? orientPlacement(r.placement).placement : null, r && JSON.stringify(r.corners), r?.reliable, r && r.minConfidence.toFixed(2))
}
await classifier.dispose()
