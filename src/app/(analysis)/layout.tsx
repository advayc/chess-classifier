import './analysis.css'
import type { ReactNode } from 'react'
import { AppShell } from '../../components/AppShell'

// Keep the two boards mounted when switching modes, but out of the landing page bundle.
export default function AnalysisLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AppShell />
      {children}
    </>
  )
}
