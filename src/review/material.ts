import { replayLine } from '../position'

const VALUE: Record<string, number> = { P: 1, N: 3, B: 3, R: 5, Q: 9, p: -1, n: -3, b: -3, r: -5, q: -9 }

function whiteBalance(fen: string): number {
  let total = 0
  for (const piece of fen.split(' ', 1)[0]) total += VALUE[piece] ?? 0
  return total
}

// A sacrifice loses material after the opponent replies and the mover can recapture.
export function materialSacrifice(beforeFen: string, pv: string[], color: 'w' | 'b'): number {
  if (pv.length < 3) return 0
  const line = replayLine(beforeFen, pv.slice(0, 3))
  if (line.length < 3) return 0
  const before = whiteBalance(beforeFen)
  const after = whiteBalance(line[2].fen)
  return color === 'w' ? before - after : after - before
}
