'use client'

import './review/review.css'
import { Chess, DEFAULT_POSITION, type Move } from 'chess.js'
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { Engine } from '../engine'
import { loadBoardPreferences } from '../board-preferences'
import { playChessSound } from '../chess-sound'
import { uciMove } from '../game'
import { IconButton } from './Icon'
import type { EngineInfo, GameRecord, OpeningSample } from '../types'
import type { GameReview, ReviewedPly } from '../review/analyze-game'
import { coachLine, evaluateOnce } from '../review/analyze-move'
import { CLASS_LABEL, CLASS_ORDER, classifyMove } from '../review/classify'
import { sideWinChance } from '../review/win-prob'
import { ClassIcon } from '../review/class-icons'
import {
  listedToRecord,
  resolveImport,
  type GamePager,
  type ListedGame,
} from '../review/import-games'
import { BoardSettings } from './BoardSettings'
import { ChessBoard } from './ChessBoard'
import { lineNotation, replayLine } from '../position'
import { EvalGraph } from './EvalGraph'
import { HistoryPerformance, type PerformanceSelection } from './HistoryPerformance'
import { HistoryList, HISTORY_SORTS, type HistorySort } from './review/HistoryList'
import { ReviewImport, moreLabel, saveUsername, type ReviewRequest } from './review/ReviewImport'
import { MoveList, type BranchMove } from './review/MoveList'

const NO_LINES: EngineInfo[] = []
type Branches = Record<string, BranchMove>
type ReviewDisplay = Omit<GameReview, 'summary'> & { summary?: GameReview['summary'] }

function branchPath(branches: Branches, move?: BranchMove): BranchMove[] {
  const path: BranchMove[] = []
  for (let node = move; node; node = node.parent ? branches[node.parent] : undefined) path.push(node)
  return path.reverse()
}

function moveHistory(game: GameRecord, ply: number, branches: Branches, branch?: BranchMove) {
  const moves = game.moves.slice(0, branch?.fork ?? ply).map(move => move.uci)
  if (branch) for (const move of branchPath(branches, branch)) moves.push(move.uci)
  return { startFen: game.startFen, moves }
}

export function ReviewApp({ active = true }: { active?: boolean }) {
  const activeRef = useRef(active)
  const engineRef = useRef<Engine | null>(null)
  const liveEngineRef = useRef<Engine | null>(null)
  const variationEngine = useRef<Engine | null>(null)
  const variationQueue = useRef(Promise.resolve())
  const importedGames = useRef<GameRecord[]>([])
  const pagerRef = useRef<GamePager | null>(null)
  const boardPanel = useRef<HTMLElement>(null)
  const preferredContinuation = useRef(new Map<string, string>())
  const cancelRef = useRef<(() => void) | null>(null)

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [list, setList] = useState<ListedGame[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [historySort, setHistorySort] = useState<HistorySort>('newest')
  const [listUser, setListUser] = useState('')
  const [performanceSelection, setPerformanceSelection] = useState<PerformanceSelection | null>(null)
  const [openKey, setOpenKey] = useState<string | null>(null)
  const [showHistory, setShowHistory] = useState(true)
  const [parseProgress, setParseProgress] = useState('')
  const [review, setReview] = useState<ReviewDisplay | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [ply, setPly] = useState(0)
  const [showArrow, setShowArrow] = useState(true)
  const [showSummary, setShowSummary] = useState(false)
  const [branches, setBranches] = useState<Branches>({})
  const [activeBranch, setActiveBranch] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [targets, setTargets] = useState<string[]>([])
  const [promotion, setPromotion] = useState<Move[]>([])
  const [liveLines, setLiveLines] = useState<{ fen: string; lines: EngineInfo[] } | null>(null)
  const [searchError, setSearchError] = useState<{ fen: string; message: string } | null>(null)

  useEffect(() => {
    const runtime = `${window.location.origin}/runtime/`
    engineRef.current = new Engine(runtime)
    return () => {
      cancelRef.current?.()
      engineRef.current?.dispose()
      engineRef.current = null
      pagerRef.current = null
      liveEngineRef.current?.dispose()
      variationEngine.current?.dispose()
      variationEngine.current = null
    }
  }, [])

  useEffect(() => {
    activeRef.current = active
    if (!active) {
      liveEngineRef.current?.dispose()
      liveEngineRef.current = null
      // Finish requested move grades before releasing the spare WASM worker.
      const engine = variationEngine.current
      if (engine) void variationQueue.current.then(() => {
        if (activeRef.current || variationEngine.current !== engine) return
        engine.dispose()
        variationEngine.current = null
      })
    }
  }, [active])

  const game = review?.game
  const reviewReady = Boolean(review?.plies.length && !progress)
  const reviewStarted = reviewReady && !showSummary && !showHistory
  const variationMove = activeBranch ? branches[activeBranch] : undefined
  const exploring = Boolean(variationMove)
  const maxPly = review?.plies.length ?? 0
  const children = useMemo(() => {
    const index = new Map<string, BranchMove[]>()
    for (const move of Object.values(branches)) {
      const parent = move.parent ?? `game:${move.fork}`
      const siblings = index.get(parent) ?? []
      siblings.push(move)
      index.set(parent, siblings)
    }
    return index
  }, [branches])
  const continuations = activeBranch ? children.get(activeBranch) : undefined
  const continuation = continuations?.[0]
  const canAdvance = Boolean(continuation || (variationMove ? variationMove.fork < maxPly : ply < maxPly))
  // PGN import and engine variations both save the resulting FEN. Only searches need the full path.
  const lastMove = variationMove ?? game?.moves[ply - 1]
  const currentFen = lastMove?.fen ?? game?.startFen ?? DEFAULT_POSITION
  const chess = useMemo(() => new Chess(currentFen), [currentFen])
  const currentPlyReview = exploring ? undefined : review?.plies[ply - 1]
  const cachedLines = exploring ? undefined : review?.plies[ply]?.lines
  const boardEnabled = active && reviewStarted && !busy
  const legalMoves = useMemo(() => boardEnabled ? chess.moves({ verbose: true }) : [], [boardEnabled, chess])
  const canDrag = useCallback((square: string) => legalMoves.some(move => move.from === square), [legalMoves])
  const candidates = cachedLines ?? (liveLines?.fen === currentFen ? liveLines.lines : NO_LINES)
  const engineLines = useMemo(() => active && reviewStarted
    ? candidates.map(candidate => ({ candidate, line: replayLine(currentFen, candidate.pv) }))
    : [], [active, reviewStarted, candidates, currentFen])
  const bestUci = candidates[0]?.pv[0]
  const variationLabel = variationMove?.label
  const moveClass = currentPlyReview?.label ?? variationLabel
  const variationBestWin = variationMove?.bestWin
  const variationPlayedWin = variationMove?.playedWin
  const bestArrow = useMemo(() => showArrow && bestUci
    ? { from: bestUci.slice(0, 2), to: bestUci.slice(2, 4) } : null, [showArrow, bestUci])
  const currentEval = review && !exploring
    ? review.graph[Math.min(ply, review.graph.length - 1)] ?? 0.5
    : candidates[0]
      ? chess.turn() === 'w'
        ? sideWinChance(candidates[0].type, candidates[0].score)
        : 1 - sideWinChance(candidates[0].type, candidates[0].score)
      : 0.5
  const evalLabel = (() => {
    const candidate = candidates[0]
    if (!candidate) return undefined
    if (candidate.type === 'mate') {
      const signed = chess.turn() === 'w' ? candidate.score : -candidate.score
      return `${signed >= 0 ? '+' : '-'}M${Math.abs(candidate.score)}`
    }
    const signed = chess.turn() === 'w' ? candidate.score : -candidate.score
    return `${signed >= 0 ? '+' : ''}${(signed / 100).toFixed(1)}`
  })()

  // Grading a variation updates its label without changing its path. Don't restart the
  // ongoing search for a new depth update or for labels attached to existing moves.
  const currentHistory = useEffectEvent((record: GameRecord) => moveHistory(record, ply, branches, variationMove))
  useEffect(() => {
    if (!boardEnabled || cachedLines || !legalMoves.length || !game) return
    let cancelled = false
    let frame = 0
    let engine: Engine | undefined
    const timer = window.setTimeout(() => {
      engine = liveEngineRef.current ??= new Engine(`${window.location.origin}/runtime/`)
      setSearchError(null)
      engine.start({
        fen: currentFen,
        history: currentHistory(game),
        legalMoves: legalMoves.map(uciMove),
        update: ({ best, alternatives }) => {
          if (cancelled || !best) return
          cancelAnimationFrame(frame)
          frame = requestAnimationFrame(() => setLiveLines({ fen: currentFen, lines: [best, ...alternatives] }))
        },
        complete: ({ best, alternatives }) => {
          cancelAnimationFrame(frame)
          if (cancelled) return
          if (best) setLiveLines({ fen: currentFen, lines: [best, ...alternatives] })
          else setSearchError({ fen: currentFen, message: 'Stockfish returned no scored move.' })
        },
        fail: message => {
          cancelAnimationFrame(frame)
          if (!cancelled) setSearchError({ fen: currentFen, message })
        },
      })
    }, 150)
    return () => {
      cancelled = true
      cancelAnimationFrame(frame)
      window.clearTimeout(timer)
      engine?.cancel()
    }
  }, [boardEnabled, cachedLines, currentFen, game, legalMoves, ply, activeBranch])

  const runReview = useCallback(async (record: GameRecord) => {
    const engine = engineRef.current
    if (!engine) return
    const signal = { cancelled: false }
    variationEngine.current?.dispose()
    variationEngine.current = null
    variationQueue.current = Promise.resolve()
    setLiveLines(null)
    setSearchError(null)
    setBusy(true)
    setError('')
    setShowHistory(false)
    setShowSummary(false)
    requestAnimationFrame(() => {
      const panel = boardPanel.current
      if (!panel || !activeRef.current) return
      if (panel.getBoundingClientRect().top < 0) panel.scrollIntoView({ block: 'start' })
      panel.focus({ preventScroll: true })
    })
    setReview(null)
    setPromotion([])
    setProgress({ done: 0, total: record.moves.length })
    setPly(0)
    setActiveBranch(null)
    setBranches({})
    preferredContinuation.current.clear()
    setSelected(null)
    setTargets([])
    const plies: GameReview['plies'] = []
    const graph = [0.5]
    let snapshot: (() => GameReview) | undefined
    try {
      // Start the worker and fetch the two large opening tables in parallel, only
      // after the user has selected a game. Imports are cached for later reviews.
      engine.prepare()
      const resources = Promise.all([import('../review/analyze-game'), import('../opening-sample.json')])
      const cancelled = new Promise<never>((_, reject) => {
        cancelRef.current = () => reject(new Error('cancelled'))
      })
      const [{ analyzeGame, makeReview }, { default: openingSample }] = await Promise.race([resources, cancelled])
      if (engineRef.current !== engine) return
      cancelRef.current = () => {
        signal.cancelled = true
        engine.stop()
      }
      // The graph can update while Stockfish runs. Compute ratings and key
      // moments only for a finished review or an explicitly stopped one.
      const partialReview = () => ({ game: record, plies: [...plies], graph: [...graph], opening: null })
      snapshot = () => makeReview(record, plies, graph)
      setReview(partialReview())
      const result = await analyzeGame(
        engine,
        record,
        openingSample as unknown as OpeningSample,
        ({ done, total, ply: entry, initialWin }) => {
          if (entry) {
            plies.push(entry)
            graph[0] = initialWin ?? 0.5
            graph.push(entry.whiteWinAfter)
          }
          if (activeRef.current && done < total) {
            setProgress({ done, total })
            setReview(partialReview())
          }
        },
        signal,
      )
      setReview(result)
      setPly(result.plies.length ? 1 : 0)
      if (activeRef.current && loadBoardPreferences().sounds) playChessSound('notify')
    } catch (err) {
      if (plies.length && snapshot) {
        setReview(snapshot())
      } else {
        setReview(null)
        setShowHistory(true)
      }
      if (err instanceof Error && err.message === 'cancelled') setError('Review cancelled.')
      else setError(err instanceof Error ? err.message : 'Review failed.')
    } finally {
      cancelRef.current = null
      engine.dispose()
      setBusy(false)
      setProgress(null)
    }
  }, [])

  function beginImport() {
    const controller = new AbortController()
    cancelRef.current = () => controller.abort()
    setBusy(true)
    setError('')
    setParseProgress('')
    return controller.signal
  }

  async function runImport({ input, source, filter, limit }: ReviewRequest) {
    const signal = beginImport()
    importedGames.current = []
    setList([])
    setListUser('')
    setPerformanceSelection(null)
    setHasMore(false)
    pagerRef.current = null
    setOpenKey(null)
    setShowHistory(true)
    try {
      const result = await resolveImport(input, {
        signal,
        site: source === 'chesscom' ? 'chesscom' : 'lichess',
        filter,
        limit,
        onListProgress: found => setParseProgress(`Loading games… ${found} found`),
        forcePgn: source === 'pgn' || source === 'file',
        onProgress: (done, total) => setParseProgress(`Reading game ${done} of ${total}`),
      })
      if (!engineRef.current) return
      if (signal.aborted) {
        setError('Import cancelled.')
        return
      }
      if (result.error) {
        setError(result.error)
        return
      }
      if (result.games?.length === 1) {
        await runReview(result.games[0])
        return
      }
      if (result.games && result.games.length > 1) {
        const history = result.games.map((gameRecord, index): ListedGame => ({
          id: String(index),
          source: 'pgn',
          white: gameRecord.white || 'White',
          black: gameRecord.black || 'Black',
          whiteElo: gameRecord.whiteElo,
          blackElo: gameRecord.blackElo,
          result: gameRecord.result || '*',
          ratedStandard: gameRecord.rated,
          site: gameRecord.site,
          url: gameRecord.link ?? '',
          moves: gameRecord.moves.length,
          playedAt: gameRecord.playedAt,
          timeControl: gameRecord.timeControl,
        }))
        history.sort((a, b) => (b.playedAt ?? '').localeCompare(a.playedAt ?? ''))
        importedGames.current = result.games
        setList(history)
        return
      }
      if (result.list) {
        const pager = result.pager ?? null
        if (pager && result.list.length) {
          const site = result.kind === 'chesscom-user' ? 'chesscom' : 'lichess'
          saveUsername(site, pager.username)
        }
        pagerRef.current = pager
        setList(result.list)
        setListUser(pager?.username ?? '')
        setHasMore(pager?.hasMore ?? false)
        let total = result.list.length
        while (pager?.unlimited && pager.hasMore && pagerRef.current === pager) {
          setParseProgress(`Loading games… ${total} found`)
          const more = await pager.next(undefined, signal)
          if (pagerRef.current !== pager) break
          total += more.length
          setList(current => [...current, ...more])
          setHasMore(pager.hasMore)
        }
        if (!total) {
          setError(pager?.hasMore && limit.by === 'time'
            ? 'No games in that time range. Load an earlier range or pick a longer one.'
            : 'No games matched that username and setup.')
        }
      }
    } catch (err) {
      setError(signal.aborted ? 'Import stopped.' : err instanceof Error ? err.message : 'Import failed.')
    } finally {
      cancelRef.current = null
      setBusy(false)
    }
  }

  const loadMore = useCallback(async () => {
    const pager = pagerRef.current
    if (busy || !pager?.hasMore) return
    const signal = beginImport()
    try {
      const more = await pager.next(found => setParseProgress(`Loading games… ${found} found`), signal)
      setList(current => [...current, ...more])
      if (!more.length) setError('No older games found.')
    } catch (err) {
      setError(signal.aborted ? 'Import stopped.' : err instanceof Error ? err.message : 'Could not load more games.')
    } finally {
      cancelRef.current = null
      setHasMore(pager.hasMore)
      setBusy(false)
    }
  }, [busy])

  const openListed = useCallback(async (item: ListedGame) => {
    if (busy) return
    setOpenKey(`${item.source}-${item.id}`)
    setShowHistory(false)
    const signal = beginImport()
    try {
      if (item.source === 'pgn') {
        const record = importedGames.current[Number(item.id)]
        if (!record) throw new Error('Import the PGN again to open this game.')
        await runReview(record)
        return
      }
      const record = await listedToRecord(item, signal)
      signal.throwIfAborted()
      if (!engineRef.current) return
      await runReview(record)
    } catch (err) {
      cancelRef.current = null
      setError(signal.aborted ? 'Import cancelled.' : err instanceof Error ? err.message : 'Could not open that game.')
      setShowHistory(true)
      setBusy(false)
    }
  }, [busy, runReview])

  function cancelReview() {
    cancelRef.current?.()
  }

  const selectMove = useCallback((position: number, branch: string | null = null) => {
    setPly(position)
    setActiveBranch(branch)
    setPromotion([])
    setSelected(null)
    setTargets([])
  }, [])

  const goPly = useCallback((position: number) => {
    selectMove(Math.max(0, Math.min(maxPly, position)))
  }, [maxPly, selectMove])

  const stepMove = useCallback((direction: -1 | 1) => {
    if (!variationMove) {
      goPly(ply + direction)
    } else if (direction < 0) {
      if (variationMove.parent) preferredContinuation.current.set(variationMove.parent, variationMove.id)
      selectMove(ply - 1, variationMove.parent)
    } else if (continuation) {
      const next = continuations?.find(move => move.id === preferredContinuation.current.get(variationMove.id)) ?? continuation
      selectMove(next.ply, next.id)
    } else if (canAdvance) {
      goPly(variationMove.fork + 1)
    }
  }, [variationMove, continuations, continuation, canAdvance, ply, goPly, selectMove])

  useEffect(() => {
    if (!active || showHistory || (!maxPly && !exploring)) return
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
      const target = event.target
      if (target instanceof HTMLElement && target.isContentEditable) return
      if (target instanceof Element && target.closest('input, textarea, select, [role="tablist"]')) return

      if (event.key === 'Home' || event.key === 'End') {
        if (!(target instanceof Node && boardPanel.current?.contains(target))) return
        event.preventDefault()
        goPly(event.key === 'Home' ? 0 : maxPly)
        return
      }

      event.preventDefault()
      const direction = event.key === 'ArrowLeft' ? -1 : 1
      stepMove(direction)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, showHistory, goPly, stepMove, maxPly, exploring])

  function jumpKeyMoment(direction: 1 | -1) {
    if (!review?.summary) return
    const moments = review.summary.keyMoments
    if (direction > 0) {
      const next = moments.find(moment => moment > ply)
      if (next !== undefined) goPly(next)
    } else {
      const prev = [...moments].reverse().find(moment => moment < ply)
      if (prev !== undefined) goPly(prev)
    }
  }

  function leaveExplore() {
    goPly(variationMove?.fork ?? ply)
  }

  const addLine = useCallback((
    moves: ReadonlyArray<Pick<BranchMove, 'from' | 'to' | 'uci' | 'san' | 'fen'> & { before: string }>,
    position: number,
    parent: string | null,
    evaluate = false,
  ) => {
    const additions: Branches = {}
    let firstBranch: BranchMove | undefined
    let fork = parent ? branches[parent].fork : position
    for (const move of moves) {
      if (!parent && game?.moves[position]?.uci === move.uci) {
        position++
        continue
      }
      if (!parent) fork = position
      const existing = children.get(parent ?? `game:${position}`)?.find(entry => entry.uci === move.uci)
      const id = existing?.id ?? crypto.randomUUID()
      if (!existing) {
        const [, turn, , , , number] = move.before.split(' ')
        additions[id] = {
          ...move, id, parent, fork, ply: position + 1,
          evaluating: evaluate, notation: `${number}${turn === 'w' ? '.' : '…'}`,
        }
      }
      firstBranch ??= additions[id] ?? branches[id]
      if (parent) preferredContinuation.current.set(parent, id)
      parent = id
      position++
    }
    if (Object.keys(additions).length) setBranches(current => ({ ...current, ...additions }))
    return firstBranch
  }, [branches, children, game])

  const playVariation = useCallback((move: Move, position = ply, knownLines?: EngineInfo[]) => {
    if (!game) return
    const parent = position === ply && !knownLines ? activeBranch : null
    const uci = uciMove(move)
    const node = addLine([{ from: move.from, to: move.to, san: move.san, uci, before: move.before, fen: move.after }], position, parent, true)
    if (!node) {
      goPly(position + 1)
      return
    }
    const { id } = node
    selectMove(node.ply, id)
    if (branches[id]) return
    const fen = move.before
    const history = moveHistory(game, position, branches, parent ? branches[parent] : undefined)
    const reviewed = knownLines ?? (!parent ? review?.plies[position]?.lines : undefined)
    const engine = variationEngine.current ??= new Engine(`${window.location.origin}/runtime/`)
    variationQueue.current = variationQueue.current.then(async () => {
      if (variationEngine.current !== engine) return
      try {
        const legal = (fen === currentFen ? legalMoves : new Chess(fen).moves({ verbose: true })).map(uciMove)
        const lines = reviewed ?? await evaluateOnce(engine, fen, history, legal)
        if (variationEngine.current !== engine) return
        const best = lines[0]
        const played = lines.find(line => line.pv[0] === uci) ?? (await evaluateOnce(engine, fen, history, legal, uci))[0]
        if (!best || !played) throw new Error('Could not evaluate this move.')
        const bestWin = sideWinChance(best.type, best.score)
        const playedWin = sideWinChance(played.type, played.score)
        const label = classifyMove({ playedUci: uci, bestUci: best.pv[0], bestWin, playedWin, secondWin: lines[1] ? sideWinChance(lines[1].type, lines[1].score) : undefined, forced: legal.length === 1, color: move.color })
        setBranches(current => current[id] ? { ...current, [id]: { ...current[id], evaluating: false, label, bestWin, playedWin } } : current)
      } catch {
        setBranches(current => current[id] ? { ...current, [id]: { ...current[id], evaluating: false, error: 'Could not evaluate this move.' } } : current)
      }
    })
  }, [game, ply, activeBranch, addLine, goPly, selectMove, branches, review, currentFen, legalMoves])

  function showBestMove(entry: ReviewedPly) {
    if (!game || busy) return
    const position = entry.ply - 1
    const before = new Chess(game.moves[position - 1]?.fen ?? game.startFen)
    const best = before.moves({ verbose: true }).find(move => uciMove(move) === entry.bestUci)
    if (best) playVariation(best, position, entry.lines)
  }

  const onBoardMove = useCallback((from: string, to: string) => {
    if (!boardEnabled) return
    const moves = legalMoves.filter(move => move.from === from && move.to === to)
    if (moves.length > 1) setPromotion(moves)
    else if (moves[0]) playVariation(moves[0])
  }, [boardEnabled, legalMoves, playVariation])

  const onSquareClick = useCallback((square: string) => {
    if (!boardEnabled) return
    if (selected && legalMoves.some(move => move.from === selected && move.to === square)) {
      onBoardMove(selected, square)
      return
    }
    const next = legalMoves.filter(move => move.from === square && square !== selected)
    setSelected(next.length ? square : null)
    setTargets(next.map(move => move.to))
  }, [boardEnabled, selected, legalMoves, onBoardMove])

  const summary = review?.summary
  const moveLabel = exploring ? 'Variation' : currentPlyReview
    ? `${currentPlyReview.move.moveNumber}${currentPlyReview.move.color === 'w' ? '.' : '…'} ${currentPlyReview.move.san}`
    : 'Start'
  const previousKeyMove = summary?.keyMoments.some(moment => moment < ply) ?? false
  const nextKeyMove = summary?.keyMoments.some(moment => moment > ply) ?? false
  const hasAlternative = currentPlyReview && currentPlyReview.bestUci !== currentPlyReview.move.uci
  const resultLabel = game?.result === '1-0' ? 'White won · 1–0'
    : game?.result === '0-1' ? 'Black won · 0–1'
      : game?.result === '1/2-1/2' ? 'Draw · ½–½' : null

  return (
    <div className="review-page">
      <div className="workspace review-workspace" data-importing={showHistory}>
        <div className="analysis-rail">
          <ReviewImport visible={showHistory} busy={busy} error={error} clearError={() => setError('')}
            parseProgress={progress ? `Analyzed ${progress.done} of ${progress.total}` : parseProgress}
            onCancel={cancelReview} onLoad={runImport} />
          {list.length > 0 && showHistory ? (
            <section className="panel sidebar-history" aria-label="Game history">
              <div className="history-head">
                <h2>Game history <span className="history-count">({list.length})</span></h2>
                <label className="history-sort">
                  <span className="visually-hidden">Sort games</span>
                  <select value={historySort} onChange={event => setHistorySort(event.target.value as HistorySort)}>
                    {HISTORY_SORTS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </label>
              </div>
              <HistoryPerformance games={list} username={listUser} selection={performanceSelection} onSelect={setPerformanceSelection} />
              <HistoryList key={historySort} list={list} sort={historySort} listUser={listUser} openKey={openKey} busy={busy} onOpen={openListed} />
              {hasMore && pagerRef.current ? (
                <button type="button" className="text-button history-more" onClick={loadMore} disabled={busy}>
                  {busy && parseProgress ? parseProgress : moreLabel(pagerRef.current.limit)}
                </button>
              ) : null}
            </section>
          ) : null}

          {showHistory && reviewReady ? (
            <button type="button" className="text-button resume-review" onClick={() => setShowHistory(false)}>
              Return to review
            </button>
          ) : null}

          {!showHistory && !busy ? (
            <div className="panel review-toolbar">
              <button type="button" className="text-button history-return" onClick={() => setShowHistory(true)}>
                {list.length ? `← Game history (${list.length})` : '← Load another game'}
              </button>
              {reviewReady && (
                <button type="button" className="text-button" onClick={() => {
                  if (!showSummary && exploring) leaveExplore()
                  setShowSummary(!showSummary)
                }}>{showSummary ? 'Back to moves' : 'Review summary'}</button>
              )}
            </div>
          ) : null}
          {!showHistory && busy ? (
            <section className="panel review-progress" aria-label="Review progress">
              <div className="workspace-intro">
                <h2>Reviewing game<span>.</span></h2>
              </div>
              <div className="review-loading">
                <span role="status">{progress ? `Analyzed ${progress.done} of ${progress.total} moves` : 'Opening game…'}</span>
                <button type="button" className="text-button" onClick={cancelReview}>Cancel</button>
              </div>
              <progress aria-label="Moves analyzed" value={progress?.done} max={progress?.total} />
              {review && progress && progress.done > 0 && (
                <EvalGraph graph={review.graph} plies={review.plies} currentPly={ply} onSelect={goPly} />
              )}
            </section>
          ) : null}
          {!showHistory && error ? <p className="inline-message error" role="alert">{error}</p> : null}

          {summary && review && showSummary && !showHistory && !busy ? (
            <section className="panel review-scorecard" aria-labelledby="review-summary-heading">
              <div className="review-summary-heading">
                <h2 id="review-summary-heading">Game summary</h2>
                {resultLabel ? <span>{resultLabel}</span> : null}
              </div>
              <div className="review-stats" aria-label="Game statistics">
                <div className="review-stats-header"><span></span><span>{game?.white || 'White'}</span><span>{game?.black || 'Black'}</span></div>
                <div className="review-stats-row"><span>Accuracy</span><strong className="stat-white">{review.plies.some(p => p.move.color === 'w') ? summary.whiteAccuracy.toFixed(1) + '%' : '—'}</strong><strong className="stat-black">{review.plies.some(p => p.move.color === 'b') ? summary.blackAccuracy.toFixed(1) + '%' : '—'}</strong></div>
                <div className="review-stats-row"><span>Estimated rating</span><strong className="stat-white">{summary.whiteRating ?? '—'}</strong><strong className="stat-black">{summary.blackRating ?? '—'}</strong></div>
              </div>
              <p className="rating-note">BetterTile estimates performance from move accuracy, game length and the players’ ratings when available.</p>
              <EvalGraph graph={review.graph} plies={review.plies} currentPly={ply} onSelect={goPly} />
              <div className="review-class-table" role="region" aria-label="Move classifications" tabIndex={0}>
                {CLASS_ORDER.map(label => {
                  const white = summary.counts.w[label]
                  const black = summary.counts.b[label]
                  return (
                    <div className="review-class-row" key={label}>
                      <span>{CLASS_LABEL[label]}</span>
                      <strong><span className="visually-hidden">White: </span>{white}</strong>
                      <span className="review-class-icon"><ClassIcon label={label} size={18} /></span>
                      <strong><span className="visually-hidden">Black: </span>{black}</strong>
                    </div>
                  )
                })}
              </div>
            </section>
          ) : null}

          {review && reviewStarted ? (
            <section className="panel review-guide" aria-label="Move review">
              <div className="review-guide-position" aria-live="polite">
                <div className="review-guide-heading">
                  <h2>{currentPlyReview ? moveLabel : variationMove?.san ?? 'Starting position'}</h2>
                  {moveClass ? (
                    <span className="review-guide-class"><ClassIcon label={moveClass} />{CLASS_LABEL[moveClass]}</span>
                  ) : null}
                </div>
                <p className="coach-line">
                  {currentPlyReview ? coachLine(currentPlyReview)
                    : variationMove && variationBestWin !== undefined && variationPlayedWin !== undefined
                      ? `${Math.round(variationPlayedWin * 100)}% estimated win chance for the mover. The best move offered ${Math.round(variationBestWin * 100)}%.`
                      : variationMove ? variationMove.error ?? (variationMove.evaluating ? 'Evaluating this alternative…' : 'Engine continuation')
                        : exploring ? 'Play a different move on the board to see how it scores.'
                          : 'Step through the game or jump to its next key move.'}
                </p>
              </div>
              {hasAlternative || exploring ? (
                <div className="review-guide-actions">
                  {hasAlternative ? (
                    <>
                      <button type="button" className="small-button" disabled={busy} onClick={() => goPly(currentPlyReview.ply - 1)}>Retry move</button>
                      <button type="button" className="small-button" disabled={busy} onClick={() => showBestMove(currentPlyReview)}>Show best move</button>
                    </>
                  ) : <button type="button" className="small-button" onClick={leaveExplore}>Back to game</button>}
                </div>
              ) : null}
              {!exploring && (previousKeyMove || nextKeyMove) ? (
                <div className="review-guide-nav">
                  <div className="review-guide-key-nav">
                    <button type="button" className="text-button" disabled={!previousKeyMove} onClick={() => jumpKeyMoment(-1)}>Previous key</button>
                    <button type="button" className="small-button" disabled={!nextKeyMove} onClick={() => jumpKeyMoment(1)}>Next key move</button>
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}

          {review && reviewStarted ? (
            <section className="panel">
              <div className="review-move-list-heading">
                <h2>Moves</h2>
                <div className="line-controls">
                  <IconButton name="chevron-left" label="Previous move" disabled={ply === 0} onClick={() => stepMove(-1)} />
                  <span>{moveLabel}</span>
                  <IconButton name="chevron-right" label={exploring && !continuation ? 'Next move in game' : 'Next move'} disabled={!canAdvance} onClick={() => stepMove(1)} />
                </div>
              </div>
              <p className="outcome-caption">{review.opening ? `${review.opening.eco} · ${review.opening.name}` : 'No named opening'}</p>
              <MoveList plies={review.plies} variations={children} activeBranch={activeBranch} ply={ply} selectMove={selectMove} active={active} />
            </section>
          ) : null}

          {review && reviewStarted ? (
            <details className="panel review-engine-lines" open>
              <summary>Engine lines</summary>
              {engineLines.length ? (
                <ol className="review-lines">
                  {engineLines.map(({ candidate, line }, index) => {
                    const score = chess.turn() === 'w' ? candidate.score : -candidate.score
                    const moverWin = sideWinChance(candidate.type, candidate.score)
                    const whiteWin = chess.turn() === 'w' ? moverWin : 1 - moverWin
                    const whitePct = Math.round(whiteWin * 100)
                    const blackPct = 100 - whitePct
                    const winLabel = whitePct >= blackPct ? `White ${whitePct}%` : `Black ${blackPct}%`
                    return (
                      <li key={candidate.pv[0]} className="move-row">
                        <div className="move-heading">
                          <span className="move-rank">{index === 0 ? 'Best move' : `Alternative ${index}`}</span>
                          <button type="button" className="review-candidate" disabled={busy || !line.length} onClick={() => {
                            const first = addLine(line, ply, activeBranch)
                            selectMove(ply + 1, first?.ply === ply + 1 ? first.id : null)
                          }}>{line[0]?.san ?? candidate.pv[0]}</button>
                          <span className="move-score" title={`White evaluation at depth ${candidate.depth}`}>
                            {candidate.type === 'mate' ? `${score < 0 ? '−' : '+'}M${Math.abs(score)}` : (score / 100).toFixed(2)}
                          </span>
                        </div>
                        <span className="move-sequence" title={lineNotation(line)}>{lineNotation(line.slice(0, 8))}</span>
                        <div className="outcome-bar" aria-label={winLabel}>
                          {whitePct > 0 ? (
                            <span
                              className="outcome-segment white"
                              style={{ width: `${whitePct}%` }}
                            >{winLabel.startsWith('White') ? winLabel : ''}</span>
                          ) : null}
                          {blackPct > 0 ? (
                            <span
                              className="outcome-segment black"
                              style={{ width: `${blackPct}%` }}
                            >{winLabel.startsWith('Black') ? winLabel : ''}</span>
                          ) : null}
                        </div>
                      </li>
                    )
                  })}
                </ol>
              ) : (
                <p className="outcome-caption" role="status">
                  {chess.isCheckmate() ? 'Checkmate' : !legalMoves.length ? 'Stalemate' : (searchError?.fen === currentFen ? searchError.message : 'Analyzing this position…')}
                </p>
              )}
            </details>
          ) : null}

        </div>

        <section className="board-panel" aria-labelledby="review-heading" ref={boardPanel} tabIndex={-1}>
          <div className="board-heading-row">
            <div>
              <h2 id="review-heading">
                {game ? `${game.white || 'White'} vs ${game.black || 'Black'}` : 'Starting position'}
              </h2>
              {game ? (
                <p className="board-subtitle">
                  {[game.whiteElo && game.blackElo && `${game.whiteElo} · ${game.blackElo}`,
                    exploring ? 'Exploring variation' : review?.opening?.name ?? resultLabel]
                    .filter(Boolean).join(' · ')}
                </p>
              ) : null}
            </div>
            <div className="board-actions">
              <button
                type="button"
                className="icon-button"
                title="Toggle best-move arrow"
                aria-label="Toggle best-move arrow"
                aria-pressed={showArrow}
                onClick={() => setShowArrow(value => !value)}
              >
                <svg viewBox="0 0 20 20" aria-hidden="true" stroke="currentColor" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 16 16 4M5 4h11v11"/>
                </svg>
              </button>
              <BoardSettings />
            </div>
          </div>

          <ChessBoard
            fen={currentFen}
            lastMove={lastMove}
            reviewGame={active ? game : undefined}
            reviewPly={ply}
            moveClass={moveClass}
            bestArrow={bestArrow}
            evalPercent={currentEval}
            evalLabel={evalLabel}
            onSquareClick={boardEnabled ? onSquareClick : undefined}
            onMove={boardEnabled ? onBoardMove : undefined}
            canDrag={boardEnabled ? canDrag : undefined}
            navigateHistory={Boolean(game)}
            selected={selected}
            targets={targets}
          />

          {promotion.length ? (
            <div className="source-actions" role="group" aria-label="Promote pawn">
              {promotion.map(move => (
                <button key={move.promotion} className="text-button" type="button" onClick={() => playVariation(move)}>{move.san}</button>
              ))}
              <button className="text-button" type="button" onClick={() => setPromotion([])}>Cancel</button>
            </div>
          ) : null}
          <div className="board-footer review-footer" hidden={!game || showHistory}>
            <div className="line-controls">
              <IconButton name="chevrons-left" label="First move" disabled={!review || ply === 0} onClick={() => goPly(0)} />
              <IconButton name="chevron-left" label="Previous move" aria-keyshortcuts="ArrowLeft" disabled={!review || ply === 0} onClick={() => stepMove(-1)} />
              {review ? <span>{moveLabel}</span> : null}
              <IconButton name="chevron-right" label={exploring && !continuation ? 'Next move in game' : 'Next move'} aria-keyshortcuts="ArrowRight" disabled={!review || !canAdvance} onClick={() => stepMove(1)} />
              <IconButton name="chevrons-right" label="Last move" disabled={!review || (!exploring && ply === maxPly)} onClick={() => goPly(maxPly)} />
            </div>
            <div className="line-controls">
              {!exploring ? (
                boardEnabled ? <span>Play a move to branch</span> : null
              ) : (
                <button type="button" className="text-button" onClick={leaveExplore}>Back to game</button>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  )
}
