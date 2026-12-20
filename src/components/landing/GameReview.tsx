import { Chess } from 'chess.js'
import { indexOfSquare } from '../../position'
import { CLASS_LABEL } from '../../review/classify'
import { operaGame } from '../../review/opera-game'
import { diagramPieces } from './diagram-pieces'
import { openingChance, operaReview } from './opera-review'
import { Replay } from './Replay'

export function GameReview() {
  const game = new Chess()
  game.loadPgn(operaGame)
  const history = game.history({ verbose: true })
  const start = diagramPieces(history[0].before.split(' ')[0])
  const moves = history.map((move, i) => {
    const [san, chance, label, note] = operaReview[i]
    if (move.san !== san) throw new Error('Opera Game analysis is out of sync with the PGN')
    const from = indexOfSquare(move.from)
    const shifts: [number, number][] = [[from, indexOfSquare(move.to)]]
    if (move.isQueensideCastle()) shifts.push([from - 4, from - 1])
    return { san, chance, label: CLASS_LABEL[label], note, shifts }
  })
  moves.unshift({
    san: 'Start', chance: openingChance, label: '', shifts: [],
    note: 'White moves first. Select a point on the graph to jump ahead in the game.',
  })

  return <Replay start={start} moves={moves} />
}
