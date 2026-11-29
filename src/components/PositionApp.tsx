'use client'

import { Chess, DEFAULT_POSITION, type Square } from 'chess.js'
import { useEffect, useRef, useState } from 'react'
import { ChessBoard } from './ChessBoard'
import { Engine } from '../engine'
import { lineNotation, replayLine } from '../position'
import { clipboardImage } from '../screenshot'
import type { EngineInfo, Move } from '../types'

type SourceTab = 'screenshot' | 'setup' | 'fen' | 'pgn'

function placementToFen(placement: string, turn: 'w' | 'b' = 'w') {
  const ranks: string[] = []
  for (let row = 0; row < 8; row++) {
    let rank = ''
    let empty = 0
    for (const piece of placement.slice(row * 8, row * 8 + 8)) {
      if (!piece || piece === '.' || piece === '1') {
        empty++
      } else {
        if (empty) rank += empty
        rank += piece
        empty = 0
      }
    }
    if (empty) rank += empty
    ranks.push(rank)
  }
  return `${ranks.join('/')} ${turn} - - 0 1`
}

function scoreLabel(line: EngineInfo) {
  if (line.type === 'mate') return line.score > 0 ? `M${line.score}` : `M${line.score}`
  const pawns = line.score / 100
  return `${pawns >= 0 ? '+' : ''}${pawns.toFixed(2)}`
}

export function PositionApp() {
  const engineRef = useRef<Engine | null>(null)
  const visionRef = useRef<Worker | null>(null)
  const scanId = useRef(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const [fen, setFen] = useState(DEFAULT_POSITION)
  const [orientation, setOrientation] = useState<'white' | 'black'>('white')
  const [source, setSource] = useState<SourceTab>('screenshot')
  const [fenInput, setFenInput] = useState(DEFAULT_POSITION)
  const [pgnInput, setPgnInput] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [lines, setLines] = useState<EngineInfo[]>([])
  const [analyzing, setAnalyzing] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [targets, setTargets] = useState<string[]>([])
  const [promotion, setPromotion] = useState<Move[]>([])
  const [screenshotName, setScreenshotName] = useState('')

  useEffect(() => {
    engineRef.current = new Engine(`${window.location.origin}/runtime/`)
    return () => engineRef.current?.dispose()
  }, [])

  useEffect(() => {
    const paste = (event: ClipboardEvent) => {
      if (source !== 'screenshot') return
      const image = clipboardImage(event.clipboardData)
      if (image) scanImage(image)
    }
    window.addEventListener('paste', paste)
    return () => window.removeEventListener('paste', paste)
  })

  function scanImage(file: File) {
    setScreenshotName(file.name)
    setError('')
    setMessage('Loading screenshot model...')
    if (!visionRef.current) {
      const worker = new Worker('/runtime/position-vision.js', { type: 'module' })
      visionRef.current = worker
      worker.onmessage = ({ data }) => {
        if (data.type === 'progress') setMessage(data.label)
        if (data.type === 'error') {
          setError(data.message)
          setMessage('')
        }
        if (data.type === 'result') {
          const turn = fen.split(' ')[1] === 'b' ? 'b' : 'w'
          const nextFen = placementToFen(data.result.placement, turn)
          setFen(nextFen)
          setFenInput(nextFen)
          setOrientation(data.result.orientation)
          setMessage(data.result.reliable ? 'Position loaded.' : 'Position loaded. Review uncertain squares.')
        }
      }
    }
    visionRef.current.postMessage({ type: 'scan', id: ++scanId.current, sourceId: scanId.current, file })
  }

  function loadFen(value = fenInput) {
    try {
      const chess = new Chess(value.trim())
      setFen(chess.fen())
      setFenInput(chess.fen())
      setError('')
      setMessage('FEN loaded.')
      setSelected(null)
      setTargets([])
    } catch {
      setError('Enter a valid six-field FEN.')
      setMessage('')
    }
  }

  function loadPgn() {
    try {
      const chess = new Chess()
      chess.loadPgn(pgnInput)
      const next = chess.getComment() ? chess.fen() : chess.fen()
      setFen(next)
      setFenInput(next)
      setError('')
      setMessage('PGN loaded at the final position.')
    } catch {
      setError('Could not read this PGN.')
      setMessage('')
    }
  }

  function squareClick(square: string) {
    const chess = new Chess(fen)
    const piece = chess.get(square as Parameters<typeof chess.get>[0])
    if (selected) {
      if (square === selected) {
        setSelected(null)
        setTargets([])
        return
      }
      const moves = chess.moves({ square: selected as Square, verbose: true })
      const move = moves.find(candidate => candidate.to === square)
      if (move) {
        if (move.promotion) {
          setPromotion(moves.filter(candidate => candidate.from === move.from && candidate.to === move.to))
          return
        }
        makeMove(selected, square)
        return
      }
    }
    if (piece && piece.color === chess.turn()) {
      setSelected(square)
      setTargets(chess.moves({ square: square as Square, verbose: true }).map(candidate => candidate.to))
    } else {
      setSelected(null)
      setTargets([])
    }
  }

  function makeMove(from: string, to: string, promotionPiece?: 'q' | 'r' | 'b' | 'n') {
    const chess = new Chess(fen)
    try {
      chess.move({ from, to, promotion: promotionPiece })
      setFen(chess.fen())
      setFenInput(chess.fen())
      setSelected(null)
      setTargets([])
      setPromotion([])
      setLines([])
    } catch {
      setError('That move is not legal.')
    }
  }

  function analyze() {
    const chess = new Chess(fen)
    const legalMoves = chess.moves({ verbose: true }).map(move => `${move.from}${move.to}${move.promotion ?? ''}`)
    if (!legalMoves.length) {
      setLines([])
      setMessage(chess.isCheckmate() ? 'Checkmate.' : 'No legal moves.')
      return
    }
    setAnalyzing(true)
    setError('')
    engineRef.current?.start({
      fen,
      legalMoves,
      deep: true,
      update: () => {},
      complete: result => {
        setLines(result.best ? [result.best, ...result.alternatives] : [])
        setAnalyzing(false)
      },
      fail: message => {
        setError(message)
        setAnalyzing(false)
      },
    })
  }

  const bestMove = lines[0]?.pv[0]
  const bestArrow = bestMove ? { from: bestMove.slice(0, 2), to: bestMove.slice(2, 4) } : null

  return (
    <div className="workspace position-workspace">
      <section className="board-panel" aria-label="Position board">
        <div className="board-heading-row">
          <div>
            <h2>Position analysis</h2>
          </div>
          <div className="board-actions">
            <button type="button" className="icon-button" title="Reset" aria-label="Reset to starting position" onClick={() => { setFen(DEFAULT_POSITION); setFenInput(DEFAULT_POSITION); setLines([]); setMessage('Starting position loaded.') }}>
              ↺
            </button>
            <button type="button" className="icon-button" title="Flip board" aria-label="Flip board" onClick={() => setOrientation(value => value === 'white' ? 'black' : 'white')}>
              ⇅
            </button>
          </div>
        </div>
        <ChessBoard
          fen={fen}
          orientation={orientation}
          onSquareClick={squareClick}
          onMove={makeMove}
          canDrag={() => true}
          selected={selected}
          targets={targets}
          bestArrow={bestArrow}
        />
        <div className="board-footer">
          <span>{fen.split(' ')[1] === 'w' ? 'White' : 'Black'} to move</span>
          <button type="button" className="primary-button" onClick={analyze} disabled={analyzing}>
            {analyzing ? 'Analyzing...' : 'Analyze'}
          </button>
        </div>
      </section>

      <aside className="analysis-rail">
        <section className="panel">
          <h2>Load a position</h2>
          <div className="source-tabs" role="tablist" aria-label="Position source">
            {(['screenshot', 'setup', 'fen', 'pgn'] as SourceTab[]).map(tab => (
              <button key={tab} type="button" role="tab" aria-selected={source === tab} onClick={() => setSource(tab)}>
                {tab[0].toUpperCase() + tab.slice(1)}
              </button>
            ))}
          </div>
          {source === 'screenshot' ? (
            <div className="source-form">
              <input ref={fileInput} type="file" accept="image/*" hidden onChange={event => { const file = event.target.files?.[0]; if (file) scanImage(file) }} />
              <button
                type="button"
                className="dropzone"
                onClick={() => fileInput.current?.click()}
                onDragOver={event => event.preventDefault()}
                onDrop={event => {
                  event.preventDefault()
                  const file = event.dataTransfer.files?.[0]
                  if (file) scanImage(file)
                }}
              >
                <strong>{screenshotName || 'Choose or drop a screenshot'}</strong>
                <span>{message || 'PNG, JPEG, or WebP'}</span>
              </button>
            </div>
          ) : null}
          {source === 'setup' ? (
            <div className="source-form">
              <p>Start with a standard position or an empty board.</p>
              <div className="source-actions">
                <button type="button" className="small-button" onClick={() => { setFen(DEFAULT_POSITION); setFenInput(DEFAULT_POSITION); setMessage('Starting position loaded.') }}>Starting position</button>
                <button type="button" className="small-button" onClick={() => { const empty = '8/8/8/8/8/8/8/8 w - - 0 1'; setFen(empty); setFenInput(empty); setMessage('Empty board loaded.'); }}>Empty board</button>
              </div>
            </div>
          ) : null}
          {source === 'fen' ? (
            <div className="source-form">
              <label htmlFor="fen-input">Position FEN</label>
              <input id="fen-input" value={fenInput} onChange={event => setFenInput(event.target.value)} spellCheck={false} />
              <div className="source-actions">
                <button type="button" className="small-button" onClick={() => loadFen()}>Load FEN</button>
              </div>
            </div>
          ) : null}
          {source === 'pgn' ? (
            <div className="source-form">
              <label htmlFor="pgn-input">Game PGN</label>
              <textarea id="pgn-input" rows={5} value={pgnInput} onChange={event => setPgnInput(event.target.value)} />
              <div className="source-actions">
                <button type="button" className="small-button" onClick={loadPgn}>Load PGN</button>
              </div>
            </div>
          ) : null}
          {message && source !== 'screenshot' ? <p className="inline-message">{message}</p> : null}
          {error ? <p className="inline-message error">{error}</p> : null}
        </section>
        {lines.length ? (
          <section className="panel" aria-label="Engine lines">
            <h2>Engine lines</h2>
            {lines.map((line, index) => (
              <button key={`${line.pv[0]}-${index}`} type="button" className="move-row" onClick={() => {
                const moves = replayLine(fen, line.pv)
                setFen(moves.at(-1)?.fen ?? fen)
              }}>
                <span className="move-heading">
                  <span className="move-rank">{index + 1}</span>
                  <strong>{line.pv[0]}</strong>
                  <span className="move-score">{scoreLabel(line)}</span>
                </span>
                <span className="move-sequence">{lineNotation(replayLine(fen, line.pv))}</span>
              </button>
            ))}
          </section>
        ) : null}
      </aside>

      {promotion.length ? (
        <dialog open aria-label="Choose promotion">
          <h3>Promote pawn</h3>
          {(['q', 'r', 'b', 'n'] as const).map(piece => (
            <button key={piece} type="button" className="small-button" onClick={() => {
              const move = promotion[0]
              makeMove(move.from, move.to, piece)
            }}>{piece.toUpperCase()}</button>
          ))}
          <button type="button" className="text-button" onClick={() => setPromotion([])}>Cancel</button>
        </dialog>
      ) : null}
    </div>
  )
}
