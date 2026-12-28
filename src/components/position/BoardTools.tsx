import { useEffect, useLayoutEffect, useRef } from 'react'
import { pieceSource } from '../../board-preferences'
import { pieceName } from '../../position'
import type { Move } from '../../types'
import { useBoardPreferences } from '../BoardPreferences'
import { Icon, IconButton } from '../Icon'
import type { History } from './position-state'

export function Palette({ selected, choose, flipped }: { selected: string; choose: (piece: string) => void; flipped: boolean }) {
  const { pieces } = useBoardPreferences()
  const tray = useRef<HTMLDivElement>(null)
  useEffect(() => { tray.current?.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus() }, [])
  return (
    <div className="editor" id="editor" ref={tray} role="group" aria-label="Place pieces">
      {[...(flipped ? 'KQRBNPkqrbnp' : 'kqrbnpKQRBNP'), ''].map(piece => {
        const number = 'kqrbnp'.indexOf(piece.toLowerCase()) + 1
        const key = piece === piece.toUpperCase() ? String(number) : `⇧${number}`
        const label = piece ? `${pieceName(piece)} (${key})` : 'Erase piece (E)'
        return (
          <button type="button" key={piece} title={label} aria-label={label} className="piece-choice"
            aria-pressed={selected === piece} onClick={() => choose(piece)}>
            {piece ? <img src={pieceSource(piece, pieces)} alt="" /> : <Icon name="erase" />}
            <span className="piece-shortcut">{piece ? key : 'E'}</span>
          </button>
        )
      })}
    </div>
  )
}

export function Promotion({ moves, choose }: { moves: Move[]; choose: (move?: Move) => void }) {
  const { pieces } = useBoardPreferences()
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const dialog = ref.current!
    if (moves.length) dialog.showModal()
    else dialog.close()
    return () => dialog.close()
  }, [moves])
  return (
    <dialog ref={ref} id="promotion" aria-labelledby="promotion-title" onCancel={() => choose()}>
      <h2 id="promotion-title">Promote pawn</h2>
      <div id="promotion-pieces">
        {moves.map(move => {
          const piece = move.color === 'w' ? move.promotion!.toUpperCase() : move.promotion!
          return (
            <button type="button" key={piece} className="piece-choice" aria-label={`Promote to ${pieceName(piece).toLowerCase()}`}
              onClick={() => choose(move)}>
              <img src={pieceSource(piece, pieces)} alt="" />
            </button>
          )
        })}
      </div>
      <button type="button" className="text-button" onClick={() => choose()}>Cancel</button>
    </dialog>
  )
}

export function MoveHistory({ game, navigate, hidden }: {
  game?: History; navigate: (ply: number) => void; hidden: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const ply = game?.ply ?? 0
  useEffect(() => {
    const list = ref.current
    const selected = list?.querySelector<HTMLButtonElement>('[aria-current=step]')
    if (!list || !selected) return
    if (selected.offsetTop < list.scrollTop) list.scrollTop = selected.offsetTop
    else if (selected.offsetTop + selected.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = selected.offsetTop + selected.offsetHeight - list.clientHeight
    }
  }, [ply, hidden])

  if (hidden || !game?.moves.length) return <section id="game-history" className="panel game-history" hidden />

  function button(label: string, to: number) {
    return (
      <button type="button" className="history-move" data-ply={to} aria-current={ply === to ? 'step' : undefined}
        onClick={() => navigate(to)}>{label}</button>
    )
  }
  return (
    <section id="game-history" className="panel game-history" aria-labelledby="history-label">
      <div className="history-heading">
        <h2 id="history-label">{game.title || 'Played moves'}</h2>
        <div className="line-controls">
          <IconButton id="history-previous" label="Previous game position" name="chevron-left" aria-keyshortcuts="ArrowLeft"
            disabled={!ply} onClick={() => navigate(ply - 1)} />
          <IconButton id="history-next" label="Next game position" name="chevron-right" aria-keyshortcuts="ArrowRight"
            disabled={ply === game.moves.length} onClick={() => navigate(ply + 1)} />
        </div>
      </div>
      <div className="history-moves" id="history-moves" ref={ref} role="group" aria-labelledby="history-label">
        {button('Start', 0)}
        {game.moves.map((move, i) => (
          <span key={i}>{move.color === 'w' || !i ? <small>{move.moveNumber}{move.color === 'w' ? '.' : '…'}</small> : null}
            {button(move.san, i + 1)}
          </span>
        ))}
        {game.result && game.result !== '*' && <span>{game.result}</span>}
      </div>
    </section>
  )
}

export function KeyboardHelp() {
  return (
    <details className="keyboard-help">
      <summary>Keyboard shortcuts</summary>
      <p><kbd>Alt B</kbd> Focus board · <kbd>Alt F</kbd> Flip · <kbd>Alt E</kbd> Edit · <kbd>Alt A</kbd> Analyze</p>
      <p>Use the arrow keys to move between squares. Outside the board, ← and → step through moves. Hold Alt to follow an engine line.</p>
      <p>While editing, use the arrows to select a square. Choose a piece with K, Q, R, B, N, P or 1–6. Hold Shift for Black. Press E to erase.</p>
    </details>
  )
}
