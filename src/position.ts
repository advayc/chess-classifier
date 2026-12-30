import { Chess, SQUARES, validateFen } from 'chess.js'
import { recordMove } from './game'
import type { EngineInfo, Position, RecordedMove, ValidatedPosition } from './types'

const FILES = 'abcdefgh'
const PIECE_NAMES: Record<string, string> = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' }
export const CASTLING: Record<string, [string, string][]> = {
  K: [['e1', 'K'], ['h1', 'R']],
  Q: [['e1', 'K'], ['a1', 'R']],
  k: [['e8', 'k'], ['h8', 'r']],
  q: [['e8', 'k'], ['a8', 'r']],
}

export function fromPlacement(placement: string): string[] {
  return placement.split('/').flatMap(rank =>
    [...rank].flatMap(symbol => /[1-8]/.test(symbol) ? Array<string>(Number(symbol)).fill('') : [symbol]),
  )
}

function toPlacement(squares: string[]): string {
  return Array.from({ length: 8 }, (_, row) =>
    squares.slice(row * 8, row * 8 + 8).map(piece => piece || '1').join('')
      .replace(/1+/g, run => String(run.length)),
  ).join('/')
}

export function squareAt(index: number) {
  return SQUARES[index]
}

export function indexOfSquare(square: string): number {
  return (8 - Number(square[1])) * 8 + FILES.indexOf(square[0])
}

export function pieceName(piece: string): string {
  return piece ? `${piece === piece.toUpperCase() ? 'White' : 'Black'} ${PIECE_NAMES[piece.toLowerCase()]}` : 'empty'
}

export function fromFen(fen: string): Position {
  const [placement, turn, castling, ep, halfmove, fullmove] = fen.trim().split(/\s+/)
  return { squares: fromPlacement(placement), turn, castling, ep, halfmove, fullmove }
}

export function toFen(position: Position): string {
  return [
    toPlacement(position.squares), position.turn, position.castling || '-',
    position.ep || '-', position.halfmove, position.fullmove,
  ].join(' ')
}

export function canCastle(squares: string[], right: string): boolean {
  return CASTLING[right].every(([square, piece]) => squares[indexOfSquare(square)] === piece)
}

export function validatePosition(position: Position): ValidatedPosition {
  if (!position.turn) return { error: 'Choose who moves next.' }
  if (!/^\d+$/.test(position.halfmove) || !/^\d+$/.test(position.fullmove) ||
      Number(position.halfmove) > 9999 || Number(position.fullmove) > 9999) {
    return { error: 'Enter valid whole numbers for the move counters.' }
  }

  const fen = toFen(position)
  const validation = validateFen(fen)
  if (!validation.ok) return { error: (validation.error ?? '').replace(/^Invalid FEN: /, '').replace(/^./, s => s.toUpperCase()) }

  for (const color of ['w', 'b']) {
    const pieces = position.squares.filter(piece => piece && (piece === piece.toUpperCase()) === (color === 'w'))
    if (pieces.length > 16 || pieces.filter(piece => piece.toLowerCase() === 'p').length > 8) {
      return { error: `${color === 'w' ? 'White' : 'Black'} has too many pieces or pawns.` }
    }
  }
  if ([...position.castling].some(right => right !== '-' && !canCastle(position.squares, right))) {
    return { error: 'A castling right needs its king and rook on their starting squares.' }
  }

  const chess = new Chess(fen, { skipValidation: true })
  const otherKing = position.squares.indexOf(chess.turn() === 'w' ? 'k' : 'K')
  if (chess.isAttacked(squareAt(otherKing), chess.turn())) {
    return { error: 'The side that just moved is in check. Check the pieces and side to move.' }
  }

  if (position.ep && position.ep !== '-') {
    const target = indexOfSquare(position.ep)
    const step = position.turn === 'w' ? 8 : -8
    const pawn = position.turn === 'w' ? 'p' : 'P'
    if (position.squares[target] || position.squares[target + step] !== pawn ||
        position.squares[target - step] || Number(position.halfmove) !== 0) {
      return { error: 'The en passant square must match the last pawn move. Its halfmove clock must be zero.' }
    }
  }
  return { fen, chess }
}

export function fromFenInput(value: string) {
  const fen = value.trim().replace(/\s+/g, ' ')
  const fields = fen.split(' ')
  if (fields.length !== 6) return { error: 'Paste a complete FEN with all six fields.' }
  const validation = validateFen(fen)
  if (!validation.ok) return { error: validation.error ?? 'Invalid FEN.' }
  const [placement, , rights] = fields
  if (placement.includes('0')) return { error: 'Empty squares must be written as digits from 1 to 8.' }
  if (rights !== '-' && (rights.includes('-') || new Set(rights).size !== rights.length)) {
    return { error: 'Enter each castling right once, or use a single dash.' }
  }
  const position = fromFen(fen)
  const { error, chess } = validatePosition(position)
  return chess ? { position, chess } : { error }
}

export type EngineLines = { fen: string; lines: { info: EngineInfo; moves: RecordedMove[] }[] }

// Stockfish can reorder candidates at each depth, so match by the first move.
export function replayCandidates(fen: string, candidates: EngineInfo[], previous?: EngineLines | null) {
  const prior = previous?.fen === fen ? previous.lines : []
  return candidates.flatMap(info => {
    const earlier = prior.find(line => line.info.pv[0] === info.pv[0])
    const moves = replayLine(fen, info.pv, earlier?.moves)
    return moves.length ? [{ info, moves }] : []
  })
}

// Consecutive depths at the same root often share a long principal variation.
export function replayLine(fen: string, uciMoves: string[], previous: RecordedMove[] = []): RecordedMove[] {
  let shared = 0
  while (shared < previous.length && previous[shared].uci === uciMoves[shared]) shared++
  if (shared === uciMoves.length) return shared === previous.length ? previous : previous.slice(0, shared)
  const line = previous.slice(0, shared)
  const chess = new Chess(line.at(-1)?.fen ?? fen)
  for (let i = shared; i < uciMoves.length; i++) {
    const uci = uciMoves[i]
    try {
      line.push(recordMove(chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })))
    } catch {
      break
    }
  }
  return line
}

export function lineNotation(line: RecordedMove[]): string {
  return line.map((move, index) => {
    if (move.color === 'w') return `${move.moveNumber}.${move.san}`
    if (index === 0) return `${move.moveNumber}…${move.san}`
    return move.san
  }).join(' ')
}
