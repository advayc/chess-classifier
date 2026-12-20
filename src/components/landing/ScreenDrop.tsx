'use client'

import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from 'react'
import { clipboardImage, screenshotError } from '../../screenshot'
import { usePendingScreenshot } from '../ScreenshotHandoff'
import styles from './Landing.module.css'

export function ScreenDrop({ children }: { children: ReactNode }) {
  const input = useRef<HTMLInputElement>(null)
  const pending = usePendingScreenshot()
  const router = useRouter()
  const [opening, startTransition] = useTransition()
  const [dragging, setDragging] = useState(false)
  const [error, setError] = useState<string>()

  const open = useCallback((file?: File) => {
    if (!file) return
    const message = screenshotError(file)
    setError(message)
    if (message) return
    pending.current = file
    startTransition(() => router.push('/position'))
  }, [pending, router])

  useEffect(() => {
    // Returning to the home page cancels any transfer interrupted by Back.
    pending.current = null
    const paste = (event: ClipboardEvent) => {
      const file = clipboardImage(event.clipboardData)
      if (file) {
        event.preventDefault()
        open(file)
      }
    }
    const over = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      setDragging(true)
    }
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) setDragging(false)
    }
    const drop = (event: DragEvent) => {
      setDragging(false)
      if (!event.dataTransfer?.files.length) return
      event.preventDefault()
      open(event.dataTransfer.files[0])
    }
    window.addEventListener('paste', paste)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('paste', paste)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [open, pending])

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
