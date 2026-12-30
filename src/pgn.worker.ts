import pgn, { type ParseTree } from '@mliebelt/pgn-parser'
import { Chess, DEFAULT_POSITION } from 'chess.js'
import { recordMove } from './game'
import { MAX_PGN_GAMES, type PgnWorkerMessage } from './pgn-protocol'
import { fromFenInput } from './position'
import type { GameRecord } from './types'

const post = (message: PgnWorkerMessage) => self.postMessage(message)

function tag(tags: Record<string, unknown>, name: string): string | undefined {
  const value = tags[name]
  return value === undefined || value === null ? undefined : String(value)
}

function elo(tags: Record<string, unknown>, name: string): number | undefined {
  const value = Number(tag(tags, name))
  return Number.isFinite(value) && value > 0 ? value : undefined
}

function ratedGame(tags: Record<string, unknown>): boolean | undefined {
  const rated = tag(tags, 'Rated')?.toLowerCase()
  if (rated === 'true' || rated === 'false') return rated === 'true'
  const mode = tag(tags, 'Mode') ?? ''
  const event = tag(tags, 'Event') ?? ''
  if (/^(casual|unrated)$/i.test(mode) || /\b(casual|unrated)\b/i.test(event)) return false
  if (/^rated$/i.test(mode) || /^rated\b/i.test(event)) return true
  return undefined
}

function playedAt(tags: ParseTree['tags']): string | undefined {
  const date = tags?.UTCDate?.value ?? tags?.Date?.value
  if (!date || !/^\d{4}\.\d{2}\.\d{2}$/.test(date)) return undefined
  const time = tags?.UTCTime?.value ?? '00:00:00'
  const stamp = Date.parse(`${date.replaceAll('.', '-')}T${time}Z`)
  return Number.isFinite(stamp) ? new Date(stamp).toISOString() : undefined
}

/** Returns null for games that are empty, not standard chess, or illegal. */
function toGame(tree: ParseTree): GameRecord | null {
  const tags = (tree.tags ?? {}) as Record<string, unknown>
  const variant = tag(tags, 'Variant')
  if (!tree.moves.length || (variant && !/^(standard|chess|normal)$/i.test(variant))) return null
  try {
    const startFen = tag(tags, 'FEN')?.trim().replace(/\s+/g, ' ') || DEFAULT_POSITION
    const chess = startFen === DEFAULT_POSITION ? new Chess() : fromFenInput(startFen).chess
    if (!chess) return null
    const moves = tree.moves.map(({ notation }) => recordMove(chess.move(notation.notation)))
    const player = (key: string) => {
      const name = tag(tags, key)?.trim()
      return name && name !== '?' ? name : undefined
    }
    const white = player('White'), black = player('Black')
    return {
      startFen, title: `${white ?? 'White'} vs ${black ?? 'Black'}`, result: tag(tags, 'Result') || '*', moves,
      white, black, whiteElo: elo(tags, 'WhiteElo'), blackElo: elo(tags, 'BlackElo'), site: tag(tags, 'Site'),
      link: tag(tags, 'Link'), rated: ratedGame(tags),
      playedAt: playedAt(tree.tags), timeControl: tree.tags?.TimeControl?.value,
    }
  } catch {
    return null
  }
}

function parseArchive(text: string) {
  const trees: ParseTree[] = []
  let start = 0, variation = 0
  function takeBlock(end: number) {
    const block = text.slice(start, end).trim()
    if (block.startsWith('[') && block.endsWith(']')) return
    const batch = pgn.parseGames(block)
    if (trees.length + batch.length > MAX_PGN_GAMES) throw new Error('Import up to 1,000 games at a time.')
    trees.push(...batch)
    start = end
  }
  // Blank lines can separate resultless games. Keep headers with their moves
  // and ignore blank lines inside comments and variations.
  const boundaries = /"(?:\\.|[^"\\\n])*"|;[^\n]*|\{[^}]*\}?|[()]|\n{2,}/g
  for (const match of text.matchAll(boundaries)) {
    const token = match[0]
    if (token === '(') variation++
    if (token === ')') variation--
    if (!variation && token.startsWith('\n')) takeBlock(match.index)
  }
  takeBlock(text.length)
  return trees
}

self.onmessage = async ({ data: source }: MessageEvent<string | File>) => {
  try {
    const text = (typeof source === 'string' ? source : await source.text()).trim().replace(/\r\n/g, '\n')
    const trees = parseArchive(text)
    const games: GameRecord[] = []
    let skipped = 0
    let lastPost = performance.now()
    post({ type: 'progress', done: 0, total: trees.length })
    for (const [index, tree] of trees.entries()) {
      const game = toGame(tree)
      if (game) games.push(game)
      else skipped++
      const now = performance.now()
      if (index + 1 === trees.length || now - lastPost >= 25) {
        lastPost = now
        post({ type: 'progress', done: index + 1, total: trees.length })
      }
    }
    if (!games.length) throw new Error('No complete move list for a standard chess game was found.')
    post({ type: 'done', games, skipped })
  } catch (error) {
    const failure = error as Error
    const message = failure.name === 'SyntaxError' ? 'Check the PGN notation and try again.' : failure.message
    post({ type: 'error', error: message || 'Could not load this PGN.' })
  }
}
