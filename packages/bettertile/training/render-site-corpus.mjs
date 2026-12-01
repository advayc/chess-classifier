// Writes CNN training tiles cut from site-style boards (see site-boards.mjs) for train.py --corpus.
// Usage: node packages/bettertile/training/render-site-corpus.mjs <out dir> <lichess themes dir> [boards]
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { extractTiles, LABELS } from '../board.js'
import { rgbaToGray } from '../detect.js'
import { boardTextures, pieceThemes, randomFromSeed, renderBoard } from './site-boards.mjs'

const [destination, lichessRoot, count = '6000'] = process.argv.slice(2)
if (!destination || !lichessRoot) throw new Error('Usage: render-site-corpus.mjs <out dir> <lichess themes dir> [boards]')
const themes = pieceThemes(lichessRoot)
const textures = boardTextures()

async function sample(index) {
  const random = randomFromSeed(77031 + index * 6007)
  const side = Math.round(180 + random() * 760)
  const board = await renderBoard(random, { themes, textures, side })
  const pad = Math.round(side * 0.1) + 4
  const shade = Math.floor(random() * 255)
  let page = sharp({ create: { width: side + 2 * pad, height: side + 2 * pad, channels: 3, background: { r: shade, g: shade, b: shade } } })
    .composite([{ input: board.image, left: pad, top: pad }])
  let buffer = random() < 0.35
    ? await page.jpeg({ quality: 45 + Math.floor(random() * 50) }).toBuffer()
    : await page.png().toBuffer()
  if (random() < 0.15) buffer = await sharp(buffer).modulate({ brightness: 0.6 + random() * 0.5 }).png().toBuffer()
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const gray = rgbaToGray(data, info.width, info.height)
  // The board finder lands within a few pixels; train on that error, mostly small.
  const square = side / 8
  const err = random() < 0.4 ? 0.01 : 0.07
  const jitter = () => (random() - 0.5) * 2 * square * err
  const tiles = extractTiles(gray, { x0: pad + jitter(), y0: pad + jitter(), x1: pad + side + jitter(), y1: pad + side + jitter() })
  const pixels = Buffer.alloc(tiles.length)
  for (let i = 0; i < tiles.length; i++) pixels[i] = Math.max(0, Math.min(255, Math.round(tiles[i] * 255)))
  // extractTiles writes tile t from screen row 7 - floor(t / 8).
  const labels = Buffer.alloc(64)
  for (let t = 0; t < 64; t++) labels[t] = LABELS.indexOf(board.labels[(7 - Math.floor(t / 8)) * 8 + t % 8])
  return { pixels, labels }
}

const total = Number(count)
const pixels = Buffer.alloc(total * 64 * 1024)
const labels = Buffer.alloc(total * 64)
let next = 0
await Promise.all(Array.from({ length: 8 }, async () => {
  for (let index = next++; index < total; index = next++) {
    const board = await sample(index)
    board.pixels.copy(pixels, index * 64 * 1024)
    board.labels.copy(labels, index * 64)
    if ((index + 1) % 500 === 0) console.error(`${index + 1}/${total}`)
  }
}))
await mkdir(destination, { recursive: true })
await writeFile(join(destination, 'site-tiles.u8'), pixels)
await writeFile(join(destination, 'site-labels.u8'), labels)
console.error(`Wrote ${total} boards to ${destination}`)
