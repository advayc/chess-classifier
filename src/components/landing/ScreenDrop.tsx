'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react'
import { screenshotError } from '../../screenshot'
import { useFileDrop } from '../useFileDrop'
import { usePendingScreenshot } from '../ScreenshotHandoff'
import styles from './Landing.module.css'

export function ScreenDrop({ children }: { children: ReactNode }) {
  const input = useRef<HTMLInputElement>(null)
  const pending = usePendingScreenshot()
  const router = useRouter()
  const [opening, startTransition] = useTransition()
  const dragging = useFileDrop(open)
  const [error, setError] = useState<string>()

  function open(file?: File) {
    if (!file) return
    const message = screenshotError(file)
    setError(message)
    if (message) return
    pending.current = file
    startTransition(() => router.push('/position'))
  }

  useEffect(() => {
    // Returning to the home page cancels any transfer interrupted by Back.
    pending.current = null
  }, [pending])

  return (
    <div className={styles.drop} data-dragging={dragging}>
      {children}
      <input type="file" ref={input} hidden accept="image/png,image/jpeg,image/webp,image/bmp,image/gif"
        onChange={event => {
          open(event.currentTarget.files?.[0])
          event.currentTarget.value = ''
        }} />
      <button className={styles.choose} type="button" onClick={() => input.current?.click()} disabled={opening}>
        <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M10 13V2m-5 5 5-5 5 5M3 12v5h14v-5" />
        </svg>
        {opening ? 'Opening position…' : dragging ? 'Drop to scan this board' :
          <span>Drop, paste or <strong>choose a screenshot</strong></span>}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}
