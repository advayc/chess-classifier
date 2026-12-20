'use client'

import { useState } from 'react'
import { boardArrowPath } from '../../arrow'
import type { Pieces } from './diagram-pieces'
import { Arrow } from './Marks'
import styles from './ReviewDemo.module.css'

type Move = {
  san: string
  label: string
  note: string
  chance: number
  shifts: [number, number][]
}

function center(square: number) {
  return { x: (square % 8) * 100 + 50, y: Math.floor(square / 8) * 100 + 50 }
}

function notation(ply: number, san: string) {
  return ply ? `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '…'} ${san}` : 'Starting position'
}

function MoveArrow({ from, to }: { from: number, to: number }) {
  const start = center(from)
  const end = center(to)
  const path = boardArrowPath(start, end)
  const dx = start.x - end.x
  const dy = start.y - end.y
  // Stop the arrow at the edge of the piece. Keep knight bends aligned with the squares.
  const offset = dx && dy && Math.abs(dx) !== Math.abs(dy) ? 0 : 28 / Math.hypot(dx, dy)
  return path && (
    <svg viewBox="0 0 800 800">
      <path d={path} transform={`translate(${dx * offset} ${dy * offset})`} />
    </svg>
  )
}

function Board({ start, moves, ply }: { start: Pieces, moves: Move[], ply: number }) {
  const pieces = start.slice()
  for (const move of moves.slice(1, ply + 1)) {
    for (const [from, to] of move.shifts) {
      pieces[to] = pieces[from]
      pieces[from] = null
    }
  }

  const [last] = moves[ply].shifts

  return (
    <div className={styles.board} aria-hidden="true">
      {pieces.map((_, i) => (
        <div key={i} data-light={(i + Math.floor(i / 8)) % 2 === 0}
          className={last?.includes(i) ? styles.highlight : undefined}>
          {i % 8 === 0 && 8 - i / 8}
          {i >= 56 && <span>{'abcdefgh'[i % 8]}</span>}
        </div>
      ))}
      {last && <MoveArrow from={last[0]} to={last[1]} />}
      {pieces.map((piece, i) => piece && (
        <img key={piece.id} alt="" src={piece.src} width="96" height="96" loading="lazy" draggable="false"
          style={{ transform: `translate(${i % 8 * 100}%, ${Math.floor(i / 8) * 100}%)` }} />
      ))}
    </div>
  )
}

function Evaluation({ moves, ply, select }: { moves: Move[], ply: number, select: (ply: number) => void }) {
  const x = (index: number) => index * 100 / (moves.length - 1)
  const y = (chance: number) => 95 - chance * .9
  const points = moves.map((move, index) => `${x(index)},${y(move.chance)}`).join(' ')
  const { chance, san } = moves[ply]

  return (
    <div className={styles.evaluation}>
      <div className={styles.legend}>
        <span>White win chance <strong>{Math.round(chance)}%</strong></span>
        <span>Stockfish 19</span>
      </div>
      <div className={styles.graph}>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <polygon points={`0,50 ${points} 100,50`} fill="currentColor" fillOpacity=".14" />
          <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
        <span className={styles.cursor} style={{ left: `${x(ply)}%` }}>
          <span style={{ top: `${y(chance)}%` }} />
        </span>
        <input type="range" min={0} max={moves.length - 1} value={ply} aria-label="Game evaluation"
          aria-valuetext={`${notation(ply, san)}, ${Math.round(chance)}% estimated win chance for White`}
          onChange={event => select(event.currentTarget.valueAsNumber)} />
      </div>
    </div>
  )
}

export function Replay({ start, moves }: { start: Pieces, moves: Move[] }) {
  const [ply, select] = useState(moves.length - 3)
  const active = moves[ply]
  const first = Math.max(0, Math.min(ply - 2, moves.length - 5))

  return (
    <div className={styles.wrapper}>
      <figure className={styles.replay}>
        <figcaption className={styles.heading}>
          <strong>The Opera Game</strong>
          <a href="/review?example=opera">Open in review <Arrow diagonal /></a>
          <span>Morphy vs. Brunswick &amp; Isouard, Paris 1858</span>
        </figcaption>
        <Board start={start} moves={moves} ply={ply} />
        <div className={styles.annotation} aria-live="polite" aria-atomic="true">
          <div>
            <strong>{notation(ply, active.san)}</strong>
            {active.label && <span>{active.label}</span>}
          </div>
          <p>{active.note}</p>
        </div>
        <Evaluation moves={moves} ply={ply} select={select} />
        <div className={styles.moves} role="group" aria-label="Game moves"
          onKeyDown={event => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
            event.preventDefault()
            const next = ply + (event.key === 'ArrowLeft' ? -1 : 1)
            if (!moves[next]) return
            // Adjacent moves are already visible and keyed by ply. Move focus
            // now so a later frame can't steal it from the next control.
            event.currentTarget.querySelector<HTMLButtonElement>(`[data-ply="${next}"]`)?.focus()
            select(next)
          }}>
          <button type="button" aria-label="Previous move" disabled={!ply} onClick={() => select(ply - 1)}>
            <Arrow />
          </button>
          {moves.slice(first, first + 5).map(({ san }, i) => (
            <button type="button" key={first + i} data-ply={first + i} aria-pressed={ply === first + i}
              title={notation(first + i, san)} onClick={() => select(first + i)}>{san}</button>
          ))}
          <button type="button" aria-label="Next move" disabled={ply === moves.length - 1} onClick={() => select(ply + 1)}>
            <Arrow />
          </button>
        </div>
      </figure>
    </div>
  )
}
