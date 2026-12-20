'use client'

import { usePathname, useRouter } from 'next/navigation'
import { startTransition, useEffect, useRef, useState } from 'react'
import { icon } from '../icons'
import { clipboardImage, EXAMPLE_SCREENSHOT, SCREENSHOT_EVENT } from '../screenshot'
import { ReviewApp } from './ReviewApp'
import { usePendingScreenshot } from './ScreenshotHandoff'

type Theme = 'light' | 'dark'
type Mode = 'review' | 'position'

const POSITION_SRC = '/legacy.html?embed=1'
const TITLES: Record<Mode, string> = {
  review: 'Chess Engine · Game review',
  position: 'Chess Engine · Position analysis',
}

function useTheme() {
  const [theme, setTheme] = useState<Theme>('dark')
  useEffect(() => {
    try {
      const stored = localStorage.getItem('quiet-square-theme')
      if (stored === 'light' || stored === 'dark') setTheme(stored)
    } catch { /* ignore */ }
  }, [])
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try { localStorage.setItem('quiet-square-theme', theme) } catch { /* ignore */ }
  }, [theme])
  return { theme, toggle: () => setTheme(theme === 'dark' ? 'light' : 'dark') }
}

function sendScreenshot(frame: HTMLIFrameElement, image: File): boolean {
  const target = frame.contentWindow
  if (!target || frame.contentDocument?.documentElement.dataset.positionReady !== 'true') return false
  target.dispatchEvent(new CustomEvent(SCREENSHOT_EVENT, { detail: image }))
  return true
}

function PositionFrame({ theme, active }: { theme: Theme; active: boolean }) {
  const frameRef = useRef<HTMLIFrameElement>(null)
  const pendingScreenshot = usePendingScreenshot()
  const userImage = useRef(false)
  const [page, setPage] = useState<HTMLElement | null>(null)
  const [exampleFailed, setExampleFailed] = useState(false)

  useEffect(() => {
    const frame = frameRef.current
    if (!frame) return
    const connect = () => {
      if (frame.contentDocument?.readyState !== 'complete') return
      setPage(frame.contentDocument?.querySelector<HTMLElement>('main') ?? null)
      const image = pendingScreenshot.current
      if (image && sendScreenshot(frame, image)) {
        pendingScreenshot.current = null
        userImage.current = true
      }
    }
    frame.addEventListener('load', connect)
    connect()
    return () => frame.removeEventListener('load', connect)
  }, [pendingScreenshot])

  useEffect(() => {
    const frame = frameRef.current
    if (!frame || !page || userImage.current || new URLSearchParams(window.location.search).get('example') !== 'bishop') return

    // Never replace a user's edit, upload or paste if the example loads late.
    const controller = new AbortController()
    const { signal } = controller
    const cancel = () => controller.abort()
    for (const event of ['click', 'input', 'change', 'drop', 'paste', 'keydown']) {
      page.ownerDocument.addEventListener(event, cancel, { signal, capture: true })
    }
    window.addEventListener('paste', cancel, { signal })
    fetch(EXAMPLE_SCREENSHOT, { signal })
      .then(response => {
        if (!response.ok) throw new Error('Example unavailable')
        return response.blob()
      })
      .then(blob => {
        if (!signal.aborted) setExampleFailed(!sendScreenshot(frame, new File([blob], 'bishop.jpg', { type: 'image/jpeg' })))
      })
      .catch(() => { if (!signal.aborted) setExampleFailed(true) })
      .finally(cancel)
    return cancel
  }, [page])

  useEffect(() => {
    const frame = frameRef.current
    if (!active || !frame) return
    const paste = (event: ClipboardEvent) => {
      const image = clipboardImage(event.clipboardData)
      if (!image) return
      event.preventDefault()
      userImage.current = true
      pendingScreenshot.current = sendScreenshot(frame, image) ? null : image
    }
    window.addEventListener('paste', paste)
    return () => window.removeEventListener('paste', paste)
  }, [active, pendingScreenshot])

  useEffect(() => {
    if (page) page.ownerDocument.documentElement.dataset.theme = theme
  }, [page, theme])

  useEffect(() => {
    const frame = frameRef.current
    if (!frame || !page) return

    const resize = () => {
      const height = Math.ceil(page.getBoundingClientRect().height)
      if (height > 0) frame.style.height = `${height}px`
    }

    const observer = new ResizeObserver(resize)
    observer.observe(page, { box: 'border-box' })
    resize()
    return () => observer.disconnect()
  }, [page])

  return (
    <>
      {exampleFailed && <p role="status">The example couldn’t load. You can still choose a screenshot below.</p>}
      <iframe ref={frameRef} className="position-frame" title="Position analysis" src={POSITION_SRC} />
    </>
  )
}

export function AppShell() {
  const router = useRouter()
  const pathname = usePathname()
  const routeMode: Mode = pathname === '/position' ? 'position' : 'review'
  const [override, setOverride] = useState<Mode | null>(null)
  const intent = useRef<Mode | null>(null)
  const mode = override ?? routeMode
  const { theme, toggle } = useTheme()
  const reviewTab = useRef<HTMLButtonElement>(null)
  const positionTab = useRef<HTMLButtonElement>(null)
  const [positionOpened, setPositionOpened] = useState(routeMode === 'position')

  useEffect(() => {
    router.prefetch('/position')
    router.prefetch('/review')
    router.prefetch('/how-it-works')
  }, [router])

  useEffect(() => {
    if (intent.current === routeMode) {
      intent.current = null
      setOverride(null)
    }
  }, [routeMode])

  useEffect(() => {
    document.title = TITLES[mode]
  }, [mode])

  function go(next: Mode, focus: boolean) {
    if (next === mode) return
    if (next === 'position') setPositionOpened(true)
    intent.current = next
    setOverride(next)
    document.title = TITLES[next]
    const href = next === 'position' ? '/position' : '/review'
    if (pathname !== href) startTransition(() => router.push(href, { scroll: false }))
    if (focus) (next === 'review' ? reviewTab : positionTab).current?.focus()
  }

  function onSwitchKey(event: React.KeyboardEvent) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    go(mode === 'review' ? 'position' : 'review', true)
  }

  return (
    <div className="page app-shell">
      <header className="page-heading">
        <div className="brand-row">
          <h1 className="page-title"><a href="/">Chess Engine</a></h1>
          <a className="how-nav" href="/how-it-works">How it works</a>
          <div
            className="mode-switch"
            role="tablist"
            aria-label="App mode"
            data-mode={mode}
            onKeyDown={onSwitchKey}
          >
            <button
              ref={reviewTab}
              id="mode-review"
              type="button"
              role="tab"
              aria-selected={mode === 'review'}
              aria-controls="mode-panel-review"
              tabIndex={mode === 'review' ? 0 : -1}
              onClick={() => go('review', false)}
            >
              Review
            </button>
            <button
              ref={positionTab}
              id="mode-position"
              type="button"
              role="tab"
              aria-selected={mode === 'position'}
              aria-controls="mode-panel-position"
              tabIndex={mode === 'position' ? 0 : -1}
              onClick={() => go('position', false)}
            >
              Position
            </button>
          </div>
        </div>
        <button
          className="icon-button"
          type="button"
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          onClick={toggle}
          dangerouslySetInnerHTML={{ __html: icon(theme === 'dark' ? 'sun' : 'moon') }}
        />
      </header>

      <div className="mode-stage">
        <div id="mode-panel-review" role="tabpanel" aria-labelledby="mode-review" hidden={mode !== 'review'}>
          <ReviewApp />
        </div>
        <div id="mode-panel-position" role="tabpanel" aria-labelledby="mode-position" hidden={mode !== 'position'}>
          {positionOpened || mode === 'position' ? <PositionFrame theme={theme} active={mode === 'position'} /> : null}
        </div>
      </div>
    </div>
  )
}
