import { fileURLToPath } from 'node:url'
import sharp, { type OverlayOptions } from 'sharp'

export async function photoBoard(placement: string, size: number) {
  const cell = size / 8
  const layers: OverlayOptions[] = []
  for (const [i, piece] of [...placement.replaceAll('/', '').replace(/\d/g, n => '.'.repeat(Number(n)))].entries()) {
    const left = i % 8 * cell, top = Math.floor(i / 8) * cell
    const background = (i % 8 + Math.floor(i / 8)) % 2 ? '#acbddd' : '#edf1f9'
    layers.push({ input: { create: { width: cell, height: cell, channels: 3, background } }, left, top })
    if (piece === '.') continue
    const code = (piece === piece.toUpperCase() ? 'w' : 'b') + piece.toLowerCase()
    const path = new URL('../../public/themes/pieces/classic/' + code + '.webp', import.meta.url)
    const input = await sharp(fileURLToPath(path)).resize(cell, cell).png().toBuffer()
    layers.push({ input, top, left })
  }
  return sharp({ create: { width: size, height: size, channels: 3, background: 'white' } })
    .composite(layers).removeAlpha()
}
