import { example } from '../../../docs/vision/v4/measurements.json'
import { pieceSource } from '../../board-preferences'
import { fromPlacement, indexOfSquare, pieceName, squareAt } from '../../position'
import { ScanComparison } from './ScanComparison'

export function BetterTile() {
  // Keep the report, chess.js and the theme catalog out of the browser bundle.
  const { placement, corners } = example.rgbShadow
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
      initial={indexOfSquare('c3')}
      bounds={{
        x: corners.x0, y: corners.y0,
        width: corners.x1 - corners.x0, height: corners.y1 - corners.y0,
        imageWidth: example.sourceWidth, imageHeight: example.sourceHeight,
      }}
    />
  )
}
