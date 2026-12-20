import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { userOutcome } from '../../review/history-performance'
import { listedClockLabel, type ListedGame } from '../../review/import-games'

export type HistorySort = 'newest' | 'oldest' | 'longest' | 'shortest'
const ROWS_PER_BATCH = 40

export const HISTORY_SORTS: { value: HistorySort; label: string }[] = [
  { value: 'newest', label: 'Newest' },
  { value: 'oldest', label: 'Oldest' },
  { value: 'longest', label: 'Longest' },
  { value: 'shortest', label: 'Shortest' },
]

/** Sorts by wall-clock duration, falling back to move count for pasted PGN lists. */
function sortHistory(list: ListedGame[], sort: HistorySort): ListedGame[] {
  if (sort === 'newest') return list
  if (sort === 'oldest') return [...list].reverse()
  const length = (game: ListedGame) => game.durationMs ?? game.moves
  const direction = sort === 'longest' ? -1 : 1
  return [...list].sort((a, b) => {
    const x = length(a)
    const y = length(b)
    if (x === undefined || y === undefined) return x === y ? 0 : x === undefined ? 1 : -1
    return (x - y) * direction
  })
}

function durationLabel(ms?: number): string {
  if (ms === undefined) return ''
  const minutes = Math.round(ms / 60_000)
  if (ms < 60_000) return `${Math.max(1, Math.round(ms / 1000))}s`
  if (minutes < 60) return `${minutes} min`
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)}h ${minutes % 60}m`
  return `${Math.round(minutes / 1440)} days`
}

const dateOptions = { month: 'short', day: 'numeric', year: 'numeric' } as const
const localDate = new Intl.DateTimeFormat(undefined, dateOptions)
const utcDate = new Intl.DateTimeFormat(undefined, { ...dateOptions, timeZone: 'UTC' })

function formatPlayedAt(iso: string, utc: boolean): string {
  const date = Date.parse(iso)
  return Number.isFinite(date) ? (utc ? utcDate : localDate).format(date) : '—'
}

function scorePair(result: string): [string, string] {
  if (result === '1-0') return ['1', '0']
  if (result === '0-1') return ['0', '1']
  if (result === '1/2-1/2') return ['½', '½']
  return ['–', '–']
}

function scoreTone(result: string, side: 'white' | 'black'): string {
  if (result === '1/2-1/2') return 'score-draw'
  if (result === '1-0') return side === 'white' ? 'score-win' : 'score-loss'
  if (result === '0-1') return side === 'black' ? 'score-win' : 'score-loss'
  return 'score-unknown'
}

const HistoryRow = memo(function HistoryRow({ item, username, selected, busy, onOpen }: {
  item: ListedGame
  username: string
  selected: boolean
  busy: boolean
  onOpen: (item: ListedGame) => void
}) {
  const [whiteScore, blackScore] = scorePair(item.result)
  const outcome = userOutcome(item, username)
  const clock = item.source === 'pgn'
    ? listedClockLabel(item.timeControl)
    : listedClockLabel(item.pgn?.match(/\[TimeControl "([^"]+)"\]/)?.[1], item.timeControl)
  const meta = [
    clock,
    item.playedAt && formatPlayedAt(item.playedAt, item.source === 'pgn'),
    item.durationMs !== undefined ? durationLabel(item.durationMs) : item.moves ? `${Math.ceil(item.moves / 2)} moves` : '',
  ].filter(Boolean).join(' · ')

  return (
    <button
      type="button"
      className={selected ? 'sidebar-history-row active' : 'sidebar-history-row'}
      aria-disabled={busy || undefined}
      onClick={() => onOpen(item)}
    >
      <span className="sidebar-history-meta">
        <span>{meta}</span>
        {outcome ? <span className={`sidebar-history-outcome ${outcome}`}>{outcome === 'win' ? 'Win' : outcome === 'loss' ? 'Loss' : 'Draw'}</span> : null}
      </span>
      <span className="sidebar-history-players">
        <span className="sidebar-history-player">
          <span className="history-piece white" role="img" aria-label="White" />
          <span className="history-name">{item.white} {item.whiteElo ? <span className="history-rating">{item.whiteElo}</span> : null}</span>
        </span>
        <span className={scoreTone(item.result, 'white')}>{whiteScore}</span>
        <span className="sidebar-history-player">
          <span className="history-piece black" role="img" aria-label="Black" />
          <span className="history-name">{item.black} {item.blackElo ? <span className="history-rating">{item.blackElo}</span> : null}</span>
        </span>
        <span className={scoreTone(item.result, 'black')}>{blackScore}</span>
      </span>
    </button>
  )
})

export const HistoryList = memo(function HistoryList({ list, sort, listUser, openKey, busy, onOpen }: {
  list: ListedGame[]
  sort: HistorySort
  listUser: string
  openKey: string | null
  busy: boolean
  onOpen: (item: ListedGame) => void
}) {
  const games = useMemo(() => sortHistory(list, sort), [list, sort])
  const container = useRef<HTMLDivElement>(null)
  const [limit, setLimit] = useState(() => {
    const selected = openKey ? games.findIndex(item => `${item.source}-${item.id}` === openKey) : -1
    return Math.max(ROWS_PER_BATCH, selected + 1)
  })
  useEffect(() => {
    const list = container.current
    const row = list?.querySelector<HTMLElement>('.sidebar-history-row.active')
    if (list && row) list.scrollTop = row.offsetTop - (list.clientHeight - row.clientHeight) / 2
  }, [])
  function showMore() {
    setLimit(limit + ROWS_PER_BATCH)
  }
  return (
    <div className="sidebar-history-list" ref={container} onScroll={event => {
      const { scrollHeight, scrollTop, clientHeight } = event.currentTarget
      if (limit < games.length && scrollHeight - scrollTop < clientHeight + 240) showMore()
    }}>
      {games.slice(0, limit).map(item => {
        const key = `${item.source}-${item.id}`
        return <HistoryRow key={key} item={item} username={listUser} selected={openKey === key} busy={busy} onOpen={onOpen} />
      })}
      {limit < games.length && <button className="text-button" type="button" onClick={showMore}>Show more games</button>}
    </div>
  )
})
