// Renders boards the way chess sites draw them: Chess.com textures and flat Lichess colours, last-move
// highlights, check glow, legal-move dots and capture rings, arrows, and coordinates printed inside the
// edge squares. Used for training tiles (render-site-corpus.mjs) and for the screenshot benchmark.
import { Chess } from 'chess.js'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { LABELS } from '../board.js'

const publicRoot = decodeURIComponent(new URL('../../../public/themes/', import.meta.url).pathname)
export const HELD_OUT_PIECES = new Set(['lichess-disguised', 'lichess-chessboart', 'lichess-monarchy', 'lichess-minimal-warmth'])

// Lichess and Chess.com flat board colours, plus a few common site defaults.
const FLAT = [
  ['#f0d9b5', '#b58863'], ['#dee3e6', '#8ca2ad'], ['#ffffdd', '#86a666'], ['#eeeed2', '#769656'],
  ['#ebecd0', '#739552'], ['#e8ebef', '#7d8796'], ['#f2f6fa', '#6e8aaa'], ['#d9d9d9', '#a6a6a6'],
  ['#ecdab9', '#ae8a68'], ['#efefef', '#8877b7'], ['#f0f1f0', '#c4d8e4'], ['#e9e9e9', '#5f7f9e'],
]

export function randomFromSeed(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

export function pieceThemes(lichessRoot, { heldOut = false, raised = false } = {}) {
  const themes = []
  const add = (dir, name, ext) => {
    if (name.startsWith('3d_') !== raised) return
    if (HELD_OUT_PIECES.has(name) !== heldOut) return
    const files = {}
    for (const symbol of LABELS.slice(1)) {
      const code = (symbol === symbol.toUpperCase() ? 'w' : 'b') + symbol.toLowerCase()
      files[symbol] = join(dir, name, `${code}.${ext}`)
    }
    if (Object.values(files).every(existsSync)) themes.push({ name, files })
  }
  for (const name of readdirSync(join(publicRoot, 'pieces'))) add(join(publicRoot, 'pieces'), name, 'webp')
  if (lichessRoot) for (const name of readdirSync(lichessRoot)) add(lichessRoot, name, 'png')
  return themes
}

const badges = readdirSync(join(publicRoot, '../classes')).filter(f => f.endsWith('.webp')).map(f => join(publicRoot, '../classes', f))

export const boardTextures = () =>
  readdirSync(join(publicRoot, 'boards')).filter(f => f.endsWith('.webp') && !f.includes('thumb')).map(f => join(publicRoot, 'boards', f))

const cache = new Map()
const cached = (key, make) => {
  if (!cache.has(key)) {
    if (cache.size > 6000) cache.clear()
    cache.set(key, make())
  }
  return cache.get(key)
}

function position(random) {
  if (random() < 0.08) {
    // Sparse random endgames, still with one king each.
    const labels = Array(64).fill('1')
    const free = () => { for (;;) { const i = Math.floor(random() * 64); if (labels[i] === '1') return i } }
    labels[free()] = 'K'
    labels[free()] = 'k'
    for (let n = Math.floor(random() * 10); n > 0; n--) labels[free()] = 'QRBNPqrbnp'[Math.floor(random() * 10)]
    return labels
  }
  const game = new Chess()
  const plies = Math.floor(random() * (random() < 0.3 ? 12 : 90))
  for (let ply = 0; ply < plies; ply++) {
    const moves = game.moves()
    if (!moves.length) break
    game.move(moves[Math.floor(random() * moves.length)])
  }
  return game.board().flat().map(p => (p ? (p.color === 'w' ? p.type.toUpperCase() : p.type) : '1'))
}

const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`)

/**
 * One board as it appears on screen. `labels` lists the 64 squares top-left first (screen order),
 * using LABELS characters. Returns a PNG of `side` x `side` pixels.
 */
export async function renderBoard(random, { themes, textures, side, busy = random() < 0.3 }) {
  // A busy board has most of the clutter a live game or review shows at once.
  const chance = p => random() < (busy ? Math.max(p, 0.75) : p)
  const flip = random() < 0.35
  let labels = position(random)
  if (flip) labels = labels.slice().reverse()
  const step = side / 8
  const edge = i => Math.round(i * step)
  const pick = list => list[Math.floor(random() * list.length)]
  const theme = pick(themes)
  const lichess = theme.name.startsWith('lichess-') ? random() < 0.8 : random() < 0.25

  let base
  if (random() < 0.5) {
    const texture = pick(textures)
    base = await cached(`${texture}@${side}`, () => sharp(texture).resize(side, side).removeAlpha().png().toBuffer())
  } else {
    const [light, dark] = random() < 0.8 ? pick(FLAT) : [
      `hsl(${Math.floor(random() * 360)} ${15 + random() * 45}% ${74 + random() * 20}%)`,
      `hsl(${Math.floor(random() * 360)} ${12 + random() * 40}% ${30 + random() * 30}%)`,
    ]
    let squares = ''
    for (let i = 0; i < 64; i++) {
      const c = i % 8, r = Math.floor(i / 8)
      squares += `<rect x="${edge(c)}" y="${edge(r)}" width="${edge(c + 1) - edge(c)}" height="${edge(r + 1) - edge(r)}" fill="${(c + r) % 2 ? dark : light}"/>`
    }
    base = await sharp(svg(side, side, squares)).png().toBuffer()
  }

  let under = '', over = ''
  const rect = (i, fill, opacity) => {
    const c = i % 8, r = Math.floor(i / 8)
    return `<rect x="${edge(c)}" y="${edge(r)}" width="${edge(c + 1) - edge(c)}" height="${edge(r + 1) - edge(r)}" fill="${fill}" fill-opacity="${opacity}"/>`
  }
  const centre = i => [(i % 8 + 0.5) * step, (Math.floor(i / 8) + 0.5) * step]
  if (chance(0.7)) {
    const color = lichess ? pick(['#9bc700', '#cdd26a', '#14551e']) : pick(['#ffff33', '#f5f682', '#bbcb2b'])
    const opacity = lichess ? 0.25 + random() * 0.25 : 0.4 + random() * 0.15
    for (const i of [Math.floor(random() * 64), Math.floor(random() * 64)]) under += rect(i, color, opacity)
  }
  // Right-click marks and premoves (Chess.com red squares, Lichess blue premove squares).
  if (chance(0.12)) for (let n = 1 + Math.floor(random() * 3); n > 0; n--) under += rect(Math.floor(random() * 64), pick(['#eb6150', '#e84b3c', '#14304f', '#3d6f9e']), 0.5 + random() * 0.35)
  // Review tints: the square a classified move landed on takes the badge colour.
  if (chance(0.15)) under += rect(Math.floor(random() * 64), pick(['#1baca6', '#5c8bb0', '#96bc4b', '#f7c631', '#e58f2a', '#ca3431', '#ff7769']), 0.5)
  if (chance(0.12)) {
    const king = labels.findIndex(l => l === (random() < 0.5 ? 'K' : 'k'))
    if (king >= 0) {
      const [cx, cy] = centre(king)
      under += `<defs><radialGradient id="chk"><stop offset="0" stop-color="#ff0000" stop-opacity="1"/><stop offset="0.6" stop-color="#e70000" stop-opacity="0.6"/><stop offset="1" stop-color="#a50000" stop-opacity="0"/></radialGradient></defs><circle cx="${cx}" cy="${cy}" r="${step * 0.62}" fill="url(#chk)"/>`
    }
  }
  if (chance(0.4)) {
    const dot = lichess ? 'rgb(20,85,30)' : 'rgb(0,0,0)'
    const alpha = lichess ? 0.5 : 0.14 + random() * 0.06
    for (let n = 1 + Math.floor(random() * 12); n > 0; n--) {
      const i = Math.floor(random() * 64)
      const [cx, cy] = centre(i)
      if (labels[i] === '1') over += `<circle cx="${cx}" cy="${cy}" r="${step * (lichess ? 0.13 : 0.165)}" fill="${dot}" fill-opacity="${alpha}"/>`
      else if (lichess) over += `<path d="M${cx - step / 2} ${cy - step / 2}h${step}v${step}h${-step}z M${cx} ${cy - step / 2}a${step / 2} ${step / 2} 0 1 0 0.01 0z" fill-rule="evenodd" fill="${dot}" fill-opacity="0.3"/>`
      else over += `<circle cx="${cx}" cy="${cy}" r="${step * 0.455}" fill="none" stroke="${dot}" stroke-opacity="${alpha}" stroke-width="${step * 0.09}"/>`
    }
  }
  const font = Math.max(8, step * (0.16 + random() * 0.08))
  const coordStyle = random()
  if (coordStyle < 0.8) {
    const files = flip ? 'hgfedcba' : 'abcdefgh', ranks = flip ? '12345678' : '87654321'
    const ink = (k, rank) => (lichess || coordStyle < 0.4 ? pick(['#f0d9b5', '#b58863', '#6b6b6b', '#ffffff', '#333333']) : ((k + (rank ? 0 : 1)) % 2 ? '#ebecd0' : '#739552'))
    for (let k = 0; k < 8; k++) {
      over += `<text x="${edge(k + 1) - font * 0.75}" y="${side - font * 0.25}" font-size="${font}" font-family="Arial,Helvetica" font-weight="bold" fill="${ink(k, false)}">${files[k]}</text>`
      over += `<text x="${font * 0.2}" y="${edge(k) + font * 1.05}" font-size="${font}" font-family="Arial,Helvetica" font-weight="bold" fill="${ink(k, true)}">${ranks[k]}</text>`
    }
  }
  let arrows = ''
  if (chance(0.2)) {
    for (let n = 1 + Math.floor(random() * 3); n > 0; n--) {
      const from = Math.floor(random() * 64)
      const knight = random() < 0.25
      const to = knight
        ? Math.min(63, Math.max(0, from + pick([-17, -15, -10, -6, 6, 10, 15, 17])))
        : Math.floor(random() * 64)
      if (to === from) continue
      const [x1, y1] = centre(from), [x2, y2] = centre(to)
      const color = lichess ? pick(['#15781b', '#882020', '#003088', '#e68f00']) : pick(['#ffaa00', '#f7a12f', '#9fcf3f', '#48c1f9', '#eb6150'])
      const opacity = lichess ? 0.5 + random() * 0.2 : 0.7 + random() * 0.2
      const width = step * (0.14 + random() * 0.08)
      // Knight arrows bend once, like Chess.com's.
      const [mx, my] = knight ? [x2, y1] : [x1, y1]
      const [ax, ay] = knight ? [mx, my] : [x1, y1]
      const angle = Math.atan2(y2 - ay, x2 - ax), head = width * 2.2
      const bx = x2 - Math.cos(angle) * head, by = y2 - Math.sin(angle) * head
      const path = knight ? `M${x1} ${y1} L${mx} ${my} L${bx} ${by}` : `M${x1} ${y1} L${bx} ${by}`
      arrows += `<g opacity="${opacity}"><path d="${path}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linejoin="miter"/>` +
        `<polygon points="${x2},${y2} ${bx + Math.sin(angle) * head * 0.8},${by - Math.cos(angle) * head * 0.8} ${bx - Math.sin(angle) * head * 0.8},${by + Math.cos(angle) * head * 0.8}" fill="${color}"/></g>`
    }
  }
  // Lichess right-click circles.
  if (chance(0.12)) {
    for (let n = 1 + Math.floor(random() * 3); n > 0; n--) {
      const [cx, cy] = centre(Math.floor(random() * 64))
      over += `<circle cx="${cx}" cy="${cy}" r="${step * 0.46}" fill="none" stroke="${pick(['#15781b', '#882020', '#003088', '#e68f00'])}" stroke-opacity="${0.5 + random() * 0.3}" stroke-width="${step * 0.0625}"/>`
    }
  }
  // Chess.com hover outline on the square under a dragged piece.
  if (chance(0.1)) {
    const i = Math.floor(random() * 64), w = step * 0.05
    over += `<rect x="${edge(i % 8) + w / 2}" y="${edge(Math.floor(i / 8)) + w / 2}" width="${step - w}" height="${step - w}" fill="none" stroke="#ffffff" stroke-opacity="0.65" stroke-width="${w}"/>`
  }

  const scale = 0.86 + random() * 0.14
  const size = Math.max(4, Math.round(step * scale))
  const layers = [{ input: svg(side, side, under), left: 0, top: 0 }]
  for (let i = 0; i < 64; i++) {
    if (labels[i] === '1') continue
    const file = theme.files[labels[i]]
    const input = await cached(`${file}@${size}`, () => sharp(file).resize(size, size, { fit: 'contain', background: '#0000' }).png().toBuffer())
    const left = Math.round(edge(i % 8) + (step - size) / 2), top = Math.round(edge(Math.floor(i / 8)) + (step - size) / 2)
    layers.push({ input, left: Math.max(0, Math.min(side - size, left)), top: Math.max(0, Math.min(side - size, top)) })
  }
  layers.push({ input: svg(side, side, over + arrows), left: 0, top: 0 })
  // Move-classification badges from game review, overhanging the top-right corner of a square.
  if (chance(0.2)) {
    for (let n = 1 + Math.floor(random() * 2); n > 0; n--) {
      const i = Math.floor(random() * 64)
      const size = Math.max(6, Math.round(step * (0.32 + random() * 0.16)))
      const badge = pick(badges)
      const input = await cached(`${badge}@${size}`, () => sharp(badge).resize(size, size).png().toBuffer())
      const left = Math.round(edge(i % 8 + 1) - size * 0.65), top = Math.round(edge(Math.floor(i / 8)) - size * 0.35)
      layers.push({ input, left: Math.max(0, Math.min(side - size, left)), top: Math.max(0, Math.min(side - size, top)) })
    }
  }
  // A mouse pointer somewhere over the board.
  if (chance(0.15)) {
    const size = Math.max(10, Math.round(step * (0.25 + random() * 0.25)))
    const pointer = svg(size, size, `<path d="M1 1 L1 ${size * 0.8} L${size * 0.25} ${size * 0.6} L${size * 0.42} ${size * 0.95} L${size * 0.55} ${size * 0.88} L${size * 0.38} ${size * 0.55} L${size * 0.68} ${size * 0.55} Z" fill="${pick(['#ffffff', '#000000'])}" stroke="${pick(['#000000', '#ffffff'])}" stroke-width="1"/>`)
    layers.push({ input: pointer, left: Math.floor(random() * (side - size)), top: Math.floor(random() * (side - size)) })
  }
  // Game-over and paused boards are dimmed under a modal.
  if (random() < (busy ? 0.25 : 0.06)) layers.push({ input: svg(side, side, `<rect width="100%" height="100%" fill="#000" fill-opacity="${0.2 + random() * 0.3}"/>`), left: 0, top: 0 })
  const image = await sharp(base).composite(layers).png().toBuffer()
  return { image, labels, flip, coordinates: coordStyle < 0.8, busy, theme: theme.name }
}

// Placement field in screen order, as readBoard returns before orientation.
export const placementOf = labels => Array.from({ length: 8 }, (_, r) =>
  labels.slice(r * 8, r * 8 + 8).join('').replace(/1+/g, run => String(run.length))).join('/')

/** A whole screenshot: page chrome, an eval bar, side panel text and a small board thumbnail. */
export async function renderPage(random, options) {
  const side = Math.round(240 + random() * 860)
  const board = await renderBoard(random, { ...options, side })
  const left = 16 + Math.floor(random() * 140), top = 40 + Math.floor(random() * 170)
  const width = left + side + 60 + Math.floor(random() * 520), height = top + side + 24 + Math.floor(random() * 140)
  const bg = ['#121212', '#1b1b1b', '#302e2b', '#ffffff', '#f3f3f3', '#262421', '#161512'][Math.floor(random() * 7)]
  const light = bg.startsWith('#f')
  const fg = light ? '#222' : '#ddd'
  let chrome = `<rect width="100%" height="100%" fill="${bg}"/><text x="20" y="30" font-size="26" font-family="Arial" font-weight="bold" fill="${fg}">Chess</text>`
  if (random() < 0.6) {
    const gap = Math.floor(random() * 12), w = 14 + Math.floor(random() * 14), split = Math.round(top + side * (0.2 + random() * 0.6))
    chrome += `<rect x="${left - gap - w}" y="${top}" width="${w}" height="${split - top}" fill="#403d39"/><rect x="${left - gap - w}" y="${split}" width="${w}" height="${top + side - split}" fill="#eeeeee"/>`
  }
  if (random() < 0.5) { // player strips above and below the board
    chrome += `<rect x="${left}" y="${top - 34}" width="28" height="28" fill="#888"/><text x="${left + 36}" y="${top - 14}" font-size="14" font-family="Arial" fill="${fg}">opponent (1500)</text>`
    chrome += `<text x="${left + 36}" y="${top + side + 20}" font-size="14" font-family="Arial" fill="${fg}">you (1450)</text>`
  }
  const sx = left + side + 30
  const panel = width - sx - 16
  const extra = []
  if (panel > 80) {
    chrome += `<rect x="${sx}" y="${top}" width="${panel}" height="${Math.round(side * 0.7)}" rx="10" fill="${light ? '#e6e6e6' : '#1f1f1f'}"/>`
    for (let k = 0; k < 8; k++) chrome += `<text x="${sx + 14}" y="${top + 34 + k * 28}" font-size="14" font-family="Arial" fill="${fg}">${k + 1}. e4 e5 Nf3 Nc6 Bb5 a6</text>`
    if (random() < 0.6) {
      const thumb = 40 + Math.floor(random() * 30)
      extra.push({ input: await sharp(board.image).resize(thumb, thumb).png().toBuffer(), left: sx + 14, top: Math.round(top + side * 0.7 - thumb - 12) })
    }
  }
  let page = sharp(svg(width, height, chrome)).composite([{ input: board.image, left, top }, ...extra])
  const jpeg = random() < 0.3
  const image = jpeg ? await page.jpeg({ quality: 55 + Math.floor(random() * 40) }).toBuffer() : await page.png().toBuffer()
  return { ...board, image, side, jpeg, bounds: { x0: left, y0: top, x1: left + side, y1: top + side } }
}
