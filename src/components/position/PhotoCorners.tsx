'use client'

import { useRef, useState, type PointerEvent } from 'react'
import { photoProjection } from '@advayc/bettertile/projection'
import type { PhotoCorner } from '../../screenshot'
import './crop.css'

type Props = {
  url: string
  previous?: PhotoCorner[]
  onScan: (corners: PhotoCorner[]) => void
  onCancel: () => void
  onError: (message: string) => void
}

const names = ['a8', 'h8', 'h1', 'a1']
const frame = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
const arrows: Record<string, number[]> = { ArrowUp: [0, -1], ArrowRight: [1, 0], ArrowDown: [0, 1], ArrowLeft: [-1, 0] }

function gridLines(project: (u: number, v: number) => PhotoCorner) {
  const line = (a: PhotoCorner, b: PhotoCorner) => 'M' + a.x + ',' + a.y + 'L' + b.x + ',' + b.y
  return Array.from({ length: 7 }, (_, i) => {
    const t = (i + 1) / 8
    return line(project(t, 0), project(t, 1)) + line(project(0, t), project(1, t))
  }).join('')
}

export function PhotoCorners({ url, previous, onScan, onCancel, onError }: Props) {
  const image = useRef<HTMLImageElement>(null)
  const drag = useRef<{ id: number; start: PhotoCorner; point: PhotoCorner; rect: DOMRect } | null>(null)
  const [ratio, setRatio] = useState(0)
  const [corners, setCorners] = useState(previous ?? frame)
  const [space, setSpace] = useState(.15)
  const outside = Math.max(0, ...corners.flatMap(({ x, y }) => [-x, -y, x - 1, y - 1]))
  const margin = Math.max(space, outside)
  const span = 1 + margin * 2
  const percent = (value: number) => (value + margin) * 100 / span + '%'
  const project = photoProjection(corners)

  // A tight rectangular crop can omit whole files or ranks on either side.
  const missing = Math.round(8 * (1 - Math.min(ratio, 1 / ratio)))
  const tight = missing > 0 && missing <= 4 && Math.abs(Math.min(ratio, 1 / ratio) - (8 - missing) / 8) < .015
  function extend(start: boolean) {
    const extra = missing / (8 - missing)
    const offset = (v: number) => v * (1 + extra) - (start ? extra : 0)
    setCorners(frame.map(({ x, y }) => ratio < 1 ? { x: offset(x), y } : { x, y: offset(y) }))
    setSpace(Math.min(1, extra + .05))
  }

  function move(index: number, x: number, y: number) {
    const limit = (v: number) => Math.max(-margin, Math.min(1 + margin, v))
    setCorners(corners.map((corner, i) => i === index ? { x: limit(x), y: limit(y) } : corner))
  }

  function release(event: PointerEvent) {
    if (drag.current?.id === event.pointerId) drag.current = null
  }

  return (
    <div id="crop-editor" className="crop-editor" tabIndex={-1} onKeyDown={event => {
      if (event.key === 'Escape') onCancel()
    }}>
      <div className="corner-pad">
        <div className="corner-stage" id="crop-image-wrap" style={{
          aspectRatio: ratio || 1, maxWidth: ratio ? `${ratio * 56}svh` : undefined,
        }}>
          <img id="crop-image" ref={image} src={url} draggable={false} alt="Original board photo"
            style={{ left: percent(0), top: percent(0), width: 100 / span + '%' }}
            onLoad={event => setRatio(event.currentTarget.naturalWidth / event.currentTarget.naturalHeight)}
            onError={() => onError('Couldn’t open the photo. Try a different image.')} />
          {ratio > 0 && <>
            <svg aria-hidden="true" viewBox={`${-margin} ${-margin} ${span} ${span}`} preserveAspectRatio="none">
              {project && <path d={gridLines(project)} stroke="white" strokeOpacity=".75" strokeWidth="1" />}
              <polygon points={corners.map(p => `${p.x},${p.y}`).join(' ')} stroke={project ? 'white' : '#ff7557'} strokeWidth="2" />
            </svg>
            {corners.map(({ x, y }, i) => (
              <button key={names[i]} type="button" className="corner-handle" autoFocus={i === 0}
                style={{ left: percent(x), top: percent(y) }}
                aria-label={`Move ${names[i]} corner, ${Math.round(100 * x)}% across, ${Math.round(100 * y)}% down`}
                onKeyDown={event => {
                  const vector = arrows[event.key]
                  if (!vector) return
                  event.preventDefault()
                  const step = event.shiftKey ? .025 : .0025
                  move(i, x + vector[0] * step, y + vector[1] * step)
                }}
                onPointerDown={event => {
                  if (event.button !== 0 || drag.current) return
                  event.currentTarget.setPointerCapture(event.pointerId)
                  drag.current = {
                    id: event.pointerId, point: { x, y }, rect: image.current!.getBoundingClientRect(),
                    start: { x: event.clientX, y: event.clientY },
                  }
                }}
                onPointerMove={event => {
                  const active = drag.current
                  if (active?.id !== event.pointerId) return
                  move(i, active.point.x + (event.clientX - active.start.x) / active.rect.width,
                    active.point.y + (event.clientY - active.start.y) / active.rect.height)
                }}
                onPointerUp={release} onPointerCancel={release} onLostPointerCapture={release}>
                <span style={{ top: y < .5 ? '-.3rem' : 'auto', bottom: y < .5 ? 'auto' : '-.3rem' }}>{names[i]}</span>
              </button>
            ))}
          </>}
        </div>
      </div>
      <div className="corner-tools">
        <label>Extra space
          <input type="range" min="0" max="100" value={Math.round(100 * margin)}
            onChange={event => setSpace(event.currentTarget.valueAsNumber / 100)} />
        </label>
        <button type="button" className="text-button" onClick={() => setCorners([...corners.slice(1), corners[0]])}>Turn grid 90°</button>
        <button type="button" className="text-button" onClick={() => { setCorners(frame); setSpace(.15) }}>Reset</button>
      </div>
      {tight && <div className="corner-tools">
        <span>Extend a tight crop by {missing} {missing === 1 ? 'square' : 'squares'}</span>
        <button type="button" className="text-button" onClick={() => extend(true)}>{ratio < 1 ? 'Left' : 'Top'}</button>
        <button type="button" className="text-button" onClick={() => extend(false)}>{ratio < 1 ? 'Right' : 'Bottom'}</button>
      </div>}
      <p className="inline-message" role="status">{!project ? 'Separate the four corners so the edges don’t cross.' :
        outside > 0 ? 'A question mark will flag squares the camera missed.' :
          'Match a8 to the far left corner as seen from White’s side. Increase extra space to place corners outside the photo.'}</p>
      <div className="crop-actions">
        <button type="button" id="cancel-crop" className="small-button" autoFocus onClick={onCancel}>Cancel</button>
        <button type="button" id="scan-crop" className="primary-button" disabled={!ratio || !project}
          onClick={() => onScan(corners)}>Scan aligned board</button>
      </div>
    </div>
  )
}
