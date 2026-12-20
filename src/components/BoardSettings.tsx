'use client'

import { useEffect, useRef, useState } from 'react'
import { BOARDS, COMMON_BOARDS, COMMON_PIECES, PIECE_SETS, PRESETS, pickerItems, boardImage, pieceSource } from '../board-preferences'
import { useBoardPreferences, useChangeBoardPreferences } from './BoardPreferences'
import { Icon } from './Icon'

export function BoardSettings({ position = false }: { position?: boolean }) {
  const details = useRef<HTMLDetailsElement>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const panel = details.current
    if (!open || !panel) return
    panel.querySelector('.board-settings-panel')?.scrollIntoView({ block: 'nearest' })
    const outside = (event: Event) => {
      if (!panel.contains(event.target as Node)) panel.open = false
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      panel.open = false
      panel.querySelector('summary')?.focus()
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  return (
    <details ref={details} className="board-settings" id={position ? 'board-settings' : undefined}
      onToggle={event => setOpen(event.currentTarget.open)}>
      <summary className="icon-button" title="Board settings" aria-label="Board settings">
        <Icon name="gear" />
      </summary>
      {open && <SettingsPanel position={position} />}
    </details>
  )
}

function SettingsPanel({ position }: { position: boolean }) {
  const preferences = useBoardPreferences()
  const setPreferences = useChangeBoardPreferences()
  const { pieces, theme } = preferences
  const [allBoards, setAllBoards] = useState(false)
  const [allPieces, setAllPieces] = useState(false)
  return (
    <div className="board-settings-panel">
      <h3>Board settings</h3>
      <p>Presets</p>
      <div className="theme-grid preset-grid" role="group" aria-label="Board presets">
        {PRESETS.map(preset => (
          <ThemeChoice key={preset.name} {...preset} selected={theme === preset.board && pieces === preset.pieces}
            onChoose={() => setPreferences({ ...preferences, theme: preset.board, pieces: preset.pieces })} />
        ))}
      </div>
      <p>Board</p>
      <div className="theme-grid" role="group" aria-label="Board theme">
        {pickerItems(BOARDS, COMMON_BOARDS, theme, allBoards).map(board => (
          <ThemeChoice key={board.id} name={board.name} board={board.id} pieces={pieces} selected={theme === board.id}
            onChoose={() => setPreferences({ ...preferences, theme: board.id })} />
        ))}
      </div>
      <button type="button" className="theme-more" aria-expanded={allBoards} onClick={() => setAllBoards(!allBoards)}>
        {allBoards ? 'Show fewer boards' : 'Show all boards'}
      </button>
      <p>Pieces</p>
      <div className="theme-grid" id={position ? 'piece-grid' : undefined} role="group" aria-label="Piece set">
        {pickerItems(PIECE_SETS, COMMON_PIECES, pieces, allPieces).map(set => (
          <ThemeChoice key={set.id} name={set.name} board={theme} pieces={set.id} selected={pieces === set.id}
            onChoose={() => setPreferences({ ...preferences, pieces: set.id })} />
        ))}
      </div>
      <button type="button" className="theme-more" id={position ? 'more-pieces' : undefined}
        aria-expanded={allPieces} onClick={() => setAllPieces(!allPieces)}>
        {allPieces ? 'Show fewer piece sets' : 'Show all piece sets'}
      </button>
      <div className="board-options">
        {([['coordinates', 'Show coordinates'], ['highlights', 'Highlight last move'], ['legalMoves', 'Show legal moves'], ['sounds', 'Play move sounds']] as const).map(([key, label]) => (
          <label key={key}><span>{label}</span><input type="checkbox" checked={preferences[key]} onChange={event => setPreferences({ ...preferences, [key]: event.target.checked })} /></label>
        ))}
      </div>
    </div>
  )
}

function ThemeChoice({ name, board, pieces, selected, onChoose }: {
  name: string
  board: string
  pieces: string
  selected: boolean
  onChoose: () => void
}) {
  return (
    <button type="button" className="theme-choice" aria-pressed={selected} onClick={onChoose}>
      <span className="theme-preview" style={{ backgroundImage: `url('${boardImage(board, true)}')` }} aria-hidden="true">
        <img src={pieceSource('N', pieces)} alt="" loading="lazy" />
        <img src={pieceSource('k', pieces)} alt="" loading="lazy" />
      </span>
      <span>{name}</span>
    </button>
  )
}
