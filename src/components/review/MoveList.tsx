import { memo, useEffect, useMemo, useRef } from 'react'
import type { ReviewedPly } from '../../review/analyze-game'
import type { RecordedMove } from '../../types'
import { ClassIcon } from '../../review/class-icons'
import { CLASS_LABEL, type MoveClass } from '../../review/classify'

export type BranchMove = RecordedMove & {
  id: string
  parent: string | null
  fork: number
  ply: number
  label?: MoveClass
  bestWin?: number
  playedWin?: number
  error?: string
  evaluating?: boolean
}

export const MoveList = memo(function MoveList({ plies, variations, activeBranch, ply, selectMove, active }: {
  plies: ReviewedPly[]
  variations: Map<string, BranchMove[]>
  activeBranch: string | null
  ply: number
  selectMove: (position: number, branch?: string | null) => void
  active: boolean
}) {
  const moveList = useRef<HTMLDivElement>(null)
  const exploring = Boolean(activeBranch)
  const pairedMoves = useMemo(() => {
    const rows = new Map<number, { w?: ReviewedPly; b?: ReviewedPly }>()
    for (const entry of plies) {
      const number = entry.move.moveNumber
      const row = rows.get(number) ?? {}
      row[entry.move.color] = entry
      rows.set(number, row)
    }
    return [...rows]
  }, [plies])
  useEffect(() => {
    if (!active) return
    const list = moveList.current
    const current = list?.querySelector<HTMLButtonElement>('[aria-current="step"]')
    if (!list || !current) return
    const viewport = list.getBoundingClientRect()
    const move = current.getBoundingClientRect()
    if (move.top < viewport.top) list.scrollTop += move.top - viewport.top
    else if (move.bottom > viewport.bottom) list.scrollTop += move.bottom - viewport.bottom
  }, [ply, activeBranch, active])

  function renderBranches(parent: string, nested = false): React.ReactNode {
    const moves = variations.get(parent)
    if (!moves) return null
    return (
      <ul className={nested ? `review-branch-children${moves.length > 1 ? ' has-fork' : ''}` : 'review-branches'}>
        {moves.map(move => (
          <li key={move.id}>
            <button type="button" className="review-branch-move"
              aria-current={activeBranch === move.id ? 'step' : undefined}
              onClick={() => selectMove(move.ply, move.id)}>
              <span className="review-branch-number">{move.moveNumber}{move.color === 'w' ? '.' : '…'}</span>
              <span>{move.san}</span>
              {move.label ? <ClassIcon label={move.label} size={14} /> : null}
            </button>
            {renderBranches(move.id, true)}
          </li>
        ))}
      </ul>
    )
  }

  return (
    <div className="review-moves-paired" ref={moveList} role="group" aria-label="Game move list">
      <button type="button" className={ply === 0 ? 'review-start active' : 'review-start'}
        aria-current={ply === 0 ? 'step' : undefined} onClick={() => selectMove(0)}>Start</button>
      {renderBranches('game:0')}
      {pairedMoves.map(([moveNumber, { w: white, b: black }]) => {
        const renderMove = (side: 'white' | 'black', entry?: ReviewedPly) => entry ? (
          <button
            key={entry.ply}
            type="button"
            className={`paired-move paired-move-${side}${!exploring && ply === entry.ply ? ' active' : ''}`}
            aria-current={!exploring && ply === entry.ply ? 'step' : undefined}
            onClick={() => selectMove(entry.ply)}
            title={CLASS_LABEL[entry.label]}
          >
            <span>{entry.move.san}</span>
            <ClassIcon label={entry.label} size={14} />
          </button>
        ) : <span className={`paired-move paired-move-${side} empty`} aria-hidden="true" />
        return (
          <div className="paired-move-row" key={moveNumber}>
            <span className="paired-move-number">{moveNumber}.</span>
            {renderMove('white', white)}
            {white ? renderBranches(`game:${white.ply}`) : null}
            {renderMove('black', black)}
            {black ? renderBranches(`game:${black.ply}`) : null}
          </div>
        )
      })}
    </div>
  )
})
