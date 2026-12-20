import type { MoveClass } from '../../review/classify'

// Snapshot from analyzeGame(operaGame) with the bundled Stockfish 19 Lite single-thread
// worker, the app's opening sample and its normal depth 14 / 350 ms review settings.
// Win chances are percentages from White's perspective. The notes are hand-written.
export const openingChance = 53.58
export const operaReview: [san: string, chance: number, label: MoveClass, note: string][] = [
  ['e4', 53.58, 'book', 'Morphy opens a path for his queen and bishop with a single pawn move.'],
  ['e5', 53.31, 'book', 'Black matches White in the center and takes control of d4.'],
  ['Nf3', 52.85, 'book', 'The knight develops with a threat. Black has to decide how to defend e5.'],
  ['d6', 53.49, 'book', 'The Philidor Defense. Black protects e5 but blocks the bishop on f8.'],
  ['d4', 53.95, 'book', 'Morphy attacks e5 again and opens the diagonal for his other bishop.'],
  ['Bg4', 60.08, 'inaccuracy', 'The bishop pins the knight to the queen. Taking on d4 first would ease the pressure.'],
  ['dxe5', 59.10, 'book', 'If Black takes back at once, White can trade queens and win the pawn on e5.'],
  ['Bxf3', 62.18, 'book', 'Black removes the knight before taking back on e5. White now has both bishops.'],
  ['Qxf3', 61.92, 'best', 'The queen recaptures on f3. From here she can attack the pawn on f7.'],
  ['dxe5', 63.04, 'best', 'Black wins back the pawn. The d-file is now open for the rooks.'],
  ['Bc4', 62.26, 'best', 'The bishop joins the queen in attacking f7. White threatens checkmate.'],
  ['Nf6', 70.38, 'inaccuracy', 'The knight cuts off the queen’s attack on f7, but b7 is still undefended.'],
  ['Qb3', 71.21, 'best', 'The queen attacks b7 and lines up behind the bishop on the diagonal to f7.'],
  ['Qe7', 75.04, 'good', 'Black guards f7 with the queen, leaving the bishop on f8 blocked in.'],
  ['Nc3', 71.29, 'good', 'Morphy passes up the pawn on b7 and brings his last knight into play.'],
  ['c6', 71.59, 'best', 'The pawn steps aside so Black’s queen can defend b7 along the seventh rank.'],
  ['Bg5', 72.41, 'best', 'The bishop pins the knight on f6 to the queen. White can now castle either way.'],
  ['b5', 83.28, 'mistake', 'Black attacks the bishop but gives White a way to open the diagonal to the king.'],
  ['Nxb5', 82.91, 'great', 'Morphy offers a knight to draw the c6 pawn away from the king.'],
  ['cxb5', 90.62, 'inaccuracy', 'Black accepts the sacrifice. The bishop can now take on b5 with check.'],
  ['Bxb5+', 89.01, 'great', 'The bishop checks along the open diagonal. Black must block it or move the king.'],
  ['Nbd7', 92.92, 'inaccuracy', 'The knight blocks the check, but moving it would expose the king again.'],
  ['O-O-O', 92.18, 'best', 'Castling queenside brings a rook straight to the open d-file, attacking the pinned knight.'],
  ['Rd8', 93.32, 'best', 'Black adds a defender to d7. Both knights are still pinned.'],
  ['Rxd7', 93.43, 'best', 'Morphy gives up a rook for the pinned knight. His second rook is ready to take its place.'],
  ['Rxd7', 95.78, 'good', 'Black takes back with the rook. The bishop on b5 pins it to the king.'],
  ['Rd1', 94.53, 'great', 'The last white rook joins the attack. Two pieces now bear down on d7.'],
  ['Qe6', 94.32, 'best', 'Black breaks the pin on the f6 knight and offers to trade queens.'],
  ['Bxd7+', 98.91, 'best', 'Morphy ignores the queen trade and takes the rook with check.'],
  ['Nxd7', 73.78, 'great', 'Only the knight stands between White’s rook and d8. How can Morphy draw it away?'],
  ['Qb8+', 100, 'brilliant', 'Morphy gives up his queen with check. The knight must take it, clearing the way for the rook.'],
  ['Nxb8', 100, 'forced', 'The knight takes the queen. The d-file is wide open and the white rook has a clear path to d8.'],
  ['Rd8#', 100, 'great', 'Checkmate. The bishop on g5 protects the rook, and the black king has nowhere to go.'],
]
