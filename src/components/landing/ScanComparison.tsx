'use client'

import { useState, type KeyboardEvent } from 'react'
import { EXAMPLE_SCREENSHOT } from '../../screenshot'
import { Arrow } from './Marks'
import styles from './ScanComparison.module.css'
import example from './scan-example.json'

type Bounds = { x: number, y: number, width: number, height: number, imageWidth: number, imageHeight: number }
type Square = { name: string, label: string, src: string, symbol: number }
type Props = { squares: Square[], placement: string, initial: number, bounds: Bounds }

function crop(bounds: Bounds, index?: number) {
  const zoom = index === undefined ? 1 : 8
  const column = (index ?? 0) % 8
  const row = Math.floor((index ?? 0) / 8)
  return {
    width: `${bounds.imageWidth / bounds.width * zoom * 100}%`,
    height: `${bounds.imageHeight / bounds.height * zoom * 100}%`,
    left: `${-(bounds.x / bounds.width * zoom + column) * 100}%`,
    top: `${-(bounds.y / bounds.height * zoom + row) * 100}%`,
  }
}

function TileRead({ square, bounds, index }: { square: Square, bounds: Bounds, index: number }) {
  return (
    <div className={styles.pipeline} aria-hidden="true">
      <div>
        <div className={styles.crop}>
          <img src={EXAMPLE_SCREENSHOT} style={crop(bounds, index)} alt="" loading="lazy" draggable="false" />
        </div>
        Original
      </div>
      <Arrow />
      <div>
        <div className={styles.sample}>
          <img src="/runtime/bettertile-samples.png" alt="" loading="lazy" draggable="false"
            style={{ objectPosition: `center ${100 * index / 63}%` }} />
        </div>
        32 × 32
      </div>
      <Arrow />
      <div>
        <div className={styles.output}>
          {square.src && <img src={square.src} width="96" height="96" alt="" loading="lazy" draggable="false" />}
        </div>
        Result
      </div>
    </div>
  )
}

function note(square: Square, symbol: string) {
  if (!square.src) {
    return symbol === '1'
      ? `The 1 below marks a single empty square on ${square.name}.`
      : `The ${symbol} below stands for a row of ${symbol} empty squares, including ${square.name}.`
  }
  const letter = symbol === symbol.toUpperCase() ? 'uppercase' : 'lowercase'
  return `In FEN, the ${letter} ${symbol} below represents the ${square.label.toLowerCase()} on ${square.name}.`
}

export function ScanComparison({ squares, placement, initial, bounds }: Props) {
  const [position, setPosition] = useState(false)
  const [selected, setSelected] = useState(initial)
  const square = squares[selected]
  const offset = square.symbol

  function navigate(event: KeyboardEvent<HTMLButtonElement>) {
    const { key } = event
    const column = selected % 8
    const step = { ArrowUp: -8, ArrowDown: 8, ArrowLeft: column ? -1 : 0, ArrowRight: column < 7 ? 1 : 0 }[key]
    if (step === undefined) return
    event.preventDefault()
    const next = selected + step
    if (!squares[next]) return
    setSelected(next)
    event.currentTarget.parentElement?.querySelectorAll('button')[next].focus()
  }

  return (
    <div className={styles.wrapper}>
      <figure className={styles.inspector} aria-label="Inspect BetterTile’s example scan">
        <div className={styles.toolbar} role="group" aria-label="Board view">
          <button type="button" aria-pressed={!position} onClick={() => setPosition(false)}>Screenshot</button>
          <button type="button" aria-pressed={position} onClick={() => setPosition(true)}>Position</button>
          <span>Select a square.</span>
        </div>
        <div className={styles.board} data-position={position} role="radiogroup" aria-label="Select a square to inspect">
          <img src={EXAMPLE_SCREENSHOT} style={crop(bounds)} className={styles.capture} alt="" loading="lazy" draggable="false" />
          {squares.map(({ name, label, src }, index) => (
            <button type="button" key={name} role="radio" aria-label={`${name}, ${label}`}
              tabIndex={index === selected ? 0 : -1} aria-checked={index === selected}
              style={position ? { backgroundColor: (index + Math.floor(index / 8)) % 2 ? example.dark : example.light } : undefined}
              data-dark={(index + Math.floor(index / 8)) % 2 === 1}
              onKeyDown={navigate} onClick={() => setSelected(index)}>
              {position && <>
                {index % 8 === 0 && <span className={styles.rank}>{name[1]}</span>}
                {index >= 56 && <span className={styles.file}>{name[0]}</span>}
                {src && <img alt="" src={src} width="64" height="64" draggable="false" />}
              </>}
            </button>
          ))}
        </div>
        <figcaption className={styles.details}>
          <div className={styles.readout}>
            <h3 aria-live="polite" aria-atomic="true">{square.label} on <span>{square.name}</span></h3>
            <TileRead bounds={bounds} index={selected} square={square} />
            <p>{note(square, placement[offset])}</p>
            <div className={styles.notation}>
              <span>Piece placement (FEN)</span>
              <code>{placement.slice(0, offset)}<mark>{placement[offset]}</mark>{placement.slice(offset + 1)}</code>
            </div>
          </div>
          <a href="/position?example=bishop" className={styles.run}>Scan this example <Arrow /></a>
        </figcaption>
      </figure>
    </div>
  )
}
