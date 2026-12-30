import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

export async function diagram({ placement, size, light, dark }: {
  placement: string; size: number; light: string; dark: string
}, inset: number) {
  const cell = size / 8
  const tiles = placement.replaceAll('/', '').replace(/[1-8]/g, digit => '.'.repeat(Number(digit)))
  const background = Array.from(tiles, (_, index) => {
    const row = Math.floor(index / 8)
    const col = index % 8
    const fill = (row + col) % 2 ? dark : light
    return `<rect x="${col * cell}" y="${row * cell}" width="${cell}" height="${cell}" fill="${fill}"/>`
  }).join('')
  const board = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${background}</svg>`)

  const pieces = await Promise.all(Array.from(tiles, async (piece, index) => {
    if (piece === '.') return null
    const side = piece === piece.toUpperCase() ? 'w' : 'b'
    const asset = new URL(`../../public/themes/pieces/classic/${side}${piece.toLowerCase()}.webp`, import.meta.url)
    const input = await sharp(fileURLToPath(asset)).resize(cell - 2 * inset, cell - 2 * inset).toBuffer()
    return { input, left: index % 8 * cell + inset, top: Math.floor(index / 8) * cell + inset }
  }))
  return sharp(board).composite(pieces.filter(piece => piece !== null))
}
