// Freeze the generated manifests, including the SAN history, without checking in game archives.
import { Chess } from 'chess.js'
import themes from '../../../src/board-themes.json' with { type: 'json' }
import { sha256 } from '../evaluation/scenes.mjs'

const hashes = {
  development: '2bd79bb5879b0497f10573ff6f4e10d604c98eaff20e8e0cda909fa111777dd1',
  cohort: '666c6f593319352e8bec9948cafeb7101fdfb59e1a996234b140b2c38f32788c',
}
const layouts = ['tight', 'padded', 'phone', 'review']
const phases = ['opening', 'developed', 'middlegame', 'late']
const dprs = [1, 1.25, 1.5, 2]
const badges = ['great', 'best', 'excellent', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder', 'brilliant', 'good']
const overlays = ['arrow-badge', 'legal', 'arrow', 'review-selection']
const presets = { ejgfv: '9rdwe', wood: 'dark_wood', neo_wood: 'walnut', classic: 'brown' }
const devPieces = ['ejgfv', 'classic', 'wood', 'glass', '3d_wood', 'neon', '8_bit', 'icy_sea']
const boards = themes.boards.map(board => board.id)
const pick = (random, choices) => choices[Math.floor(random() * choices.length)]

function stream(key) {
  let word = Number.parseInt(sha256(key).slice(0, 8), 16)
  return () => {
    word ^= word << 13
    word ^= word >>> 17
    word ^= word << 5
    return (word >>> 0) / 4294967296
  }
}

function shuffle(random, items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const previous = items[i]
    items[i] = items[j]
    items[j] = previous
  }
  return items
}

// Favor development in the opening and trades in longer games.
function chooseMove(random, game, ply, phase) {
  const moves = game.moves()
  const weights = moves.map(san => {
    let weight = 1
    if (san.startsWith('O-O')) weight *= 18
    if (san.includes('x')) weight *= phase === 'late' ? 12 : 3.4
    if (san.includes('+')) weight *= 1.8
    if (san.endsWith('=Q')) weight *= 2
    if (ply < 14) {
      if (/^[de][45]$/.test(san)) weight *= 7
      if (/^[BN][a-h][3-6]/.test(san)) weight *= 3.4
      if (/^[QKR]/.test(san)) weight *= 0.22
    }
    return weight
  })
  let remaining = random() * weights.reduce((a, b) => a + b, 0)
  return moves.find((_, i) => (remaining -= weights[i]) < 0) ?? moves.at(-1)
}

function position(id, phase, used) {
  const [minimum, range] = [[12, 10], [23, 15], [39, 26], [74, 39]][phases.indexOf(phase)]
  for (let attempt = 0; attempt < 16; attempt++) {
    const random = stream(`${id}/play/${attempt}`)
    const game = new Chess(), san = []
    const count = minimum + Math.floor(random() * range)
    let last
    for (let ply = 0; ply < count; ply++) {
      const move = chooseMove(random, game, ply, phase)
      if (!move) break
      last = game.move(move)
      san.push(last.san)
    }
    if (san.length !== count || game.isGameOver()) continue
    const fen = game.fen(), placement = fen.split(' ')[0]
    if (used.has(placement)) continue
    used.add(placement)
    const legal = game.moves({ verbose: true })
    const captures = legal.filter(move => move.isCapture())
    const hint = pick(random, captures.length && random() < 0.4 ? captures : legal)
    const selected = pick(random, [...new Set(legal.map(move => move.from))])
    const targets = [...new Set(legal.filter(move => move.from === selected).map(move => move.to))]
    return {
      fen, san, placement, lastMove: { from: last.from, to: last.to, san: last.san },
      arrow: { from: hint.from, to: hint.to }, selected, targets,
    }
  }
  throw new Error('No legal unique game for ' + id)
}

function geometry(random, layout, dpr) {
  const ranges = { tight: [182, 512], padded: [223, 571], phone: [257, 397], review: [316, 602] }
  const [low, high] = ranges[layout]
  const side = Math.floor(low + random() * (Math.min(high, 1030 / dpr) - low + 1))
  const draw = (a, b) => a + Math.floor(random() * (b - a + 1))
  // Draw all four sets of margins in the same order, regardless of layout.
  const [x, y, right, bottom] = {
    tight: [0, 0, 0, 0],
    padded: [draw(3, 24), draw(3, 35), draw(3, 29), draw(4, 28)],
    phone: [draw(39, 52), draw(82, 146), draw(5, 16), draw(84, 154)],
    review: [draw(50, 77), draw(64, 123), draw(193, 279), draw(55, 97)],
  }[layout]
  return { x, y, side, width: x + side + right, height: y + side + bottom }
}

function generate(name, used) {
  const prefix = 'css-transfer-v1/' + name
  const dev = name === 'development'
  const styles = dev ? devPieces : shuffle(stream(prefix + '/styles'), themes.pieces.map(piece => piece.id))
  const counts = new Map(boards.map(board => [board, 0]))
  const rows = []
  for (const [index, pieces] of styles.entries()) {
    const previous = new Set()
    // Each style in the full run gets all four combinations of orientation and annotation.
    for (const variant of dev ? [index % 4] : [0, 1, 2, 3]) {
      const id = prefix + '/' + String(rows.length + 1).padStart(3, '0')
      const random = stream(id + '/design')
      const layout = layouts[(dev ? index : index + variant) % 4]
      const dpr = dprs[((dev ? index : variant + 2 * index) + Math.floor(index / 4)) % 4]
      const phase = phases[(dev ? index + 1 : variant + 3 * index + Math.floor(index / 5)) % 4]
      const preset = presets[pieces] ?? pieces
      const available = shuffle(random, boards.filter(board => !previous.has(board)))
      available.sort((a, b) => counts.get(a) - counts.get(b))
      const usePreset = variant === index % 4 && available.includes(preset) && counts.get(preset) < 5
      const theme = usePreset ? preset : available[0]
      previous.add(theme)
      counts.set(theme, counts.get(theme) + 1)
      const { fen, san, placement, lastMove, arrow, selected, targets } = position(id, phase, used)
      const orientation = variant % 2 ? 'black' : 'white'
      const annotated = dev ? index >= 4 : variant >= 2
      const offset = index + variant + Math.floor(index / 4)
      const ordinary = offset % 2 ? 'last-move' : 'plain'
      const overlay = annotated ? overlays[dev ? index - 4 : (index + 2 * (variant % 2)) % 4] : ordinary
      const selectable = overlay === 'legal' || overlay === 'review-selection'
      const annotation = {
        lastMove: overlay === 'plain' ? null : lastMove,
        bestArrow: annotated && overlay !== 'legal' ? arrow : null,
        moveClass: ['arrow-badge', 'review-selection'].includes(overlay) ? pick(random, badges) : null,
        selected: selectable ? selected : null, targets: selectable ? targets : [],
      }
      const score = (random() - 0.5) * 6
      rows.push({
        id, pieces, theme, layout, dpr, phase, orientation, annotated, overlay, coordinates: offset % 4 !== 0, annotation,
        palette: random() < 0.5 ? 'dark' : 'light',
        format: (variant + Math.floor(index / 3)) % 4 === 0 ? 'jpeg' : 'png',
        quality: 74 + Math.floor(random() * 21), geometry: geometry(random, layout, dpr),
        evaluation: { percent: 0.5 + score / 12, label: Math.abs(score).toFixed(1) },
        fen, san, placement, raw: orientation === 'white' ? placement : [...placement].reverse().join(''),
      })
    }
  }
  const manifest = { schema: 1, name, rows }
  const text = JSON.stringify(manifest, null, 2) + '\n'
  if (sha256(text) !== hashes[name]) throw new Error('Generated transfer plan changed: ' + name)
  return { rows, text, hash: hashes[name] }
}

export function makePlan(name) {
  if (!Object.hasOwn(hashes, name)) throw new Error('Unknown transfer suite')
  const used = new Set()
  const development = generate('development', used)
  return name === 'development' ? development : generate(name, used)
}
