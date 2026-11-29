import { Chess } from 'chess.js'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const SIDE = 448
const STEP = SIDE / 8
const THEMES = ['classic', 'wood', 'ocean', 'lichess-cburnett', 'lichess-horsey']
const HELD_OUT = ['lichess-monarchy', 'lichess-minimal-warmth']
const PALETTES = [
  ['#f0d9b5', '#b58863'], ['#f0f3e8', '#719452'], ['#f5f4fa', '#8a9bbb'],
  ['#efd4da', '#ad7484'], ['#ecdacb', '#654d4c'], ['#d8def2', '#677ea1'],
]

function randomFromSeed(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

function position(index, random) {
  const game = new Chess()
  for (let ply = 0; ply < 4 + index % 37; ply++) {
    const moves = game.moves()
    if (!moves.length) break
    game.move(moves[Math.floor(random() * moves.length)])
  }
  return game
}

function boardBackground(colors, mark) {
  const squares = Array.from({ length: 64 }, (_, i) => {
    const x = i % 8
    const y = Math.floor(i / 8)
    const fill = i === mark || i === mark + 8 ? '#c7cb65' : colors[(x + y) % 2]
    return `<rect x="${x * STEP}" y="${y * STEP}" width="${STEP}" height="${STEP}" fill="${fill}"/>`
  })
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SIDE}" height="${SIDE}">${squares.join('')}</svg>`)
}

const sprites = new Map()
function sprite(theme, code, themesRoot) {
  const source = theme.startsWith('lichess-')
    ? join(themesRoot, theme, code + '.png')
    : fileURLToPath(new URL(`../../public/themes/pieces/${theme}/${code}.webp`, import.meta.url))
  if (!sprites.has(source)) sprites.set(source, sharp(source).resize(STEP, STEP).png().toBuffer())
  return sprites.get(source)
}

export async function makeScene(index, themesRoot, heldOut = false) {
  const random = randomFromSeed(503181 + index * 541 + Number(heldOut) * 7331)
  const game = position(index, random)
  const black = index % 2 === 1
  const themeList = heldOut ? HELD_OUT : THEMES
  const theme = themeList[(index + Math.floor(index / themeList.length)) % themeList.length]
  const squares = game.board().flat()
  if (black) squares.reverse()

  const layers = await Promise.all(squares.flatMap((piece, i) => {
    if (piece === null) return []
    return [sprite(theme, piece.color + piece.type, themesRoot).then(input => ({
      input, left: i % 8 * STEP, top: Math.floor(i / 8) * STEP,
    }))]
  }))
  // Encode the composited board, then apply a screenshot-like transform to the whole raster.
  const background = boardBackground(PALETTES[index % PALETTES.length], index % 3 === 0 ? index % 48 : -16)
  const board = await sharp(background).composite(layers).png().toBuffer()
  const edge = [264, 336, 400, 448][index % 4]
  const quality = [56, 68, 82, 93][index % 4]
  const boardImage = await sharp(board).resize(edge).modulate({ brightness: index % 5 === 0 ? 0.61 : 1 })
    .jpeg({ quality }).toBuffer()
  const x = 23 + index % 50
  const y = 18 + index % 27
  const image = await sharp({
    create: { width: edge + x + 87, height: edge + y + 37, channels: 3, background: '#242826' },
  }).composite([{ input: boardImage, left: x, top: y }]).png().toBuffer()

  return {
    name: `${theme}-${index}`,
    image,
    fen: game.fen().split(' ')[0],
    theme,
    orientation: black ? 'black' : 'white',
    bounds: { x0: x, y0: y, x1: x + edge, y1: y + edge },
  }
}

// Each of these themes contributes four boards per treatment, two from each side.
export const STRESS_THEMES = ['lichess-chessboart', 'lichess-kiwen-suwi', 'lichess-xkcd']
const TREATMENTS = [
  { id: 'standard', edge: 416, quality: 92, brightness: 1 },
  { id: 'small-jpeg', edge: 216, quality: 42, brightness: 1 },
  { id: 'dim', edge: 352, quality: 72, brightness: 0.59 },
  { id: 'wide-screenshot', edge: 496, quality: 88, brightness: 1 },
  { id: 'highlighted', edge: 368, quality: 79, brightness: 1 },
  { id: 'endgame', edge: 392, quality: 91, brightness: 1 },
]

const ENDGAMES = [
  '8/5pk1/6p1/4K3/4P3/7P/8/8 w - - 0 1',
  '8/2k5/3p4/2pP4/P5R1/2K5/8/8 w - - 0 1',
  '6k1/5pp1/7p/8/1P6/4Q1P1/5P1P/6K1 w - - 0 1',
  '8/2p3k1/3p1pp1/1P1P4/4P3/6K1/7P/8 w - - 0 1',
]

export async function makeStressScene(theme, index, themesRoot) {
  const random = randomFromSeed(290361243 + STRESS_THEMES.indexOf(theme) * 3701 + index * 419)
  const treatment = TREATMENTS[index % TREATMENTS.length]
  const repeat = Math.floor(index / TREATMENTS.length)
  const game = treatment.id === 'endgame'
    ? new Chess(ENDGAMES[repeat])
    : position(index + repeat * 19, random)
  const black = repeat % 2 === 1
  const squares = game.board().flat()
  if (black) squares.reverse()
  const layers = await Promise.all(squares.flatMap((piece, i) => piece ? [
    sprite(theme, piece.color + piece.type, themesRoot).then(input => ({
      input, left: i % 8 * STEP, top: Math.floor(i / 8) * STEP,
    })),
  ] : []))
  const colors = PALETTES[(index + repeat) % PALETTES.length]
  const background = boardBackground(colors, treatment.id === 'highlighted' ? 18 + repeat * 3 : -16)
  const board = await sharp(background).composite(layers).png().toBuffer()
  const { edge, quality, brightness } = treatment
  const boardImage = await sharp(board).resize(edge).modulate({ brightness }).jpeg({ quality }).toBuffer()
  const x = 32 + Math.floor(random() * 40)
  const y = 42 + Math.floor(random() * 39)
  const sidebar = treatment.id === 'wide-screenshot' ? 440 : 48
  const image = await sharp({
    create: { width: edge + x + sidebar, height: edge + y + 38, channels: 3, background: '#232722' },
  }).composite([{ input: boardImage, left: x, top: y }]).png().toBuffer()
  return {
    name: `${theme}-${treatment.id}-${repeat + 1}.png`,
    image,
    fen: game.fen().split(' ')[0],
    theme, treatment: treatment.id,
    orientation: black ? 'black' : 'white',
    bounds: { x0: x, y0: y, x1: x + edge, y1: y + edge },
  }
}

export async function makeNegativeScene(index) {
  const random = randomFromSeed(8031 + index * 57)
  const grid = index % 3
  const cols = [8, 6, 3][grid]
  const rows = [8, 7, 4][grid]
  const gap = [0, 4, 12][grid]
  const size = [40, 39, 58][grid]
  const dark = PALETTES[index % PALETTES.length][1]
  const light = PALETTES[index % PALETTES.length][0]
  const cells = Array.from({ length: cols * rows }, (_, i) => {
    const x = 32 + i % cols * (size + gap)
    const y = 32 + Math.floor(i / cols) * (size + gap)
    const fill = (i % cols + Math.floor(i / cols)) % 2 ? dark : light
    const rect = `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${grid ? 3 : 0}" fill="${fill}"/>`
    return grid && random() > 0.4
      ? rect + `<rect x="${x + 6}" y="${y + 12}" width="${Math.floor(size * (0.28 + 0.46 * random()))}" height="3" fill="#585752"/>`
      : rect
  }).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="440" height="397"><rect width="440" height="397" fill="#232722"/>${cells}</svg>`
  return { name: `negative-${index + 1}.png`, image: await sharp(Buffer.from(svg)).png().toBuffer() }
}
