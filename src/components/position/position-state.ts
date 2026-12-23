import { DEFAULT_POSITION, type Move } from 'chess.js'
import { positionKey, uciMove } from '../../game'
import { CASTLING, canCastle, fromFen, fromPlacement, indexOfSquare, toFen, type LineMove } from '../../position'
import type { ScanResult } from '../../screenshot'
import type { GameRecord, Position } from '../../types'

export type Orientation = ScanResult['orientation']
export type History = GameRecord & { ply: number; review?: ReadonlySet<number> }
export type BoardState = {
  position: Position
  origin: 'start' | 'manual' | 'fen' | 'screenshot' | 'play' | 'game'
  orientation: Orientation
  game?: History
  uncertain?: ReadonlySet<number>
  unknown?: ReadonlySet<number>
  undoRotation?: Pick<Position, 'castling' | 'ep'>
}

export function initialBoard(): BoardState {
  return { position: fromFen(DEFAULT_POSITION), origin: 'start', orientation: 'white' }
}

export function opposite(side: Orientation): Orientation {
  return side === 'white' ? 'black' : 'white'
}

export function readBoard(board: BoardState, scan: ScanResult, sameSourceSide?: Orientation, example = false): BoardState {
  const squares = fromPlacement(scan.placement)
  for (const index of scan.unknown ?? []) squares[index] = ''
  // A new crop of the same source can confirm the manually corrected history root.
  const root = board.origin === 'screenshot' ? board.position :
    board.game?.review ? fromFen(board.game.startFen) : undefined
  const keepSide = sameSourceSide && root && scan.orientationUncertain && sameSourceSide !== scan.orientation &&
    squares.every((piece, index) => piece === root.squares[63 - index])
  if (keepSide) squares.reverse()
  const same = sameSourceSide && root && squares.every((piece, index) => piece === root.squares[index])
  const castling = Object.keys(CASTLING).filter(right => canCastle(squares, right)).join('') || '-'
  // Only the bundled example has a known move history (1.e4 e5 2.Nf3 Nc6 3.Bc4).
  // The reader still supplies every square, including in the example.
  const state = example
    ? { turn: 'b' as const, halfmove: '3', fullmove: '3' }
    : { turn: 'w' as const, halfmove: '0', fullmove: '1' }
  return {
    position: same ? root : { squares, castling, ep: '-', ...state },
    origin: 'screenshot',
    orientation: keepSide ? sameSourceSide : scan.orientation,
    unknown: scan.unknown?.length ? new Set(keepSide ? scan.unknown.map(index => 63 - index) : scan.unknown) : undefined,
    uncertain: new Set(keepSide ? scan.uncertain.map(index => 63 - index) : scan.uncertain),
  }
}

export function editPosition(board: BoardState, fields: Partial<Position>): BoardState {
  const { orientation, origin, uncertain, unknown } = board
  const position = { ...board.position, ...fields }
  if (fields.turn && position.ep[1] !== (fields.turn === 'w' ? '6' : '3')) position.ep = '-'
  return { position, orientation, uncertain, unknown, origin: origin === 'screenshot' ? origin : 'manual' }
}

export function editSquares(board: BoardState, changes: Record<string, string>): BoardState {
  const squares = [...board.position.squares]
  const uncertain = new Set(board.uncertain)
  const unknown = board.unknown && new Set(board.unknown)
  let ep = board.position.ep
  for (const [square, piece] of Object.entries(changes)) {
    const index = indexOfSquare(square)
    squares[index] = piece
    uncertain.delete(index)
    unknown?.delete(index)
    const distance = Math.abs(indexOfSquare(ep) - index)
    if (ep !== '-' && (distance === 0 || distance === 8)) ep = '-'
  }
  const castling = [...board.position.castling].filter(right => CASTLING[right] && canCastle(squares, right)).join('') || '-'
  return { ...editPosition(board, { squares, castling, ep }), uncertain, unknown: unknown?.size ? unknown : undefined }
}

// A flip changes only the view. A correction also changes the FEN. A second
// correction restores rights that would otherwise be invalid after rotation.
export function correctOrientation(board: BoardState): BoardState {
  const { position, undoRotation } = board
  return {
    origin: 'screenshot',
    orientation: opposite(board.orientation),
    position: { ...position, squares: [...position.squares].reverse(), castling: undoRotation?.castling ?? '-', ep: undoRotation?.ep ?? '-' },
    unknown: board.unknown && new Set(Array.from(board.unknown, index => 63 - index)),
    uncertain: new Set(Array.from(board.uncertain ?? [], index => 63 - index)),
    undoRotation: undoRotation ? undefined : { castling: position.castling, ep: position.ep },
  }
}

export function atMove(game: History, ply: number, orientation: Orientation): BoardState {
  const uncertain = ply === 0 ? game.review : undefined
  return {
    game: { ...game, ply }, orientation, uncertain,
    position: fromFen(ply ? game.moves[ply - 1].fen : game.startFen),
    origin: uncertain ? 'screenshot' : game.title ? 'game' : 'play',
  }
}

export function branch(board: BoardState, line: LineMove[]): BoardState {
  const game = board.game
  const moves = [
    ...(game?.moves.slice(0, game.ply) ?? []),
    ...line.map(move => ({ ...move, before: positionKey(move.before) })),
  ]
  const review = board.origin === 'screenshot' ? board.uncertain : game?.review
  return atMove({ startFen: game?.startFen ?? toFen(board.position), moves, ply: moves.length, review }, moves.length, board.orientation)
}

export function playMove(board: BoardState, move: Move): BoardState {
  const game = board.game
  const uci = uciMove(move)
  if (game?.moves[game.ply]?.uci === uci) return atMove(game, game.ply + 1, board.orientation)
  return branch(board, [{
    from: move.from, to: move.to, piece: move.piece, san: move.san, uci,
    fen: move.after, before: move.before, color: move.color, moveNumber: Number(board.position.fullmove),
  }])
}
