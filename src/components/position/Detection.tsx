'use client'

import { useState, type KeyboardEvent } from 'react'
import { fromPlacement, pieceName, squareAt } from '../../position'
import type { ScanResult } from '../../screenshot'
import './detection.css'

type Props = {
  url: string
  detection: ScanResult['detection']
  orientation: 'white' | 'black'
  hidden: boolean
}

function boardView({ bounds, source }: Props['detection']) {
  // The estimated board can extend beyond a clipped screenshot.
  const padding = Math.max(bounds.width, bounds.height) * .06
  const x = Math.max(0, bounds.x - padding)
  const y = Math.max(0, bounds.y - padding)
  const right = Math.min(source.width, bounds.x + bounds.width + padding)
  const bottom = Math.min(source.height, bounds.y + bounds.height + padding)
  return { x, y, width: right - x, height: bottom - y }
}

export function DetectionOverlay({ url, detection, orientation, hidden }: Props) {
  const [zoomed, setZoomed] = useState(false)
  const [selected, setSelected] = useState(-1)
  const { bounds, source, placement, tiles } = detection
  const view = zoomed ? boardView(detection) : { x: 0, y: 0, ...source }
  const width = bounds.width / 8
  const height = bounds.height / 8
  const unit = Math.min(width, height)
  const inset = unit * .04
  const tag = unit * .26

  // The labels follow orientation corrections. The boxes stay in screenshot order.
  const pieces = fromPlacement(placement)
  const boxes = pieces.flatMap((piece, index) => {
    const { confidence, uncertain, unknown, alternative } = tiles[index]
    if (!piece && !uncertain && !unknown) return []
    const square = squareAt(orientation === 'black' ? 63 - index : index)
    const label = unknown ? '?' : piece ? (piece === piece.toUpperCase() ? 'w' : 'b') + piece.toUpperCase() : '—'
    // A flagged 97.97% must stay below the 98% review threshold.
    const percent = Math.floor(confidence * 1000) / 10
    const title = unknown ? `${square} · unknown, outside the photo` : `${square} · ${pieceName(piece)} · ${percent}% reader confidence${uncertain ? ' · flagged on scan' : ''}`
    const other = alternative ? ` · second choice ${pieceName(alternative.piece)} (${Math.floor(alternative.confidence * 100)}%)` : ''
    return [{ index, label, title: title + other, uncertain: uncertain || unknown, confidence, alternative }]
  })
  const count = pieces.filter(Boolean).length
  const flagged = boxes.filter(box => box.uncertain).length

  const closeCalls = boxes.flatMap((box, i) => box.alternative ? [i] : [])
    .sort((a, b) => boxes[a].confidence - boxes[b].confidence)
  const next = closeCalls.indexOf(selected) + 1

  function navigate(event: KeyboardEvent<SVGSVGElement>) {
    const total = boxes.length
    if (!total) return
    let next: number
    switch (event.key) {
      case 'Home': next = 0; break
      case 'End': next = total - 1; break
      case 'ArrowRight':
      case 'ArrowDown': next = (selected + 1) % total; break
      case 'ArrowLeft':
      case 'ArrowUp': next = selected <= 0 ? total - 1 : selected - 1; break
      default: return
    }
    event.preventDefault()
    event.stopPropagation()
    setSelected(next)
  }

  return (
    <details className="detection" id="detection" open hidden={hidden}>
      <summary>
        <span>{detection.rectified ? 'Corrected photo' : 'Screenshot detection'}</span>
        <span className="detection-count" id="detection-count">
          {count} {count === 1 ? 'piece' : 'pieces'}{flagged > 0 && ` · ${flagged} flagged on scan`}
        </span>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="m3 6 5 5 5-5" />
        </svg>
      </summary>
      <div className="detection-toolbar">
        <p id="detection-help">
          {detection.rectified ? 'Boxes show the initial predictions on the corrected photo.' : 'Boxes show the original scan.'} Check any dashed squares.
        </p>
        {closeCalls.length > 0 && <button type="button" className="small-button" aria-controls="detection-readout"
          onClick={() => setSelected(closeCalls[next] ?? -1)}>
          {next === closeCalls.length ? 'Finish review' : next ? 'Next close call' : 'Review close calls'} ({closeCalls.length})
        </button>}
        {!detection.rectified && <button id="detection-zoom" type="button" className="small-button" onClick={() => setZoomed(!zoomed)}>
          {zoomed ? 'Full screenshot' : 'Zoom to board'}
        </button>}
      </div>
      <svg id="detection-image" className="detection-image" role="listbox" tabIndex={0}
        aria-label="Detected pieces" aria-describedby="detection-help detection-readout"
        aria-activedescendant={selected >= 0 ? `detection-box-${selected}` : undefined}
        viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`} width={view.width} height={view.height}
        onKeyDown={navigate}>
        <image id="detection-photo" href={hidden ? undefined : url} {...source} aria-hidden="true" />
        <rect id="detection-outline" className="detection-outline" {...bounds} aria-hidden="true" />
        <g id="detection-squares">
          {boxes.map(({ index, label, title, uncertain }, i) => {
            const x = bounds.x + index % 8 * width + inset
            const y = bounds.y + Math.floor(index / 8) * height + inset
            return (
              <g key={index} id={`detection-box-${i}`} data-box={i} role="option" aria-label={`${label}, ${title}`}
                aria-selected={selected === i} className={uncertain ? 'detection-box uncertain-box' : 'detection-box'}
                transform={`translate(${x} ${y})`} onClick={event => {
                  event.currentTarget.ownerSVGElement?.focus({ preventScroll: true })
                  setSelected(i)
                }}>
                <title>{title}</title>
                {selected === i && (
                  <rect className="detection-halo" width={width - 2 * inset} height={height - 2 * inset} />
                )}
                <rect className="detection-square" width={width - 2 * inset} height={height - 2 * inset} />
                <rect className="detection-tag" width={tag * 1.55} height={tag} />
                <text className="detection-label" x={tag * .775} y={tag * .75} textAnchor="middle" fontSize={tag * .76}>
                  {label}
                </text>
              </g>
            )
          })}
        </g>
      </svg>
      <p id="detection-readout" className="detection-readout" aria-live="polite">
        {boxes[selected]?.title ?? 'Select a box or use the arrow keys to inspect its label and confidence.'}
      </p>
    </details>
  )
}
