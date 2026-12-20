import { copyFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import measurements from '../../docs/vision/v4/measurements.json' with { type: 'json' }
import { smoothTiles, TILE_SIZE } from '../../packages/bettertile/board.js'
import { rgbaToGray } from '../../packages/bettertile/detect.js'

const root = new URL('../../', import.meta.url)
const runtime = new URL('public/runtime/', root)

const screenshot = new URL('docs/vision/v4/example.jpg', root)
await copyFile(screenshot, new URL('bettertile-example.jpg', runtime))
await copyFile(new URL('docs/vision/films/comparison.mp4', root), new URL('bettertile-comparison.mp4', runtime))

// Use the same RGB samples as the report. One vertical strip lets the inspector
// switch squares without fetching another image or loading the model.
const { data, info } = await sharp(fileURLToPath(screenshot)).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
const board = rgbaToGray(data, info.width, info.height)
// BetterTile numbers squares from a1. The inspector starts at the top left, a8.
const order = Array.from({ length: 64 }, (_, i) => i ^ 56)
const tiles = smoothTiles(board, measurements.example.rgbShadow.corners, order, true)
const pixels = Uint8Array.from(tiles, channel => Math.round(255 * channel))
await sharp(pixels, { raw: { width: TILE_SIZE, height: TILE_SIZE * 64, channels: 3 } })
  .png().toFile(fileURLToPath(new URL('bettertile-samples.png', runtime)))
