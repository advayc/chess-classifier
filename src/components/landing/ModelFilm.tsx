'use client'

import { useRef } from 'react'
import styles from './Landing.module.css'

const film = '/runtime/bettertile-comparison.mp4'

export function ModelFilm() {
  const dialog = useRef<HTMLDialogElement>(null)
  const player = useRef<HTMLVideoElement>(null)

  return (
    <>
      <a href={film} aria-haspopup="dialog"
        onClick={event => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !dialog.current?.showModal) return
          event.preventDefault()
          dialog.current.showModal()
          // Native controls remain available when the browser blocks playback.
          player.current?.play().catch(() => {})
        }}>
        Watch the comparison
        <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path d="M5 3l12 7-12 7z" />
        </svg>
      </a>
      <dialog className={styles.film} ref={dialog} aria-labelledby="film-heading"
        onClose={() => player.current?.pause()}
        onClick={event => { if (event.target === event.currentTarget) dialog.current?.close() }}>
        <div>
          <div>
            <h3 id="film-heading">BetterTile 0.3 and 0.4</h3>
            <button type="button" onClick={() => dialog.current?.close()} aria-label="Close comparison">
              <svg width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <path d="M3 3l14 14M3 17 17 3" />
              </svg>
            </button>
          </div>
          <video ref={player} controls playsInline preload="none" src={film} aria-describedby="film-description" />
          <p id="film-description">The two readers see the same cursor, painted knight and bishop behind an arrow. The scans play at quarter speed. Each tap marks a finished scan.</p>
        </div>
      </dialog>
    </>
  )
}
