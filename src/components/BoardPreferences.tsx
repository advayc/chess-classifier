'use client'

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import {
  BOARD_PREFERENCES_KEY, DEFAULT_BOARD_PREFERENCES, loadBoardPreferences, saveBoardPreferences,
  type BoardPreferences,
} from '../board-preferences'
import { prepareChessAudio } from '../chess-sound'

const PreferenceContext = createContext(DEFAULT_BOARD_PREFERENCES)
const ChangeContext = createContext<(prefs: BoardPreferences) => void>(() => {})

export function useBoardPreferences() {
  return useContext(PreferenceContext)
}

export function useChangeBoardPreferences() {
  return useContext(ChangeContext)
}

function read() {
  return typeof window === 'undefined' ? DEFAULT_BOARD_PREFERENCES : loadBoardPreferences()
}

export function BoardPreferencesProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState(read)

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (!event.key || event.key === BOARD_PREFERENCES_KEY) setPreferences(read())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  useEffect(() => {
    if (!preferences.sounds) return
    const listeners = new AbortController()
    const unlock = (event: Event) => {
      if (!event.isTrusted) return
      void prepareChessAudio().then(ready => { if (ready) listeners.abort() })
    }
    window.addEventListener('pointerup', unlock, { signal: listeners.signal })
    window.addEventListener('keydown', unlock, { signal: listeners.signal })
    return () => listeners.abort()
  }, [preferences.sounds])

  return (
    <PreferenceContext.Provider value={preferences}>
      <ChangeContext.Provider value={next => {
        setPreferences(next)
        saveBoardPreferences(next)
      }}>
        {children}
      </ChangeContext.Provider>
    </PreferenceContext.Provider>
  )
}
