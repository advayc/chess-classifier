'use client'

import { useEffectEvent, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import {
  clamp, cropSelection, dragCrop, initialCrop, MIN_CROP_SIZE, resizeCrop, type CropDraft, type CropRect,
} from '../../crop'
import './crop.css'

type Props = {
  url: string
  previous?: CropRect
  onScan: (crop: CropRect) => void
  onCancel: () => void
  onError: (message: string) => void
}

type Drag = { id: number; rect: DOMRect; start: { x: number; y: number } }

function point(event: PointerEvent, rect: DOMRect, { width, height }: CropDraft) {
  return {
    x: clamp((event.clientX - rect.left) * width / rect.width, width),
    y: clamp((event.clientY - rect.top) * height / rect.height, height),
  }
}

export function CropEditor({ url, previous, onScan, onCancel, onError }: Props) {
  const image = useRef<HTMLImageElement>(null)
  const drag = useRef<Drag | null>(null)
  const [crop, setCrop] = useState<CropDraft | null>(null)

  const initialize = useEffectEvent((source: HTMLImageElement | null) => {
    const selection = source && initialCrop(source.naturalWidth, source.naturalHeight, previous)
    if (selection) setCrop(selection)
    else onError('Couldn’t open the crop. Try a different image.')
  })

  useLayoutEffect(() => {
    const source = image.current!
    let active = true
    drag.current = null
    setCrop(null)
    source.decode().then(
      () => { if (active) initialize(source) },
      () => { if (active) initialize(null) },
    )
    return () => { active = false }
  }, [url])

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (!crop || event.button !== 0 || drag.current) return
    const rect = image.current!.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { id: event.pointerId, rect, start: point(event, rect, crop) }
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current
    if (crop && active?.id === event.pointerId) {
      setCrop(dragCrop(crop, active.start, point(event, active.rect, crop)))
    }
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id === event.pointerId) drag.current = null
  }

  const limit = crop ? Math.min(crop.width, crop.height) : 0
  const min = limit ? Math.ceil(1000 * MIN_CROP_SIZE / limit) : 1000
  const travelX = crop ? crop.width - crop.side : 0
  const travelY = crop ? crop.height - crop.side : 0

  return (
    <div id="crop-editor" className="crop-editor" tabIndex={-1} onKeyDown={event => {
      if (event.key === 'Escape') onCancel()
    }}>
      <div id="crop-image-wrap" className="crop-image-wrap" aria-busy={!crop}
        onPointerDown={begin} onPointerMove={move}
        onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}>
        <img id="crop-image" ref={image} src={url} alt="Image to crop" draggable={false} />
        <div id="crop-rect" className="crop-rect" hidden={!crop} style={crop ? {
          left: `${crop.x / crop.width * 100}%`, top: `${crop.y / crop.height * 100}%`,
          width: `${crop.side / crop.width * 100}%`, height: `${crop.side / crop.height * 100}%`,
        } : undefined} />
      </div>
      <div className="crop-sliders">
        <label>Horizontal
          <input id="crop-x" type="range" min="0" max="1000" disabled={!travelX}
            aria-valuetext={crop ? `${Math.round(crop.x)} pixels from the left edge` : undefined}
            value={crop && travelX ? Math.round(1000 * crop.x / travelX) : 0}
            onInput={event => crop && setCrop({ ...crop, x: travelX * event.currentTarget.valueAsNumber / 1000 })} />
        </label>
        <label>Vertical
          <input id="crop-y" type="range" min="0" max="1000" disabled={!travelY}
            aria-valuetext={crop ? `${Math.round(crop.y)} pixels from the top edge` : undefined}
            value={crop && travelY ? Math.round(1000 * crop.y / travelY) : 0}
            onInput={event => crop && setCrop({ ...crop, y: travelY * event.currentTarget.valueAsNumber / 1000 })} />
        </label>
        <label>Size
          <input id="crop-size" type="range" min={min} max="1000" disabled={min === 1000}
            aria-valuetext={crop ? `${Math.round(crop.side)} pixels per side` : undefined}
            value={crop ? Math.max(min, Math.round(1000 * crop.side / limit)) : 1000}
            onInput={event => {
              const value = event.currentTarget.valueAsNumber
              if (crop) setCrop(resizeCrop(crop, value === min ? MIN_CROP_SIZE : limit * value / 1000))
            }} />
        </label>
      </div>
      <div className="crop-actions">
        <button type="button" id="cancel-crop" className="small-button" autoFocus onClick={onCancel}>Cancel</button>
        <button type="button" id="scan-crop" className="primary-button" disabled={!crop}
          onClick={() => crop && onScan(cropSelection(crop))}>Scan crop</button>
      </div>
    </div>
  )
}
