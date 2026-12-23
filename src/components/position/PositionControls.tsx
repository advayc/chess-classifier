import { CASTLING, canCastle } from '../../position'
import type { Position } from '../../types'
import { Icon } from '../Icon'
import type { PositionEngine } from './usePositionEngine'

export function PositionControls({ focused, position, screenshot, held, editing, incomplete, update, search, analyze, error }: {
  focused: boolean
  position: Position
  screenshot: boolean
  held: boolean
  editing: boolean
  incomplete: boolean
  update: (fields: Partial<Position>) => void
  search: PositionEngine
  analyze: () => void
  error?: string
}) {
  const { turn, castling, ep, halfmove, fullmove } = position
  const result = held ? undefined : search.result
  const rights = Object.keys(CASTLING)
  return (
    <section className="panel setup-panel" aria-label="Position settings">
      <fieldset className="turn-field" hidden={focused} disabled={held}>
        <legend>Side to move</legend>
        <div className="side-switch">
          {['w', 'b'].map(side => (
            <label key={side}>
              <input type="radio" name="turn" value={side} checked={turn === side} onChange={() => update({ turn: side })} />
              <span>{side === 'w' ? 'White' : 'Black'}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <details id="position-details" hidden={focused} className="position-details">
        <summary>Position details <span>Castling &amp; counters</span></summary>
        <fieldset className="castling" disabled={held}>
          <legend>Castling rights</legend>
          <div className="castling-options">
            {rights.map(right => (
              <label key={right}>
                <input type="checkbox" value={right} checked={castling.includes(right)}
                  disabled={!canCastle(position.squares, right)}
                  onChange={event => update({
                    castling: rights.filter(k => k === right ? event.target.checked : castling.includes(k)).join('') || '-',
                  })} />
                {right === right.toUpperCase() ? 'White' : 'Black'} {right.toUpperCase() === 'K' ? 'O-O' : 'O-O-O'}
              </label>
            ))}
          </div>
          {screenshot && <p className="inline-message">Check whether the king or a rook has already moved. The image only shows their current squares.</p>}
        </fieldset>
        <fieldset className="state-fields" disabled={held}>
          <label>En passant<input id="ep" type="text" value={ep === '-' ? '' : ep} maxLength={2} autoComplete="off"
            spellCheck={false} placeholder="e.g. e6" onChange={event => update({ ep: event.target.value.trim().toLowerCase() || '-' })} /></label>
          <label>Halfmove<input id="halfmove" type="number" value={halfmove} min={0} max={9999}
            onChange={event => update({ halfmove: event.target.value })} /></label>
          <label>Fullmove<input id="fullmove" type="number" value={fullmove} min={1} max={9999}
            onChange={event => update({ fullmove: event.target.value })} /></label>
        </fieldset>
      </details>
      {error && !held && <p id="position-error" role="alert" className="inline-message error">{error}</p>}
      <button id="analyze" className="primary-button" type="button" aria-controls="results" aria-keyshortcuts="Alt+A"
        hidden={focused && !result?.running} disabled={held || editing || incomplete} onClick={result?.running ? search.stop : analyze}>
        <Icon name={result?.running ? 'stop' : 'search'} />
        {result?.running ? 'Stop search' : 'Analyze position'}
      </button>
      {result && (
        <>
          <div id="engine-status" tabIndex={-1} role="status">
            <span>Stockfish 19 · {result.status}</span>
            {result.lines.length > 0 && <span>Depth {result.lines[0].info.depth}</span>}
          </div>
          {result.error && <p role="alert" className="inline-message error">{result.error}</p>}
        </>
      )}
    </section>
  )
}
