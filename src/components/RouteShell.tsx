'use client'

import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'
import { AppShell } from './AppShell'

export function RouteShell({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  if (pathname?.startsWith('/how-it-works') || pathname?.startsWith('/licenses')) return <>{children}</>
  return (
    <>
      <AppShell />
      {children}
    </>
  )
}
