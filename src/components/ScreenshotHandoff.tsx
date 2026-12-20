'use client'

import { createContext, useContext, useRef, type ReactNode, type RefObject } from 'react'

const ScreenshotContext = createContext<RefObject<File | null> | null>(null)

// A client-side navigation can carry a file to the editor without putting it in
// a URL, browser storage or an upload. The editor takes it when its frame loads.
export function ScreenshotHandoff({ children }: { children: ReactNode }) {
  const file = useRef<File | null>(null)
  return <ScreenshotContext.Provider value={file}>{children}</ScreenshotContext.Provider>
}

export function usePendingScreenshot() {
  const file = useContext(ScreenshotContext)
  if (!file) throw new Error('Missing screenshot provider')
  return file
}
