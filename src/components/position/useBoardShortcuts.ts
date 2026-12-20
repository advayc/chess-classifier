import { useEffect, useEffectEvent } from 'react'
import type { History } from './position-state'

export function useBoardShortcuts({ active, held, editing, choose, game, preview, navigate }: {
  active: boolean; held: boolean; editing: boolean; choose: (piece: string) => void; game?: History
  preview: boolean; navigate: (ply: number) => void
}) {
  const keydown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.repeat || event.metaKey || event.ctrlKey) return
    const target = event.target as HTMLElement | null
    if (target?.closest('input, textarea, select, [contenteditable="true"], [role="tablist"], #detection-image') || document.querySelector('dialog[open]')) return

    const key = event.key.toLowerCase()
    if (editing && !held && !event.altKey) {
      const digit = /^Digit[1-6]$/.test(event.code) ? Number(event.code.slice(-1)) : 0
      const piece = digit ? 'kqrbnp'[digit - 1] : key
      if (piece.length !== 1 || !'kqrbnpe'.includes(piece)) return
      event.preventDefault()
      choose(piece === 'e' ? '' : event.shiftKey ? piece : piece.toUpperCase())
      return
    }
    if (held || event.shiftKey) return
    if (event.altKey && key === 'b') {
      event.preventDefault()
      document.querySelector<HTMLButtonElement>('#chessboard [tabindex="0"]')?.focus()
      return
    }
    if (!event.altKey) {
      if (key !== 'arrowleft' && key !== 'arrowright') return
      if (game && !preview) {
        const next = game.ply + (key === 'arrowleft' ? -1 : 1)
        if (next >= 0 && next <= game.moves.length) {
          event.preventDefault()
          navigate(next)
          return
        }
      }
    }
    const actions: Record<string, string> = { f: 'flip-board', e: 'edit-board', a: 'analyze', arrowleft: 'previous', arrowright: 'next' }
    const action = actions[key] && document.getElementById(actions[key]) as HTMLButtonElement | null
    if (!action || action.disabled || action.closest('[hidden]')) return
    event.preventDefault()
    action.click()
  })
  useEffect(() => {
    if (!active) return
    const listener = (event: KeyboardEvent) => keydown(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [active])
}
