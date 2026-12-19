// Bundled only for the offline renderer. The app normally reads these preferences after hydration.
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ChessBoard } from '../../../src/components/ChessBoard.tsx'
import { DEFAULT_BOARD_PREFERENCES } from '../../../src/board-preferences.ts'

export function boardMarkup({ theme, pieces, coordinates, layout, fen, orientation, annotation, evaluation }) {
  Object.assign(DEFAULT_BOARD_PREFERENCES, { theme, pieces, coordinates, highlights: true, legalMoves: true, sounds: false })
  const showEval = layout === 'phone' || layout === 'review'
  const markup = renderToStaticMarkup(createElement(ChessBoard, {
    fen, orientation, ...annotation, onMove: () => {},
    evalPercent: showEval ? evaluation.percent : undefined,
    evalLabel: showEval ? evaluation.label : undefined,
  }))
  // Crop away the settings menu, preloads and its enclosing wrapper, retaining the real game frame.
  const start = markup.indexOf('<div class="board-frame ')
  if (start < 0 || !markup.endsWith('</div>')) throw new Error('Unexpected ChessBoard frame')
  return markup.slice(start, -6)
}
