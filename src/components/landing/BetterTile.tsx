import example from './scan-example.json'
import { pieceSource } from '../../board-preferences'
import { fromPlacement, indexOfSquare, pieceName, squareAt } from '../../position'
import { ScanComparison } from './ScanComparison'

export function BetterTile() {
  // Keep chess.js and the theme catalog out of the browser bundle.
  const { placement, size } = example
  const symbols = Array.from(placement, (symbol, index) =>
    symbol === '/' ? [] : Array<number>(Number(symbol) || 1).fill(index),
  ).flat()
  const squares = fromPlacement(placement).map((piece, index) => ({
    name: squareAt(index),
    label: piece ? pieceName(piece) : 'Empty square',
    src: piece && pieceSource(piece, 'classic'),
    symbol: symbols[index],
  }))

  return (
    <ScanComparison
      squares={squares}
      placement={placement}
      initial={indexOfSquare('c4')}
      bounds={{
        x: 0, y: 0, width: size, height: size, imageWidth: size, imageHeight: size,
      }}
    />
  )
}
