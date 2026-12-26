import { useEffect, useMemo, useRef, useState } from 'react'
import { Engine, type EngineResult } from '../../engine'
import { positionKey } from '../../game'
import { replayCandidates, validatePosition, type EngineLines } from '../../position'
import type { Position } from '../../types'
import type { BoardState } from './position-state'

type Analysis = EngineLines & {
  turn: 'w' | 'b'
  selected: number
  pinned?: boolean
  ply: number
  running: boolean
  status: string
  error?: string
}

function updateLines(previous: Analysis, result: EngineResult, running: boolean, deep: boolean): Analysis {
  const { best, alternatives, stopped } = result
  const { fen, lines: current, selected, ply } = previous
  const lines = !best || (deep && best.depth < (current[0]?.info.depth ?? 0))
    ? current : replayCandidates(fen, [best, ...alternatives], previous)
  // A new depth can reorder candidates. Keep the user's preview if the
  // moves already on the board are still part of the same line.
  const old = current[selected]?.info.pv
  const match = previous.pinned || ply ? lines.findIndex(line => line.info.pv[0] === old?.[0]) : -1
  const next = Math.max(0, match)
  const matches = old?.slice(0, ply).every((uci, i) => uci === lines[next]?.info.pv[i])
  return {
    ...previous, running, lines, selected: next, pinned: match >= 0, ply: matches ? ply : 0,
    status: running ? 'Searching…' : stopped ? 'Search stopped' : 'Search complete',
    error: !running && !stopped && !lines.length ? 'Stockfish returned no legal move. Check the position and try again.' : undefined,
  }
}

function preparePosition(position: Position, unknown?: ReadonlySet<number>) {
  const current = unknown?.size ? undefined : validatePosition(position)
  return { current, legal: current?.chess?.moves({ verbose: true }) ?? [] }
}

export function usePositionEngine(active: boolean, board: BoardState) {
  const { position, unknown } = board
  const prepared = useMemo(() => preparePosition(position, unknown), [position, unknown])
  const engine = useRef<Engine | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [result, setResult] = useState<Analysis>()
  useEffect(() => () => {
    clearTimeout(timer.current)
    engine.current?.dispose()
    engine.current = null
  }, [])
  useEffect(() => {
    if (!active) engine.current?.stop()
  }, [active])

  function clear() {
    clearTimeout(timer.current)
    engine.current?.cancel()
    setResult(undefined)
  }

  function start(next: BoardState, deep = false): string | undefined {
    const { current, legal } = next === board ? prepared : preparePosition(next.position, next.unknown)
    if (!current) return 'Fill in the missing squares before analysis.'
    const { fen, chess, error } = current
    if (!fen || !chess) return error
    const { game } = next
    const played = game?.moves.slice(0, game.ply)
    const history = game && played?.length ? { startFen: game.startFen, moves: played.map(move => move.uci) } : undefined
    const key = positionKey(chess.fen())
    const repeated = (played?.filter(move => move.before === key).length ?? 0) >= 4
    const terminal = !legal.length ? (chess.isCheck() ? 'Checkmate' : 'Stalemate') :
      chess.isInsufficientMaterial() ? 'Draw by insufficient material' :
        repeated ? 'Draw by fivefold repetition' :
          Number(next.position.halfmove) >= 150 ? 'Draw by the 75-move rule' : ''
    clearTimeout(timer.current)
    engine.current?.cancel()
    const lines = deep && result?.fen === fen ? result.lines : []
    setResult({ fen, turn: chess.turn(), lines, selected: 0, ply: 0, running: !terminal, status: terminal || 'Starting Stockfish…' })
    if (terminal) return

    const search = engine.current ??= new Engine(`${location.origin}/runtime/`)
    let latest: EngineResult
    // Stockfish can send multiple depths in one frame. Replay just the most
    // recent batch each tick and always publish the final result immediately.
    timer.current = undefined
    search.start({
      fen, history, deep,
      legalMoves: legal.map(move => move.lan),
      update(batch) {
        latest = batch
        if (timer.current !== undefined) return
        timer.current = setTimeout(() => {
          timer.current = undefined
          const snapshot = latest
          setResult(old => old && updateLines(old, snapshot, true, deep))
        }, 90)
      },
      complete(batch) {
        clearTimeout(timer.current)
        const final = !batch.best && batch.stopped && latest ? { ...latest, stopped: true } : batch
        setResult(old => old && updateLines(old, final, false, deep))
      },
      fail(message) {
        clearTimeout(timer.current)
        setResult(old => old && { ...old, running: false, status: 'Search interrupted', error: message })
      },
    })
  }

  return {
    ...prepared, result, clear, start,
    stop() { engine.current?.stop() },
    select(selected: number) { setResult(old => old && { ...old, selected, pinned: true, ply: 0 }) },
    step(direction: number) {
      setResult(old => {
        if (!old) return old
        const max = old.lines[old.selected]?.moves.length ?? 0
        return { ...old, ply: Math.max(0, Math.min(old.ply + direction, max)) }
      })
    },
  }
}

export type PositionEngine = ReturnType<typeof usePositionEngine>
