'use client'

import { useSyncExternalStore } from 'react'
import { pageColor, themeKey } from '../styles/theme'

function subscribe(update: () => void) {
  const observer = new MutationObserver(update)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  return () => observer.disconnect()
}

export function useDarkMode() {
  return useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme === 'dark', () => false)
}

export function ThemeToggle() {
  const dark = useDarkMode()
  const next = dark ? 'light' : 'dark'
  const label = `Switch to ${next} mode`
  return (
    <>
      <meta name="theme-color" content={dark ? pageColor.dark : pageColor.light} />
      <button type="button" className="theme-toggle" title={label} aria-label={label} onClick={() => {
        document.documentElement.dataset.theme = next
        try { localStorage.setItem(themeKey, next) } catch { /* Private browsing */ }
      }}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
          {dark ? (
            <>
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19" />
            </>
          ) : <path d="M21 13.4A9 9 0 0 1 10.6 3 9 9 0 1 0 21 13.4Z" />}
        </svg>
      </button>
    </>
  )
}
