import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import example from '../../src/components/landing/scan-example.json' with { type: 'json' }
import { smoothTiles, TILE_SIZE } from '../../packages/bettertile/board.js'
import { rgbaToGray } from '../../packages/bettertile/detect.js'

export async function prepareScanExample(runtime: URL) {
  const { size, placement, light, dark } = example
  const cell = size / 8
  const tiles = placement.replaceAll('/', '').replace(/[1-8]/g, digit => '.'.repeat(Number(digit)))
  const background = Array.from(tiles, (_, index) => {
    const row = Math.floor(index / 8)
    const col = index % 8
    const fill = (row + col) % 2 ? dark : light
    return `<rect x="${col * cell}" y="${row * cell}" width="${cell}" height="${cell}" fill="${fill}"/>`
  }).join('')
  const board = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${background}</svg>`)

  const inset = cell / 10
  const pieces = await Promise.all(Array.from(tiles, async (piece, index) => {
    if (piece === '.') return null
    const side = piece === piece.toUpperCase() ? 'w' : 'b'
    const asset = new URL(`../../public/themes/pieces/classic/${side}${piece.toLowerCase()}.webp`, import.meta.url)
    const input = await sharp(fileURLToPath(asset)).resize(cell - 2 * inset, cell - 2 * inset).toBuffer()
    return { input, left: index % 8 * cell + inset, top: Math.floor(index / 8) * cell + inset }
  }))
  const screenshot = await sharp(board).composite(pieces.filter(piece => piece !== null)).jpeg({ quality: 92 }).toBuffer()
  await sharp(screenshot).toFile(fileURLToPath(new URL('bettertile-example.jpg', runtime)))

  // The inspector reads a8 first, while the tile sampler starts at a1.
  const order = Array.from(tiles, (_, index) => index ^ 56)
  const rgba = await sharp(screenshot).ensureAlpha().raw().toBuffer()
  const samples = smoothTiles(rgbaToGray(rgba, size, size), { x0: 0, y0: 0, x1: size, y1: size }, order, true)
  const pixels = Uint8Array.from(samples, channel => Math.round(255 * channel))
  await sharp(pixels, { raw: { width: TILE_SIZE, height: TILE_SIZE * 64, channels: 3 } })
    .png().toFile(fileURLToPath(new URL('bettertile-samples.png', runtime)))
}
