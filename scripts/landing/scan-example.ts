import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { diagram } from './diagram'
import example from '../../src/components/landing/scan-example.json' with { type: 'json' }
import { smoothTiles, TILE_SIZE } from '../../packages/bettertile/board.js'
import { rgbaToGray } from '../../packages/bettertile/detect.js'

export async function prepareScanExample(runtime: URL) {
  const { size } = example
  const board = await diagram(example, size / 80)
  const screenshot = await board.jpeg({ quality: 92 }).toBuffer()
  await writeFile(new URL('bettertile-example.jpg', runtime), screenshot)

  // The inspector reads a8 first, while the tile sampler starts at a1.
  const order = Array.from({ length: 64 }, (_, index) => index ^ 56)
  const rgba = await sharp(screenshot).ensureAlpha().raw().toBuffer()
  const samples = smoothTiles(rgbaToGray(rgba, size, size), { x0: 0, y0: 0, x1: size, y1: size }, order, true)
  const pixels = Uint8Array.from(samples, channel => Math.round(255 * channel))
  await sharp(pixels, { raw: { width: TILE_SIZE, height: TILE_SIZE * 64, channels: 3 } })
    .png().toFile(fileURLToPath(new URL('bettertile-samples.png', runtime)))
}
