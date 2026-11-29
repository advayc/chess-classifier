import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Chess } from 'chess.js'
import sharp from 'sharp'
import { extractTiles, LABELS } from '../index.js'

// Keep these luma weights aligned with the screenshot worker.
function rgbaToGray(rgba, width, height) {
  const data = new Float32Array(width * height)
  for (let i = 0; i < data.length; i++) {
    const offset = i * 4
    data[i] = 0.299 * rgba[offset] + 0.587 * rgba[offset + 1] + 0.114 * rgba[offset + 2]
  }
  return { data, width, height }
}

const destination = process.argv[2]
if (!destination) throw new Error('Usage: node packages/chess-tile-cnn/training/render-corpus.mjs <corpus dir> [themes dir]')
const themesRoot = process.argv[3] ?? '/tmp/chess-cnn-themes'
const heldOut = new Set(['lichess-disguised', 'lichess-monarchy', 'lichess-minimal-warmth'])
const piecesRoot = new URL('../../../public/themes/pieces/', import.meta.url)
const boardsRoot = new URL('../../../public/themes/boards/', import.meta.url)
const SIDE = 512
const STEP = SIDE / 8
const TRAIN_BOARDS = Number(process.env.TRAIN_BOARDS ?? 4096)
const VAL_BOARDS = Number(process.env.VAL_BOARDS ?? 320)

function randomFromSeed(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

async function pieceFiles(folder, name) {
  if (heldOut.has(name) || name.startsWith('3d_')) return null
  const entries = await readdir(folder).catch(() => [])
  const files = {}
  for (const symbol of LABELS.slice(1)) {
    const code = (symbol === symbol.toUpperCase() ? 'w' : 'b') + symbol.toLowerCase()
    const file = entries.find(entry => entry.startsWith(code + '.'))
    if (!file) return null
    files[symbol] = join(folder, file)
  }
  return files
}

const themes = []
for (const folder of [piecesRoot, themesRoot]) {
  const root = folder instanceof URL ? new URL(folder) : null
  const directory = root ? decodeURIComponent(root.pathname) : folder
  for (const name of (await readdir(directory).catch(() => [])).sort()) {
    const files = await pieceFiles(join(directory, name), name)
    if (files) themes.push({ name, files })
  }
}
if (themes.length < 8) throw new Error(`Only found ${themes.length} complete piece themes`)

const textures = []
for (const name of await readdir(decodeURIComponent(boardsRoot.pathname))) {
  if (!name.endsWith('.webp') || name.endsWith('-thumb.webp')) continue
  textures.push(sharp(decodeURIComponent(new URL(name, boardsRoot).pathname)).resize(SIDE, SIDE).removeAlpha().png().toBuffer())
}
const textureBuffers = await Promise.all(textures)

const spriteCache = new Map()
async function sprite(path, size) {
  const key = `${path}@${size}`
  if (!spriteCache.has(key)) {
    spriteCache.set(key, sharp(path).resize(size, size, { fit: 'contain', background: '#0000' }).png().toBuffer())
  }
  return spriteCache.get(key)
}
const sizes = [58, 64, 72]
await Promise.all(themes.flatMap(theme => Object.values(theme.files).flatMap(path => sizes.map(size => sprite(path, size)))))
console.error(`Themes ${themes.length}, textures ${textureBuffers.length}`)

function boardLabels(index, random) {
  const labels = new Uint8Array(64)
  if (random() < 0.42) {
    for (let tile = 0; tile < 64; tile++) {
      labels[tile] = random() < 0.38 ? 0 : 1 + Math.floor(random() * (LABELS.length - 1))
    }
    return labels
  }
  const game = new Chess()
  const plies = Math.floor(random() * (6 + index % 48))
  for (let ply = 0; ply < plies; ply++) {
    const moves = game.moves()
    if (!moves.length) break
    game.move(moves[Math.floor(random() * moves.length)])
  }
  const squares = game.board()
  if (random() < 0.5) squares.reverse()
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const piece = squares[row][col]
      const symbol = piece ? (piece.color === 'w' ? piece.type.toUpperCase() : piece.type) : '1'
      labels[(7 - row) * 8 + col] = LABELS.indexOf(symbol)
    }
  }
  return labels
}

function svgBoard(random) {
  const light = `hsl(${Math.floor(random() * 360)} ${20 + random() * 45}% ${72 + random() * 22}%)`
  const dark = `hsl(${Math.floor(random() * 360)} ${12 + random() * 40}% ${24 + random() * 28}%)`
  const hatch = random() < 0.22
  const highlight = random() < 0.28 ? Math.floor(random() * 64) : -1
  const squares = []
  for (let i = 0; i < 64; i++) {
    const fill = i === highlight ? '#d6d56a' : (i + Math.floor(i / 8)) % 2 ? dark : light
    squares.push(`<rect x="${(i % 8) * STEP}" y="${Math.floor(i / 8) * STEP}" width="${STEP}" height="${STEP}" fill="${fill}"/>`)
  }
  const lines = hatch
    ? `<g stroke="#222" stroke-width="2" opacity="0.8">${Array.from({ length: 16 }, (_, i) => `<path d="M${i * 40 - 80} 0 L${i * 40 + 80} ${SIDE}"/>`).join('')}</g>`
    : ''
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SIDE}" height="${SIDE}">${squares.join('')}${lines}</svg>`)
}

async function renderBoard(index, random) {
  const labels = boardLabels(index, random)
  const theme = themes[Math.floor(random() * themes.length)]
  const textured = random() < 0.30
  const background = textured ? textureBuffers[Math.floor(random() * textureBuffers.length)] : svgBoard(random)
  const layers = []
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const label = labels[(7 - row) * 8 + col]
      if (!label) continue
      const size = sizes[Math.floor(random() * sizes.length)]
      const input = await sprite(theme.files[LABELS[label]], size)
      const dx = Math.round((random() - 0.5) * 10)
      const dy = Math.round((random() - 0.5) * 10)
      layers.push({
        input,
        left: Math.max(0, Math.min(SIDE - size, col * STEP + Math.round((STEP - size) / 2) + dx)),
        top: Math.max(0, Math.min(SIDE - size, row * STEP + Math.round((STEP - size) / 2) + dy)),
      })
    }
  }
  let board = sharp(await background).composite(layers)
  if (random() < 0.12) board = board.blur(0.35 + random() * 0.7)
  const edge = 220 + Math.floor(random() * 340)
  const encoded = await board.resize(edge, edge).jpeg({ quality: 36 + Math.floor(random() * 58) }).toBuffer()
  const x = 18 + Math.floor(random() * 70)
  const y = 16 + Math.floor(random() * 54)
  const width = edge + x + 28 + Math.floor(random() * 80)
  const height = edge + y + 24 + Math.floor(random() * 60)
  const canvas = sharp({
    create: { width, height, channels: 3, background: `hsl(${Math.floor(random() * 360)} 8% ${8 + random() * 80}%)` },
  }).composite([{ input: encoded, left: x, top: y }])
  const dimmed = random() < 0.18 ? canvas.modulate({ brightness: 0.52 + random() * 0.2 }) : canvas
  const { data, info } = await dimmed.ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const square = edge / 8
  const jitter = () => (random() - 0.5) * square * 0.16
  const gray = rgbaToGray(data, info.width, info.height)
  const tiles = extractTiles(gray, {
    x0: x + jitter(), y0: y + jitter(), x1: x + edge + jitter(), y1: y + edge + jitter(),
  })
  const pixels = Buffer.alloc(tiles.length)
  for (let i = 0; i < tiles.length; i++) pixels[i] = Math.max(0, Math.min(255, Math.round(tiles[i] * 255)))
  return { labels, pixels }
}

async function writeSplit(name, count, seed) {
  const pixels = Buffer.alloc(count * 64 * 1024)
  const labels = Buffer.alloc(count * 64)
  let next = 0
  async function worker() {
    for (let index = next++; index < count; index = next++) {
      const board = await renderBoard(index, randomFromSeed(seed + index * 997))
      board.pixels.copy(pixels, index * 64 * 1024)
      labels.set(board.labels, index * 64)
      if ((index + 1) % 256 === 0) console.error(`${name} ${index + 1}/${count}`)
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  await writeFile(join(destination, `${name}-tiles.u8`), pixels)
  await writeFile(join(destination, `${name}-labels.u8`), labels)
}

await mkdir(destination, { recursive: true })
await writeSplit('train', TRAIN_BOARDS, 2147)
await writeSplit('val', VAL_BOARDS, 90210)
console.error(`Wrote ${TRAIN_BOARDS + VAL_BOARDS} boards to ${destination}`)
