'use client'

import { useEffect, useRef, useState } from 'react'
import { repository } from '../../project-links'
import { ThemeToggle } from '../ThemeToggle'
import { Arrow, Wordmark } from './Marks'
import styles from './Landing.module.css'

export function Navigation() {
  const [expanded, setExpanded] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const header = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!expanded) return
    const dismiss = (event: Event) => {
      if (!header.current?.contains(event.target as Node)) setExpanded(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setExpanded(false)
      toggle.current?.focus()
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [expanded])

  return (
    <header className={styles.header} ref={header}>
      <Wordmark />
      <button ref={toggle} className={styles.menu} type="button" aria-expanded={expanded} aria-controls="navigation"
        onClick={() => setExpanded(!expanded)}>
        {expanded ? 'Close' : 'Menu'}
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" stroke="currentColor" strokeWidth="1.5">
          <path d={expanded ? 'M3 3l14 14M3 17 17 3' : 'M1 7h18M1 13h18'} />
        </svg>
      </button>
      <nav id="navigation" aria-label="Main" className={styles.nav} data-open={expanded} onClick={() => setExpanded(false)}>
        <a href="#game-review">Game review</a>
        <a href="#photos">Board photos</a>
        <a href="#bettertile">Screenshots</a>
        <a href="/how-it-works">How it works</a>
        <a href="#questions">FAQ</a>
        <a href={repository}>GitHub <Arrow diagonal /></a>
      </nav>
      <ThemeToggle />
    </header>
  )
}
