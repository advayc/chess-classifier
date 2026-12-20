'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { BoardPreferencesProvider } from './BoardPreferences'
import { Wordmark, ScanIcon } from './landing/Marks'
import { ThemeToggle } from './ThemeToggle'

const ReviewApp = dynamic(() => import('./ReviewApp').then(mod => mod.ReviewApp), {
  ssr: false, loading: () => <WorkspaceLoading mode="game review" />,
})
const PositionApp = dynamic(() => import('./position/PositionApp').then(mod => mod.PositionApp), {
  ssr: false, loading: () => <WorkspaceLoading mode="position analysis" />,
})

function WorkspaceLoading({ mode }: { mode: string }) {
  return (
    <div className="workspace workspace-loading" role="status">
      <div /><span>Opening {mode}…</span>
    </div>
  )
}

export function AppShell() {
  const position = usePathname() === '/position'
  const reviewTab = useRef<HTMLAnchorElement>(null)
  const positionTab = useRef<HTMLAnchorElement>(null)
  // Mount each tool on first use. A hidden board keeps its history, drafts and files.
  const [openedReview, setOpenedReview] = useState(!position)
  const [openedPosition, setOpenedPosition] = useState(position)
  useEffect(() => {
    if (position) setOpenedPosition(true)
    else setOpenedReview(true)
  }, [position])

  function switchTab(event: KeyboardEvent) {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const next = position ? reviewTab : positionTab
    next.current?.focus()
    next.current?.click()
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <Wordmark />
        <nav role="tablist" aria-label="App mode" onKeyDown={switchTab}>
          <Link href="/review" prefetch={false} scroll={false} role="tab" id="mode-review" ref={reviewTab}
            aria-controls="mode-panel-review" aria-selected={!position} tabIndex={position ? -1 : 0}>
            <svg viewBox="0 0 20 20" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2 2v16h16M5 12l4-5 3 3 6-7" />
            </svg>
            Review
          </Link>
          <Link href="/position" prefetch={false} scroll={false} role="tab" id="mode-position" ref={positionTab}
            aria-controls="mode-panel-position" aria-selected={position} tabIndex={position ? 0 : -1}>
            <ScanIcon /> Position
          </Link>
        </nav>
        <a className="how-nav" href="/how-it-works">How it works</a>
        <ThemeToggle />
      </header>
      <main>
        <h1 className="visually-hidden">{position ? 'Position analysis' : 'Game review'}</h1>
        <BoardPreferencesProvider>
          <div id="mode-panel-review" role="tabpanel" aria-labelledby="mode-review" hidden={position}>
            {(openedReview || !position) && <ReviewApp active={!position} />}
          </div>
          <div id="mode-panel-position" role="tabpanel" aria-labelledby="mode-position" hidden={!position}>
            {(openedPosition || position) && <PositionApp active={position} />}
          </div>
        </BoardPreferencesProvider>
      </main>
      <footer className="site-footer">
        <span>Analysis by Stockfish 19. Chess artwork and sounds from <a href="https://www.chess.com/" target="_blank" rel="noopener">Chess.com</a>.</span>
        <div>
          <a className="how-footer" href="/how-it-works">How it works</a>
          <a href="/licenses">Open-source credits</a>
        </div>
      </footer>
    </div>
  )
}
