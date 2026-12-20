import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../Icon'
import { DEFAULT_LIMIT, detectImport, type GameColor, type GameFilter, type GameLimit, type GameSpeed } from '../../review/import-games'
import { operaGame } from '../../review/opera-game'
import { Arrow } from '../landing/Marks'
import { openingChance, operaReview } from '../landing/opera-review'

const operaChances = [openingChance, ...operaReview.map(move => move[1])]
const trace = operaChances.map((chance, i) => `${(i * 99 / (operaChances.length - 1)).toFixed(1)},${(44 - chance * .4).toFixed(1)}`).join(' ')

function OperaExample() {
  return (
    <>
      <svg className="opera-trace" aria-hidden="true" viewBox="0 0 99 48" fill="none">
        <path d="M0 24H99" stroke="var(--border)" />
        <polygon points={`0,24 ${trace} 99,24`} fill="currentColor" opacity=".12" />
        <polyline points={trace} stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
      <span>
        <span>Try the Opera Game</span>
        <small>Paul Morphy · Paris, 1858</small>
      </span>
      <Arrow />
    </>
  )
}

const LIMIT_OPTIONS: Record<GameLimit['by'], { value: string; label: string; limit: GameLimit }[]> = {
  games: [
    ...[50, 100, 250, 500].map(count => ({ value: String(count), label: String(count), limit: { by: 'games', count } as GameLimit })),
    { value: 'all', label: 'All', limit: { by: 'games', count: Infinity } },
  ],
  time: [
    { value: '7', label: 'Week', limit: { by: 'time', days: 7 } },
    { value: '30', label: 'Month', limit: { by: 'time', days: 30 } },
    { value: '90', label: '3 months', limit: { by: 'time', days: 90 } },
    { value: '365', label: 'Year', limit: { by: 'time', days: 365 } },
    { value: 'all', label: 'All time', limit: { by: 'time', days: Infinity } },
  ],
}

function limitValue(limit: GameLimit): string {
  const amount = limit.by === 'games' ? limit.count : limit.days
  return Number.isFinite(amount) ? String(amount) : 'all'
}

function filterSummary(limit: GameLimit, speed: GameSpeed, color: GameColor) {
  const range = limit.by === 'games'
    ? Number.isFinite(limit.count) ? `Last ${limit.count} games` : 'All games'
    : Number.isFinite(limit.days) ? `Last ${limit.days} days` : 'All time'
  return [range, speed === 'all' ? '' : speed, color === 'either' ? '' : color].filter(Boolean).join(' · ')
}

export function moreLabel(limit: GameLimit): string {
  if (limit.by === 'games') return Number.isFinite(limit.count) ? `Load ${limit.count} more` : 'Load more games'
  return `Load previous ${LIMIT_OPTIONS.time.find(option => option.limit.by === 'time' && option.limit.days === limit.days)?.label.toLowerCase() ?? `${limit.days} days`}`
}

type ImportSource = 'lichess' | 'chesscom' | 'pgn' | 'file'
const USERNAME_STORAGE_KEY = 'bettertile-usernames'

export function saveUsername(site: 'chesscom' | 'lichess', username: string) {
  try { localStorage.setItem(USERNAME_STORAGE_KEY, JSON.stringify({ ...savedUsernames(), [site]: username })) } catch { /* Private browsing */ }
}

function savedUsernames(): Partial<Record<'lichess' | 'chesscom', string>> {
  try {
    const saved = JSON.parse(localStorage.getItem(USERNAME_STORAGE_KEY) || localStorage.getItem('quiet-square-usernames') || '{}')
    return {
      lichess: typeof saved?.lichess === 'string' ? saved.lichess : undefined,
      chesscom: typeof saved?.chesscom === 'string' ? saved.chesscom : undefined,
    }
  } catch { return {} }
}

function ChoiceRow<T extends string>({ label, value, options, onChange }: {
  label: string
  value: T
  options: { value: T; label: string; icon?: 'chesscom' | 'lichess' }[]
  onChange: (value: T) => void
}) {
  const groupId = `import-${label.toLowerCase().replace(/\s+/g, '-')}`
  return (
    <div className="choice-setup">
      <span className="choice-label" id={groupId}>{label}</span>
      <div className="choice-row" role="group" aria-labelledby={groupId}>
        {options.map(option => (
          <button
            key={option.value}
            type="button"
            className="choice-button"
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
          >
            {option.icon ? (
              <span className={`brand-mark ${option.icon}`}><Icon name={option.icon} size={16} /></span>
            ) : null}
            {option.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export type ReviewRequest = { input: string | File; source: ImportSource; filter: GameFilter; limit: GameLimit }

export function ReviewImport({ visible, busy, parseProgress, error, clearError, onCancel, onLoad }: {
  visible: boolean
  busy: boolean
  parseProgress: string
  error: string
  clearError: () => void
  onCancel: () => void
  onLoad: (request: ReviewRequest) => void
}) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [limit, setLimit] = useState<GameLimit>(DEFAULT_LIMIT)
  const [query, setQuery] = useState('')
  const [source, setSource] = useState<ImportSource>('chesscom')
  const hasQuery = useMemo(() => /\S/.test(query), [query])
  const directGame = useMemo(() => {
    if (source === 'pgn' || source === 'file') return false
    const parsed = detectImport(query)
    return 'kind' in parsed && (parsed.kind === 'lichess-game' || parsed.kind === 'chesscom-game')
  }, [query, source])
  const [exampleSource, setExampleSource] = useState<ImportSource | null>(null)
  const drafts = useRef<Partial<Record<ImportSource, string>>>({})
  const [speed, setSpeed] = useState<GameSpeed>('all')
  const [color, setColor] = useState<GameColor>('either')

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('example') === 'opera') {
      setExampleSource('chesscom')
      setSource('pgn')
      setQuery(operaGame)
      return
    }
    const username = savedUsernames().chesscom
    if (username) setQuery(current => current || username)
  }, [])

  function changeSource(next: ImportSource) {
    clearError()
    if (!exampleSource) drafts.current[source] = query
    setExampleSource(null)
    setSource(next)
    setQuery(drafts.current[next] ?? (next === 'chesscom' || next === 'lichess' ? savedUsernames()[next] : '') ?? '')
  }

  function toggleExample() {
    if (exampleSource) {
      changeSource(exampleSource)
      return
    }
    drafts.current[source] = query
    setExampleSource(source)
    setSource('pgn')
    setQuery(operaGame)
    clearError()
  }

  function send(input: string | File) {
    onLoad({ input, source, filter: { speed, color }, limit })
  }

  function onImport(event: React.FormEvent) {
    event.preventDefault()
    if (busy) return
    if (source === 'file') {
      fileInput.current?.click()
      return
    }
    send(query)
  }

  // Keep the drafts when a game is open without mounting a second form.
  if (!visible) return null

  return (
    <section className="panel">
      <form className="source-form" onSubmit={onImport}>
        <div className="workspace-intro">
          <h2>Game review<span>.</span></h2>
          <p>Find turning points in your games and explore Stockfish’s best moves.</p>
        </div>
        <ChoiceRow
          label="Import from"
          value={source}
          onChange={next => { if (next !== source) changeSource(next) }}
          options={[
            { value: 'chesscom', label: 'Chess.com', icon: 'chesscom' },
            { value: 'lichess', label: 'Lichess', icon: 'lichess' },
            { value: 'pgn', label: 'PGN' },
            { value: 'file', label: 'File' },
          ]}
        />
        {source === 'file' ? (
          <button type="button" className="primary-button" disabled={busy} onClick={() => fileInput.current?.click()}>
            {busy ? parseProgress || 'Loading…' : 'Choose PGN file'}
          </button>
        ) : (
          <>
            <label htmlFor="review-import">
              {source === 'pgn' ? 'PGN' : source === 'lichess' ? 'Lichess username or game URL' : 'Chess.com username or game URL'}
            </label>
            {source === 'pgn' ? (
              <textarea
                id="review-import"
                rows={4}
                value={query}
                onChange={event => setQuery(event.target.value)}
                placeholder="Paste one or more games"
                spellCheck={false}
              />
            ) : (
              <input
                id="review-import"
                type="text"
                value={query}
                onChange={event => setQuery(event.target.value)}
                onKeyDown={event => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault()
                    if (!busy && hasQuery) event.currentTarget.form?.requestSubmit()
                  }
                }}
                placeholder={source === 'lichess' ? 'Username or lichess.org/…' : 'Username or chess.com/…'}
                spellCheck={false}
                autoComplete="off"
              />
            )}
            {source === 'pgn' || directGame ? null : (
              <details className="review-filters">
                <summary>
                  Game filters
                  <span className="review-filter-summary">{filterSummary(limit, speed, color)}</span>
                </summary>
                <ChoiceRow
                  label="Speed"
                  value={speed}
                  onChange={setSpeed}
                  options={[
                    { value: 'all', label: 'All' },
                    { value: 'bullet', label: 'Bullet' },
                    { value: 'blitz', label: 'Blitz' },
                    { value: 'rapid', label: 'Rapid' },
                    { value: 'classical', label: 'Classical' },
                  ]}
                />
                <ChoiceRow
                  label="Limit by"
                  value={limit.by}
                  onChange={by => setLimit(by === limit.by ? limit : by === 'games' ? DEFAULT_LIMIT : LIMIT_OPTIONS.time[1].limit)}
                  options={[
                    { value: 'games', label: 'Games' },
                    { value: 'time', label: 'Time' },
                  ]}
                />
                <ChoiceRow
                  label={limit.by === 'games' ? 'Last games' : 'Last'}
                  value={limitValue(limit)}
                  onChange={value => setLimit(LIMIT_OPTIONS[limit.by].find(option => option.value === value)!.limit)}
                  options={LIMIT_OPTIONS[limit.by].map(({ value, label }) => ({ value, label }))}
                />
                <ChoiceRow
                  label="Played as"
                  value={color}
                  onChange={setColor}
                  options={[
                    { value: 'either', label: 'Either' },
                    { value: 'white', label: 'White' },
                    { value: 'black', label: 'Black' },
                  ]}
                />
              </details>
            )}
            <button type="submit" className="primary-button" disabled={busy || !hasQuery}>
              {busy ? parseProgress || 'Loading…'
                : source === 'pgn' ? 'Review PGN' : directGame ? 'Review game' : 'Load games'}
            </button>
          </>
        )}
        {busy ? (
          <button type="button" className="text-button" onClick={onCancel}>Cancel</button>
        ) : null}
        <input
          ref={fileInput}
          type="file"
          accept=".pgn,.txt,application/x-chess-pgn,text/plain"
          hidden
          onChange={event => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (!file || busy) return
            send(file)
          }}
        />
        <button type="button" className={exampleSource ? 'text-button example-return' : 'review-example'} onClick={toggleExample} disabled={busy}>
          {exampleSource ? 'Back to import' : <OperaExample />}
        </button>
        {error ? <p className="inline-message error" role="alert">{error}</p> : null}
      </form>
    </section>
  )
}
