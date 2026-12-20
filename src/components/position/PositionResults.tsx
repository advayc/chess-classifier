import { useEffect, useMemo, useState } from 'react'
import { gameResults, positionKey, uciMove } from '../../game'
import { lineNotation } from '../../position'
import type { EngineInfo, GameRecord, Move, OpeningRow, OpeningSample } from '../../types'
import type { PositionEngine } from './usePositionEngine'

const labels = ['White wins', 'Draws', 'Black wins']
const names = ['White', 'Draw', 'Black']
const kinds = ['white', 'draw', 'black']

function outcomePercentages(counts: number[]): number[] | null {
  const total = counts.reduce((sum, count) => sum + count, 0)
  if (!total) return null
  const exact = counts.map(count => count * 100 / total)
  const rounded = exact.map(Math.floor)
  const remainder = 100 - rounded.reduce((sum, count) => sum + count, 0)
  const order = [0, 1, 2].sort((a, b) => (exact[b] - rounded[b]) - (exact[a] - rounded[a]))
  for (const index of order.slice(0, remainder)) rounded[index]++
  return rounded
}

function OutcomeBar({ counts }: { counts: number[] }) {
  const percentages = outcomePercentages(counts)
  if (!percentages) return null
  const description = percentages.map((value, index) => `${labels[index]} ${value}%`).join(', ')
  return (
    <span role="img" className="outcome-bar" aria-label={description} title={description}>
      {percentages.map((value, i) => value > 0 && (
        <span key={i} className={`outcome-segment ${kinds[i]}`} style={{ flexBasis: `${value}%` }} aria-hidden="true">
          {value >= 42 ? `${names[i]} ${value}%` : value >= 16 ? `${value}%` : null}
        </span>
      ))}
    </span>
  )
}

export function resultScore(info: EngineInfo, turn: 'w' | 'b') {
  const score = (turn === 'w' ? 1 : -1) * info.score
  if (info.type === 'mate') return `${score < 0 ? '−' : '+'}M${Math.abs(score)}`
  if (!score) return '0.00'
  return `${score < 0 ? '−' : '+'}${(Math.abs(score) / 100).toFixed(2)}`
}

export function PositionResults({ search, deeper }: { search: PositionEngine; deeper: () => void }) {
  const result = search.result
  if (!result?.lines.length) return <div id="results" hidden />
  return (
    <section id="results" className="panel results-panel" aria-labelledby="results-heading">
      <div className="result-title">
        <h2 id="results-heading" tabIndex={-1}>Engine lines</h2>
        {!result.running && result.lines[0].info.type !== 'mate' && (
          <button id="deeper" type="button" className="text-button" onClick={deeper}>Keep searching</button>
        )}
      </div>
      {result.lines.some(({ info }) => info.wdl) && <p className="outcome-caption">Estimated outcomes for White, a draw and Black</p>}
      <div id="move-list" className="move-list">
        {result.lines.map(({ moves, info }, index) => (
          <button type="button" key={info.pv[0]} className="move-row" aria-pressed={result.selected === index} onClick={() => search.select(index)}>
            <span className="move-heading">
              <span className="move-rank">{index ? `Alternative ${index}` : result.running ? 'Leading move' : 'Best move'}</span>
              <strong>{moves[0].san}</strong>
              <span className="move-score" title="Evaluation from White’s perspective">{resultScore(info, result.turn)}</span>
            </span>
            <span className="move-sequence" title={lineNotation(moves)}>{lineNotation(moves.slice(0, 8))}</span>
            {info.wdl && <OutcomeBar counts={result.turn === 'w' ? info.wdl : [...info.wdl].reverse()} />}
          </button>
        ))}
      </div>
    </section>
  )
}

const numbers = new Intl.NumberFormat()
const total = ([, white, draw, black]: OpeningRow) => white + draw + black

export function OpeningResults({ fen, games, moves, preview, onPlay }: {
  fen: string; games: GameRecord[]; moves: Move[]; preview: boolean; onPlay: (move: Move) => void
}) {
  const [sample, setSample] = useState<OpeningSample>()
  const [error, setError] = useState(false)
  const [open, setOpen] = useState(false)
  const key = positionKey(fen)
  const imported = useMemo(() => open ? gameResults(games, key) : [], [open, games, key])
  const legal = useMemo(() => new Map(moves.map(move => [uciMove(move), move])), [moves])
  const rows = (imported.length ? imported : sample?.positions[key] ?? [])
    .filter(([uci]) => legal.has(uci)).sort((a, b) => total(b) - total(a)).slice(0, 5)

  useEffect(() => {
    if (!open || sample || imported.length) return
    let current = true
    setError(false)
    import('../../opening-sample.json')
      .then(({ default: data }) => { if (current) setSample(data as unknown as OpeningSample) })
      .catch(() => { if (current) setError(true) })
    return () => { current = false }
  }, [open, sample, imported.length])

  return (
    <details className="game-results" id="game-results" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>Historical game results</summary>
      {rows.length ? (
        <>
          <p className="outcome-caption">{imported.length ? 'Finished games in your imported PGN' :
            `Lichess sample · ${numbers.format(sample?.games ?? 0)} rated games · Oct 2025`}</p>
          <table>
            <thead><tr><th>Move</th><th>Games</th><th>Outcomes</th></tr></thead>
            <tbody>
              {rows.map(row => {
                const [uci, ...counts] = row
                const move = legal.get(uci)!
                return (
                  <tr key={uci}>
                    <td><button type="button" className="text-button" disabled={preview} onClick={() => onPlay(move)} aria-label={`Play ${move.san}`}>{move.san}</button></td>
                    <td>{numbers.format(total(row))}</td>
                    <td><OutcomeBar counts={counts} /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </>
      ) : <p className="inline-message" role="status">{sample ? 'No sample games reached this position.' : error ? 'Could not load the sample games.' : 'Loading results…'}</p>}
    </details>
  )
}
