import { Chess } from 'chess.js'
import type { Engine } from '../engine'
import { positionKey } from '../game'
import type { EngineInfo, GameRecord, OpeningSample, RecordedMove } from '../types'
import { evaluateOnce } from './analyze-move'
import { accuracyFor, estimatedRating } from './accuracy'
import { classifyMove, emptyClassCounts, type MoveClass } from './classify'
import openings from './openings.json'
import { materialSacrifice } from './material'
import { sideWinChance, winLossPct } from './win-prob'

export interface ReviewedPly {
  ply: number
  move: RecordedMove
  label: MoveClass
  bestUci: string
  bestSan: string
  whiteWinBefore: number
  whiteWinAfter: number
  dropPct: number
  lines: EngineInfo[]
}

interface ReviewSummary {
  whiteAccuracy: number
  blackAccuracy: number
  whiteRating: number | null
  blackRating: number | null
  counts: { w: Record<MoveClass, number>; b: Record<MoveClass, number> }
  keyMoments: number[]
}

export interface GameReview {
  game: GameRecord
  plies: ReviewedPly[]
  summary: ReviewSummary
  /** White win probability after each ply (index 0 = start). */
  graph: number[]
  opening: { eco: string; name: string } | null
}

const namedPositions: Record<string, string[]> = openings

export async function* analyzeGame(
  engine: Engine,
  game: GameRecord,
  opening: OpeningSample | null,
  signal?: { cancelled: boolean },
): AsyncGenerator<ReviewedPly> {
  const history = { startFen: game.startFen, moves: [] as string[] }
  let priorOpponent: MoveClass | undefined

  for (let index = 0; index < game.moves.length; index++) {
    if (signal?.cancelled) throw new Error('cancelled')
    const move = game.moves[index]
    // Imported moves already carry each position. Stockfish also needs the full
    // history for repetition, which is consumed before the next ply is appended.
    const position = game.moves[index - 1]?.fen ?? game.startFen
    const legalMoves = new Chess(position).moves({ verbose: true })
    const beforeFen = legalMoves[0]?.before ?? position
    const legal = legalMoves.map(move => move.lan)
    const lines = await evaluateOnce(engine, beforeFen, history, legal)
    if (signal?.cancelled) throw new Error('cancelled')

    const best = lines[0]
    const second = lines[1]
    if (!best) throw new Error('Stockfish returned no scored line for move ' + (index + 1) + '.')
    const bestSan = legalMoves.find(move => move.lan === best.pv[0])?.san ?? best.pv[0]
    const turn = move.color
    const bestWin = sideWinChance(best.type, best.score)
    const playedLine = lines.find(line => line.pv[0] === move.uci) ??
      (await evaluateOnce(engine, beforeFen, history, legal, move.uci))[0]
    if (signal?.cancelled) throw new Error('cancelled')
    if (!playedLine) throw new Error('Stockfish could not score ' + move.san + '.')
    const playedWin = sideWinChance(playedLine.type, playedLine.score)

    const bookRows = opening?.positions[move.before]
    const book = Boolean(namedPositions[positionKey(move.fen)] || bookRows?.some(row => row[0] === move.uci))

    const label = classifyMove({
      playedUci: move.uci,
      bestUci: best.pv[0],
      bestWin,
      playedWin,
      secondWin: second ? sideWinChance(second.type, second.score) : undefined,
      book,
      forced: legal.length === 1,
      materialSacrifice: () => materialSacrifice(beforeFen, playedLine.pv, turn),
      priorOpponent,
    })

    history.moves.push(move.uci)
    priorOpponent = label
    yield {
      ply: index + 1,
      move,
      label,
      bestUci: best.pv[0],
      bestSan,
      whiteWinBefore: turn === 'w' ? bestWin : sideWinChance(best.type, -best.score),
      whiteWinAfter: turn === 'w' ? playedWin : 1 - playedWin,
      dropPct: winLossPct(bestWin, playedWin),
      lines,
    }
  }
}

export function makeReview(game: GameRecord, plies: ReviewedPly[], graph: number[]): GameReview {
  const byColor = { w: plies.filter(ply => ply.move.color === 'w'), b: plies.filter(ply => ply.move.color === 'b') }
  const whiteAccuracy = accuracyFor(byColor.w)
  const blackAccuracy = accuracyFor(byColor.b)
  const counts = { w: emptyClassCounts(), b: emptyClassCounts() }
  for (const ply of plies) counts[ply.move.color][ply.label]++

  const swings = plies
    .map(ply => ({ ply: ply.ply, swing: Math.abs(ply.whiteWinAfter - ply.whiteWinBefore) }))
    .filter(entry => entry.swing >= 0.08)
    .sort((a, b) => b.swing - a.swing)
    .slice(0, 8)
    .sort((a, b) => a.ply - b.ply)
    .map(entry => entry.ply)

  let opening: GameReview['opening'] = null
  for (let i = plies.length - 1; i >= 0; i--) {
    const match = namedPositions[positionKey(plies[i].move.fen)]
    if (!match) continue
    const [eco, name] = match
    opening = { eco, name }
    break
  }

  return {
    game,
    plies,
    graph,
    opening,
    summary: {
      whiteAccuracy,
      blackAccuracy,
      whiteRating: estimatedRating(whiteAccuracy, byColor.w.length, game.whiteElo),
      blackRating: estimatedRating(blackAccuracy, byColor.b.length, game.blackElo),
      counts,
      keyMoments: swings,
    },
  }
}
