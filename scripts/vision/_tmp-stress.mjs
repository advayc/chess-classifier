// Temporary stress harness: realistic app/site screenshots with page chrome around the board.
import { Chess } from 'chess.js'
import { readdirSync } from 'node:fs'
import sharp from 'sharp'
import { createTileClassifier, readRegion, findBoards, decodeBoard, extractTiles } from '../../packages/bettertile/node.js'

const N = Number(process.argv[2] ?? 60)
const SEED = Number(process.argv[3] ?? 1)
const root = new URL('../../public/themes/', import.meta.url).pathname
const boards = readdirSync(root + 'boards').filter(f => !f.includes('thumb'))
const pieces = readdirSync(root + 'pieces').filter(p => !p.startsWith('3d_'))
let seed = SEED * 7919 + 13
const rnd = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32)
const pick = list => list[Math.floor(rnd() * list.length)]

async function gray(buffer) {
  let image = sharp(buffer).flatten({ background: '#fff' }).toColourspace('srgb')
  const { width, height } = await image.metadata()
  const scale = Math.min(1, 1600 / Math.max(width, height))
  if (scale < 1) image = image.resize(Math.round(width * scale), Math.round(height * scale))
  const { data: rgb, info } = await image.raw().toBuffer({ resolveWithObject: true })
  const c = info.channels
  const data = Float32Array.from({ length: info.width * info.height }, (_, i) =>
    0.299 * rgb[i * c] + 0.587 * rgb[i * c + 1] + 0.114 * rgb[i * c + 2])
  return { data, width: info.width, height: info.height, scale }
}

async function scene(i) {
  const game = new Chess()
  const plies = 2 + Math.floor(rnd() * 60)
  for (let p = 0; p < plies; p++) { const m = game.moves(); if (!m.length) break; game.move(pick(m)) }
  const flip = rnd() < 0.3
  const squares = game.board().flat()
  if (flip) squares.reverse()
  const side = Math.round(260 + rnd() * 820) // arbitrary, often not divisible by 8
  const step = side / 8
  const boardTheme = pick(boards), pieceTheme = pick(pieces)
  const base = await sharp(root + 'boards/' + boardTheme).resize(side, side).png().toBuffer()
  const overlays = []
  // Last-move highlight.
  if (rnd() < 0.6) for (const sq of [Math.floor(rnd() * 64), Math.floor(rnd() * 64)]) {
    const x0 = Math.round(sq % 8 * step), y0 = Math.round(Math.floor(sq / 8) * step)
    overlays.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round((sq % 8 + 1) * step) - x0}" height="${Math.round((Math.floor(sq / 8) + 1) * step) - y0}"><rect width="100%" height="100%" fill="#ffff33" fill-opacity="0.5"/></svg>`), left: x0, top: y0 })
  }
  const size = Math.round(step)
  for (let s = 0; s < 64; s++) {
    const piece = squares[s]
    if (!piece) continue
    const input = await sharp(root + `pieces/${pieceTheme}/${piece.color}${piece.type}.webp`).resize(size, size).png().toBuffer()
    overlays.push({ input, left: Math.min(side - size, Math.round(s % 8 * step)), top: Math.min(side - size, Math.round(Math.floor(s / 8) * step)) })
  }
  // Legal-move hints after selecting a piece: dots on empty squares, rings on captures.
  if (rnd() < Number(process.env.DOTS ?? 0.5)) {
    const lichess = rnd() < 0.4
    const fill = lichess ? 'rgb(20,85,30)' : 'rgb(0,0,0)'
    const alpha = lichess ? 0.5 : 0.14 + rnd() * 0.1
    let hints = ''
    const n = 2 + Math.floor(rnd() * 8)
    for (let k = 0; k < n; k++) {
      const sq = Math.floor(rnd() * 64), cx = (sq % 8 + 0.5) * step, cy = (Math.floor(sq / 8) + 0.5) * step
      if (!squares[sq]) hints += `<circle cx="${cx}" cy="${cy}" r="${step * (lichess ? 0.13 : 0.16)}" fill="${fill}" fill-opacity="${alpha}"/>`
      else hints += `<circle cx="${cx}" cy="${cy}" r="${step * 0.44}" fill="none" stroke="${fill}" stroke-opacity="${alpha}" stroke-width="${step * 0.09}"/>`
    }
    overlays.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}">${hints}</svg>`), left: 0, top: 0 })
  }
  // Coordinates drawn inside the edge squares like chess.com / lichess.
  const files = flip ? 'hgfedcba' : 'abcdefgh', ranks = flip ? '12345678' : '87654321'
  const font = Math.max(9, Math.round(step * 0.2))
  let coords = ''
  for (let k = 0; k < 8; k++) {
    coords += `<text x="${k * step + step - font * 0.8}" y="${side - font * 0.3}" font-size="${font}" font-family="Arial" font-weight="bold" fill="#777">${files[k]}</text>`
    coords += `<text x="${font * 0.25}" y="${k * step + font * 1.05}" font-size="${font}" font-family="Arial" font-weight="bold" fill="#777">${ranks[k]}</text>`
  }
  overlays.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}">${coords}</svg>`), left: 0, top: 0 })
  const board = await sharp(base).composite(overlays).png().toBuffer()

  // Page chrome.
  const left = 20 + Math.floor(rnd() * 120), top = 40 + Math.floor(rnd() * 160)
  const width = left + side + 60 + Math.floor(rnd() * 500), height = top + side + 30 + Math.floor(rnd() * 120)
  const bg = pick(['#121212', '#1b1b1b', '#302e2b', '#ffffff', '#f3f3f3', '#262421'])
  const fg = bg.startsWith('#f') ? '#222' : '#ddd'
  let chrome = `<rect width="100%" height="100%" fill="${bg}"/>`
  chrome += `<text x="20" y="30" font-size="26" font-family="Arial" font-weight="bold" fill="${fg}">Chess Engine</text>`
  if (rnd() < 0.6) { // eval bar touching or near the board
    const gap = Math.floor(rnd() * 12), w = 14 + Math.floor(rnd() * 14), split = top + side * (0.3 + rnd() * 0.4)
    chrome += `<rect x="${left - gap - w}" y="${top}" width="${w}" height="${split - top}" fill="#403d39"/><rect x="${left - gap - w}" y="${split}" width="${w}" height="${top + side - split}" fill="#eeeeee"/>`
  }
  // Sidebar with a mini board thumbnail and text.
  const sx = left + side + 40
  chrome += `<rect x="${sx}" y="${top}" width="${Math.max(40, width - sx - 20)}" height="${side * 0.6}" rx="10" fill="${bg.startsWith('#f') ? '#e8e8e8' : '#1e1e1e'}"/>`
  for (let k = 0; k < 6; k++) chrome += `<text x="${sx + 16}" y="${top + 40 + k * 30}" font-size="14" font-family="Arial" fill="${fg}">Line ${k} of some sidebar text Nf3 e5 d4</text>`
  const thumb = 48
  const mini = await sharp(board).resize(thumb, thumb).png().toBuffer()
  const page = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${chrome}</svg>`))
    .composite([{ input: board, left, top }, ...(width - sx > 100 ? [{ input: mini, left: sx + 16, top: Math.round(top + side * 0.6 - thumb - 12) }] : [])])
    .png().toBuffer()
  const jpeg = rnd() < 0.3
  const image = jpeg ? await sharp(page).jpeg({ quality: 60 + Math.floor(rnd() * 35) }).toBuffer() : page
  const placement = squares.map(p => p ? (p.color === 'w' ? p.type.toUpperCase() : p.type) : '1')
  const fen = Array.from({ length: 8 }, (_, r) => placement.slice(r * 8, r * 8 + 8).join('').replace(/1+/g, m => String(m.length))).join('/')
  return { name: `${i}:${boardTheme}/${pieceTheme} side=${side}${jpeg ? ' jpeg' : ''}`, image, fen, bounds: { x0: left, y0: top, x1: left + side, y1: top + side } }
}

const classifier = await createTileClassifier(process.env.MODEL ? (await import('node:fs')).readFileSync(process.env.MODEL) : undefined)
let ok = 0, nulls = 0, unreliable = 0
const misses = []
for (let i = 0; i < N; i++) {
  const s = await scene(i)
  const g = await gray(s.image)
  const r = await readRegion(g, classifier)
  const good = r?.placement === s.fen
  if (good) ok++
  if (!r) nulls++
  else if (!r.reliable) unreliable++
  if (!good) {
    const c = r && Object.fromEntries(Object.entries(r.corners).map(([k, v]) => [k, Math.round(v / g.scale)]))
    if (process.env.DEBUG) for (const b of findBoards(g)) { const d = decodeBoard(await classifier.predict(extractTiles(g, b))); console.log('  cand', b.x0, b.y0, b.x1 - b.x0, d.placement, d.meanConfidence.toFixed(3)) }
    if (process.env.DEBUG) console.log(s.name, JSON.stringify(findBoards(g).map(b => [b.x0, b.y0, b.x1 - b.x0, +b.score.toFixed(3)].map(v => Math.round(v / g.scale * 1000) / 1000))))
    misses.push(`${s.name} want ${JSON.stringify(s.bounds)} got ${JSON.stringify(c)}\n   ${s.fen}\n   ${r?.placement}`)
  }
}
console.log(misses.join('\n'))
console.log(`exact ${ok}/${N}  null=${nulls} unreliable=${unreliable}`)
await classifier.dispose()
