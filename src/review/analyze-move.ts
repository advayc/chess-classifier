import type { Engine } from '../engine'
import type { EngineInfo } from '../types'
import type { ReviewedPly } from './analyze-game'

export function evaluateOnce(
  engine: Engine,
  fen: string,
  history: { startFen: string; moves: string[] },
  legalMoves: string[],
  playedOnly?: string,
): Promise<EngineInfo[]> {
  return new Promise((resolve, reject) => {
    engine.evaluate({
      fen,
      history,
      legalMoves,
      multipv: playedOnly ? 1 : 3,
      searchMoves: playedOnly ? [playedOnly] : undefined,
      depth: 14,
      movetime: 350,
      complete: ({ lines, stopped }) => {
        if (stopped) reject(new Error('cancelled'))
        else resolve(lines)
      },
      fail: message => reject(new Error(message)),
    })
  })
}

export function coachLine(ply: ReviewedPly): string {
  const { label, bestSan, move, dropPct } = ply
  if (label === 'book') return 'This move follows a known opening line.'
  if (label === 'forced') return 'This was the only legal reply.'
  if (label === 'brilliant') return 'This sacrifice keeps the position close to Stockfish’s best evaluation.'
  if (label === 'great') return 'Stockfish found a clear gap between this move and the next best choice.'
  if (label === 'best') {
    return bestSan === move.san
      ? `Stockfish also chose ${bestSan}.`
      : `This move scores about as well as Stockfish’s first choice, ${bestSan}.`
  }
  if (label === 'miss') return `${bestSan} would have taken better advantage of the previous mistake.`
  const lost = Math.max(0, dropPct).toFixed(1)
  return `Compared with ${bestSan}, this move cost about ${lost} percentage points in estimated win chance.`
}
