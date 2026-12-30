'use client'

import { memo, useEffect, useMemo, useRef, useState, type PointerEvent, type CSSProperties } from 'react'
import './board.css'
import './board-settings.css'
import { boardStyle, pieceSource } from '../board-preferences'
import { playChessSound } from '../chess-sound'
import { useBoardPreferences } from './BoardPreferences'
import { boardArrowPath, squareCenter } from '../arrow'
import { fromPlacement, indexOfSquare, pieceName, squareAt } from '../position'
import { CLASS_COLOR, ClassIcon } from '../review/class-icons'
import { CLASS_LABEL, type MoveClass } from '../review/classify'
import type { GameRecord } from '../types'

export const ChessBoard = memo(function ChessBoard({
  fen,
  orientation = 'white',
  lastMove,
  reviewGame,
  reviewPly = 0,
  moveClass,
  bestArrow,
  evalPercent,
  evalLabel,
  onSquareClick,
  onMove,
  canDrag,
  selected,
  targets,
  position = false,
  editing = false,
  uncertain,
  unknown,
  checked,
  navigateHistory = false,
  onDragStart,
}: {
  fen: string
  orientation?: 'white' | 'black'
  lastMove?: { from: string; to: string; san: string } | null
  reviewGame?: GameRecord
  reviewPly?: number
  moveClass?: MoveClass
  bestArrow?: { from: string; to: string } | null
  evalPercent?: number
  evalLabel?: string
  onMove?: (from: string, to: string) => void
  canDrag?: (square: string) => boolean
  onSquareClick?: (square: string) => void
  selected?: string | null
  targets?: string[]
  position?: boolean
  editing?: boolean
  uncertain?: ReadonlySet<number>
  unknown?: ReadonlySet<number>
  checked?: string
  navigateHistory?: boolean
  onDragStart?: (square: string) => void
}) {
  const preferences = useBoardPreferences()
  const [focused, setFocused] = useState<string>()
  const cursor = focused ? displaySquareIndex(focused, orientation) : 0
  const previousPosition = useRef({ game: reviewGame, fen, ply: reviewPly })
  const lastSan = lastMove?.san
  useEffect(() => {
    const previous = previousPosition.current
    previousPosition.current = { game: reviewGame, fen, ply: reviewPly }
    if (!preferences.sounds || !reviewGame || previous.game !== reviewGame || previous.fen === fen) return
    playChessSound(reviewPly >= previous.ply ? lastSan : undefined)
  }, [fen, lastSan, preferences.sounds, reviewGame, reviewPly])

  const pieces = preferences.pieces
  const highlightedMove = preferences.highlights ? lastMove : null
  const badgeIndex = highlightedMove && moveClass ? displaySquareIndex(highlightedMove.to, orientation) : null
  const placement = fen.split(' ')[0]
  const squares = useMemo(() => {
    const list = fromPlacement(placement).map((piece, index) => ({
      index, piece, square: squareAt(index), dark: (index + Math.floor(index / 8)) % 2 === 1,
    }))
    return orientation === 'white' ? list : list.reverse()
  }, [placement, orientation])

  const arrow = bestArrow ? arrowPath(bestArrow.from, bestArrow.to, orientation) : null

  const drag = useRef<{ square: string; piece: string; id: number; x: number; y: number; active: boolean } | null>(null)
  const ghost = useRef<HTMLImageElement>(null)
  const [dragSource, setDragSource] = useState<string | null>(null)
  const suppressClick = useRef(false)

  // Keep the board stable while the engine updates just the score and arrow.
  // Events bubble to the board so the handlers always use the latest position.
  const interactive = Boolean(onSquareClick)
  const cells = useMemo(() => squares.map(({ square, piece, dark, index }, displayed) => {
    const flagged = uncertain?.has(index)
    const missing = unknown?.has(index)
    const inCheck = checked === square
    const isSelected = selected === square
    const isTarget = preferences.legalMoves && targets?.includes(square)
    const isLast = highlightedMove?.from === square || highlightedMove?.to === square
    const classification = highlightedMove?.to === square ? moveClass : undefined
    return (
      <button
        key={square}
        type="button"
        className={[
          'square',
          flagged && 'uncertain',
          inCheck && 'check-square',
          dark ? 'dark' : 'light',
          isSelected && 'selected-square',
          isTarget && 'legal-target',
          isLast && 'last-move',
          isLast && moveClass && 'classified-move',
          dragSource === square && 'drag-origin',
        ].filter(Boolean).join(' ')}
        data-square={square}
        data-piece={piece}
        tabIndex={cursor === displayed ? 0 : -1}
        onFocus={() => setFocused(square)}
        aria-disabled={!interactive}
        aria-label={[square, missing ? 'unknown' : pieceName(piece), classification && CLASS_LABEL[classification], flagged && 'needs review', inCheck && 'in check', isTarget && 'legal destination'].filter(Boolean).join(', ')}
      >
        {preferences.coordinates && (square[0] === (orientation === 'white' ? 'a' : 'h')) ? <span className="board-coordinate rank-coordinate" aria-hidden="true" data-coordinate={square[1]} /> : null}
        {preferences.coordinates && (square[1] === (orientation === 'white' ? '1' : '8')) ? <span className="board-coordinate file-coordinate" aria-hidden="true" data-coordinate={square[0]} /> : null}
        {missing ? <span className="unknown-square" aria-hidden="true">?</span> : piece ? (
          <img
            src={pieceSource(piece, pieces)}
            alt=""
            draggable={false}
          />
        ) : null}
      </button>
    )
  }), [squares, uncertain, unknown, checked, selected, preferences, targets, highlightedMove, moveClass,
    dragSource, cursor, interactive, orientation, pieces])

  function movePointer(event: PointerEvent<HTMLDivElement>) {
    const current = drag.current
    if (!current || current.id !== event.pointerId || !ghost.current) return
    if (!current.active && Math.hypot(event.clientX - current.x, event.clientY - current.y) < 6) return
    if (!current.active) {
      current.active = true
      event.currentTarget.setPointerCapture(event.pointerId)
      setDragSource(current.square)
      onDragStart?.(current.square)
      ghost.current.src = pieceSource(current.piece, pieces)
      ghost.current.style.width = `${event.currentTarget.clientWidth / 8}px`
    }
    ghost.current.style.transform = `translate(${event.clientX}px, ${event.clientY}px) translate(-50%, -50%)`
  }

  function endPointer(event: PointerEvent<HTMLDivElement>, dropped: boolean) {
    const current = drag.current
    if (!current || current.id !== event.pointerId) return
    drag.current = null
    setDragSource(null)
    if (!current.active) return
    suppressClick.current = true
    if (!dropped) return
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-square]')
    if (target?.dataset.square && event.currentTarget.contains(target) && target.dataset.square !== current.square) {
      onMove?.(current.square, target.dataset.square)
    }
  }

  return (
    <div className={`board-frame${preferences.theme === 'bettertile' ? '' : ' image-board'}`} data-pieces={pieces} style={{
      ...boardStyle(preferences.theme),
      '--classification-color': moveClass ? CLASS_COLOR[moveClass] : undefined,
    } as CSSProperties}>
      {evalPercent !== undefined ? (
        <div className="eval-bar" role="img" aria-label={evalLabel ? `Evaluation ${evalLabel}` : 'No evaluation yet'}>
          <div className="eval-bar-black" style={{ height: `${(1 - evalPercent) * 100}%` }} />
          <div className="eval-bar-white" style={{ height: `${evalPercent * 100}%` }} />
          {evalLabel ? <span className={evalPercent >= 0.5 ? 'eval-label white-ahead' : 'eval-label black-ahead'}>{evalLabel.replace(/^[+-]/, '')}</span> : null}
        </div>
      ) : null}
      <div className="board-surface">
        <div
          id={position ? 'chessboard' : undefined}
          className={`chessboard ${onMove ? 'playable' : ''} ${editing ? 'editing' : ''}`}
          onKeyDown={event => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
            if (!interactive && navigateHistory && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) return
            const offsets: Record<string, number> = { ArrowUp: -8, ArrowDown: 8, ArrowLeft: -1, ArrowRight: 1 }
            const offset = offsets[event.key]
            if (!offset) return
            event.preventDefault()
            const next = cursor + offset
            if (next < 0 || next > 63 || (Math.abs(offset) === 1 && (cursor >> 3) !== (next >> 3))) return
            event.currentTarget.querySelectorAll('button')[next]?.focus()
          }}
          role="group"
          aria-label="Chessboard"
          onPointerDown={event => {
            suppressClick.current = false
            if (!event.isPrimary || event.button !== 0 || !onMove) return
            const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-square]')
            const { square, piece } = button?.dataset ?? {}
            if (!square || !piece || !canDrag?.(square)) return
            drag.current = { square, piece, id: event.pointerId, x: event.clientX, y: event.clientY, active: false }
          }}
          onClick={event => {
            const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button[data-square]')
            const square = button?.dataset.square
            if (square && (!event.detail || !suppressClick.current)) onSquareClick?.(square)
            suppressClick.current = false
          }}
          onPointerMove={movePointer}
          onPointerUp={event => endPointer(event, true)}
          onPointerCancel={event => endPointer(event, false)}
          onLostPointerCapture={event => { if (event.target === event.currentTarget) endPointer(event, false) }}
          onPointerLeave={event => {
            if (!drag.current?.active) endPointer(event, false)
          }}
        >
          {cells}
        </div>
        <img ref={ghost} className="piece-ghost" alt="" hidden={!dragSource} />
        {arrow ? (
          <svg className="move-arrow review-arrow" viewBox="0 0 800 800" aria-hidden="true">
            <path d={arrow} />
          </svg>
        ) : null}
        {badgeIndex !== null && moveClass ? (
          <span className="board-move-class" aria-hidden="true" style={{
            '--badge-x': `${(badgeIndex % 8 + 1) * 12.5}%`,
            '--badge-y': `${Math.floor(badgeIndex / 8) * 12.5}%`,
          } as CSSProperties}>
            <ClassIcon label={moveClass} size={24} />
          </span>
        ) : null}
      </div>
    </div>
  )
})

function displaySquareIndex(square: string, orientation: 'white' | 'black') {
  const index = indexOfSquare(square)
  return orientation === 'black' ? 63 - index : index
}

function arrowPath(from: string, to: string, orientation: 'white' | 'black') {
  return boardArrowPath(squareCenter(displaySquareIndex(from, orientation)), squareCenter(displaySquareIndex(to, orientation)))
}
