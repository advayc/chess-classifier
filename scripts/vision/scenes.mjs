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
    orientation: black ? 'black' : 'white',
    bounds: { x0: x, y0: y, x1: x + edge, y1: y + edge },
  }
}
