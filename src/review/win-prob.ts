/** Centipawns to win probability for the side the score is relative to. */
const CP_SCALE = 0.00368208

export function sideWinChance(type: 'cp' | 'mate', score: number): number {
  if (type === 'mate') {
    if (score === 0) return 0.5
    return score > 0 ? 1 : 0
  }
  return 1 / (1 + Math.exp(-CP_SCALE * score))
}

export function winLossPct(before: number, after: number): number {
  return (before - after) * 100
}
