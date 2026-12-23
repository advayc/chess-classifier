'use client'

import { memo, useMemo, useState } from 'react'
import { playChessSound } from '../../chess-sound'
import { fromFen, indexOfSquare, pieceName, squareAt, toFen, validatePosition } from '../../position'
import { scoreToWhiteWin } from '../../review/win-prob'
import type { Move, Position } from '../../types'
import { useBoardPreferences } from '../BoardPreferences'
import { BoardSettings } from '../BoardSettings'
import { ChessBoard } from '../ChessBoard'
import { KeyboardHelp, MoveHistory, Palette, Promotion } from './BoardTools'
import { Icon, IconButton } from '../Icon'
import { CropEditor } from './CropEditor'
import { PhotoCorners } from './PhotoCorners'
import { DetectionOverlay } from './Detection'
import { PositionControls } from './PositionControls'
import { OpeningResults, PositionResults, resultScore } from './PositionResults'
import { PositionSources } from './PositionSources'
import {
  atMove, branch, correctOrientation, editPosition, editSquares, initialBoard, opposite, playMove, readBoard, type BoardState,
} from './position-state'
import { useBoardShortcuts } from './useBoardShortcuts'
import { usePositionEngine } from './usePositionEngine'
import { usePositionFiles } from './usePositionFiles'
import { useScanner } from './useScanner'
import './position.css'

const headings = {
  start: 'Starting position', screenshot: 'Review position', fen: 'FEN position',
  manual: 'Set up position', game: 'Game position', play: 'Analysis board',
}
const Detection = memo(DetectionOverlay)

export function PositionApp({ active }: { active: boolean }) {
  const [board, setBoard] = useState(initialBoard)
  const [editing, setEditing] = useState(false)
  const [setupOpen, setSetupOpen] = useState(true)
  const [palette, setPalette] = useState('P')
  const [selected, select] = useState<string | null>(null)
  const [promotion, setPromotion] = useState<Move[]>([])
  const [error, setError] = useState<string>()
  const { sounds } = useBoardPreferences()
  const { position, origin, orientation, uncertain, unknown, game } = board
  const current = useMemo(() => unknown?.size ? undefined : validatePosition(position), [position, unknown])
  const legal = useMemo(() => current?.chess?.moves({ verbose: true }) ?? [], [current])
  const search = usePositionEngine(active)
  const scan = useScanner(() => {
    setEditing(false)
    select(null)
    if (search.result?.running) search.stop()
  }, (result, previous, example) => {
    const next = readBoard(board, result, previous, example)
    commit(next)
    return next.orientation
  })
  const files = usePositionFiles(active, scan, record => replace(atMove({ ...record, ply: 0 }, 0, 'white')))
  const held = scan.held || files.loading
  const busy = Boolean(scan.progress || scan.cropping || files.loading)
  const analysis = held ? undefined : search.result
  const focused = Boolean(analysis && !setupOpen && (analysis.running || analysis.lines.length))
  const line = analysis?.lines[analysis.selected]?.moves
  const ply = analysis?.ply ?? 0
  const preview = line?.[ply - 1]
  const lastMove = preview ?? (game && game.moves[game.ply - 1])
  const score = analysis?.lines[0]?.info
  const valid = Boolean(current?.fen)
  const correcting = origin === 'screenshot'
  const arrange = correcting || origin === 'manual' || origin === 'fen'
  const interactive = active && !held && !preview && (valid || editing || arrange)

  function commit(next: BoardState, edit = false) {
    files.cancelExample()
    search.clear()
    setBoard(next)
    setEditing(edit)
    setError(undefined)
    setPromotion([])
    select(null)
  }

  function replace(next: BoardState, edit = false) {
    scan.dismiss()
    commit(next, edit)
  }

  function reset(empty = false) {
    if (empty) replace({ ...initialBoard(), origin: 'manual', position: fromFen('8/8/8/8/8/8/8/8 w - - 0 1') }, true)
    else replace(initialBoard())
  }

  function remove() {
    if (scan.replacing) scan.dismiss(true)
    else if (correcting) reset()
    else {
      scan.dismiss()
      if (game?.review) setBoard({ ...board, game: { ...game, review: undefined } })
    }
    requestAnimationFrame(() => (document.getElementById('replace-button') ?? document.getElementById('dropzone'))?.focus())
  }

  function cancelCrop(message?: string) {
    scan.cancelCrop()
    if (message) scan.setError(message)
    requestAnimationFrame(() => document.getElementById('crop-button')?.focus())
  }

  function navigate(to: number) {
    if (game && !held && to >= 0 && to <= game.moves.length) commit(atMove(game, to, orientation))
  }

  function analyze(next = board, deep = false) {
    files.cancelExample()
    select(null)
    const problem = search.start(next, deep)
    setError(problem)
    if (!problem) {
      setSetupOpen(false)
      requestAnimationFrame(() => {
        const title = document.getElementById('results-heading') ?? document.getElementById('engine-status')
        title?.focus({ preventScroll: true })
        if (window.innerWidth <= 896) document.getElementById('board-heading')?.scrollIntoView({ block: 'start' })
      })
    }
  }

  function usePreview() {
    if (!line || !ply || analysis?.running) return
    const next = branch(board, line.slice(0, ply))
    commit(next)
    analyze(next)
  }

  function play(move: Move) {
    if (sounds) playChessSound(move.san)
    commit(playMove(board, move))
  }

  function movePiece(from: string, to: string, dragged = true) {
    const options = editing ? [] : legal.filter(move => move.from === from && move.to === to)
    if (options.length > 1) setPromotion(options)
    else if (options.length) play(options[0])
    else if (dragged && (editing || arrange)) {
      commit(editSquares(board, { [from]: '', [to]: position.squares[indexOfSquare(from)] }), editing)
    } else select(null)
  }

  function clickSquare(square: string) {
    if (editing) commit(editSquares(board, { [square]: palette }), true)
    else if (unknown?.has(indexOfSquare(square))) commit(board, true)
    else if (selected && legal.some(move => move.from === selected && move.to === square)) movePiece(selected, square, false)
    else select(square !== selected && legal.some(move => move.from === square) ? square : null)
  }

  useBoardShortcuts({ active, held, editing, choose: setPalette, game, preview: focused || Boolean(preview), navigate })
  const checked = !preview && current?.chess?.isCheck() ? squareAt(position.squares.indexOf(position.turn === 'w' ? 'K' : 'k')) : undefined
  const aligning = scan.cropping && scan.photo
  const title = focused ? (preview ? 'Line preview' : 'Engine analysis') : aligning ? 'Align board corners' : scan.cropping ? 'Crop image' : scan.replacing ? 'Previous position' : headings[origin]
  const subtitle = focused ? '' : aligning ? 'Drag each handle to the matching corner of the playing area. Use the arrow keys for fine adjustments.' :
    scan.cropping ? 'Fit the crop to the four edges of the board.' :
    scan.progress ? 'Reading your image…' : scan.replacing ? 'Dismiss the failed scan to keep this board.' :
      editing ? 'Select a piece, then place it on the board.' :
        correcting ? 'Compare the pieces with your image.' : ''
  const source = scan.source
  const accepted = scan.accepted

  return (
    <div className="position-page">
      <div className="workspace position-workspace" data-analysis={focused}>
        <div className="analysis-rail">
          {focused && (
            <div className="workspace-intro analysis-intro">
              <h2>Position analysis<span>.</span></h2>
              <div className="analysis-return">
                <button type="button" className="text-button" onClick={() => {
                  setSetupOpen(true)
                  requestAnimationFrame(() => document.getElementById(`tab-${files.tab}`)?.focus())
                }}>← Back to setup</button>
                <span>{position.turn === 'w' ? 'White' : 'Black'} to move</span>
              </div>
            </div>
          )}
          <PositionSources hidden={focused} scan={scan} files={files} fen={held ? undefined : current?.fen}
            linked={Boolean(correcting || game?.review)} preview={Boolean(preview)} variation={Boolean(game?.ply)}
            onRemove={remove} reset={reset} load={next => replace({ position: next, origin: 'fen', orientation: 'white' })} />
          <MoveHistory game={game} navigate={navigate} hidden={held || editing || focused} />
          <PositionControls focused={focused} position={position} screenshot={correcting} held={held} editing={editing} search={search}
            error={error} incomplete={Boolean(unknown?.size)} analyze={() => analyze()} update={(fields: Partial<Position>) => commit(editPosition(board, fields), editing)} />
          {!held && <PositionResults search={search} deeper={() => analyze(board, true)} />}
        </div>

        <section className="board-panel" aria-labelledby="board-heading">
          <div className="board-heading-row">
            <div>
              <h2 id="board-heading">{title}</h2>
              {subtitle && <p className="board-subtitle">{subtitle}</p>}
            </div>
            <div className="board-actions" hidden={scan.cropping}>
              <IconButton id="reset-position" label="Reset to starting position" name="retry" disabled={busy} onClick={() => reset()} />
              <IconButton id="flip-board" label="Flip view" name="flip" disabled={held} aria-keyshortcuts="Alt+F"
                onClick={() => setBoard({ ...board, orientation: opposite(orientation) })} />
              <button type="button" id="edit-board" className="small-button" aria-keyshortcuts="Alt+E" aria-pressed={editing}
                disabled={held} onClick={() => commit(board, !editing)}>
                <Icon name="edit" />{editing ? 'Done editing' : 'Edit board'}
              </button>
              <BoardSettings position />
            </div>
          </div>

          <div className="board-content">
            {scan.cropping && source ? (
              source.photo ? <PhotoCorners key={source.url} url={source.url} previous={source.photoCorners}
                onScan={scan.submitCorners} onCancel={() => cancelCrop()} onError={cancelCrop} /> :
              <CropEditor url={source.url} previous={source.crop} onScan={scan.submitCrop}
                onCancel={() => cancelCrop()} onError={cancelCrop} />
            ) : (
              <>
                <ChessBoard position orientation={orientation} fen={preview?.fen ?? toFen(position)}
                  evalPercent={score && analysis ? scoreToWhiteWin(score.type, score.score * (analysis.turn === 'w' ? 1 : -1)) : .5}
                  evalLabel={score && analysis ? resultScore(score, analysis.turn) : undefined}
                  lastMove={lastMove} bestArrow={line?.[ply]} selected={selected} checked={checked}
                  targets={selected ? legal.filter(move => move.from === selected).map(move => move.to) : undefined}
                  unknown={unknown} uncertain={!held && !preview ? uncertain : undefined} editing={editing} navigateHistory={!editing && Boolean(game?.moves.length || line?.length)}
                  onSquareClick={interactive ? clickSquare : undefined}
                  onMove={interactive ? movePiece : undefined} onDragStart={square => { if (!editing) select(square) }}
                  canDrag={square => editing || arrange || legal.some(move => move.from === square)} />
                {!held && unknown && (
                  <div className="unknown-review">
                    <p role="status">{unknown.size} {unknown.size === 1 ? 'square is' : 'squares are'} outside the photo.
                      {editing ? ' Choose a piece or the eraser, then tap a question mark.' : ' Tap a question mark to start editing before analysis.'}</p>
                    <button type="button" className="text-button" onClick={() => {
                      const empty = Object.fromEntries(Array.from(unknown, index => [squareAt(index), '']))
                      commit(editSquares(board, empty), editing)
                    }}>Mark remaining squares as empty</button>
                  </div>
                )}
                {editing && <Palette selected={palette} choose={setPalette} flipped={orientation === 'black'} />}
                <div className="board-footer">
                  <span id="orientation-label">{orientation === 'white' ? 'White' : 'Black'} at bottom</span>
                  <button type="button" className="text-button" id="rotate-import"
                    hidden={held || !correcting || editing || Boolean(preview)} onClick={() => {
                      commit(correctOrientation(board))
                      scan.correct()
                    }}>Correct orientation</button>
                  <div className="line-controls" hidden={!line?.length}>
                    <IconButton id="previous" label="Previous move" name="chevron-left" disabled={!ply} onClick={() => search.step(-1)} />
                    <span>{preview ? `${preview.moveNumber}${preview.color === 'b' ? '…' : '.'} ${preview.san}` : 'Start'}</span>
                    <IconButton id="next" label="Next move" name="chevron-right" disabled={ply === line?.length} onClick={() => search.step(1)} />
                  </div>
                  <button id="use-preview" type="button" className="text-button" hidden={!preview || analysis?.running} onClick={usePreview}>
                    Analyze from this move
                  </button>
                  {!line && !correcting && <KeyboardHelp />}
                </div>
                <p id="board-announcement" className="visually-hidden" role="status">
                  {lastMove && `${pieceName(lastMove.color === 'w' ? lastMove.piece.toUpperCase() : lastMove.piece)} from ${lastMove.from} to ${lastMove.to}. ${lastMove.san}`}
                </p>
              </>
            )}
          </div>
          {accepted ? <Detection key={accepted.id} url={accepted.overlay} detection={accepted.result.detection}
            orientation={accepted.orientation} hidden={scan.held} /> : <div id="detection" hidden />}
          {!held && !editing && current?.fen && <OpeningResults fen={current.fen} games={files.games} moves={legal} preview={Boolean(preview)} onPlay={play} />}
          <Promotion moves={promotion} choose={move => { if (move) play(move); else setPromotion([]) }} />
        </section>
      </div>
    </div>
  )
}
