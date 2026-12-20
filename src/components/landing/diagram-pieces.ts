import { pieceSource } from '../../board-preferences'
import { fromPlacement } from '../../position'

// Resolve the artwork at build time so the preview doesn't ship chess.js or the theme catalog.
export function diagramPieces(placement: string) {
  return fromPlacement(placement).map((piece, id) => piece ? { id, src: pieceSource(piece, 'classic') } : null)
}

export type Pieces = ReturnType<typeof diagramPieces>
