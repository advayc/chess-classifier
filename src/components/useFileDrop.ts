import { useEffect, useEffectEvent, useState } from 'react'
import { clipboardImage } from '../screenshot'

export function useFileDrop(open: (file: File) => void, active = true) {
  const [dragging, setDragging] = useState(false)
  const receiveFile = useEffectEvent(open)

  useEffect(() => {
    if (!active) { setDragging(false); return }
    const listeners = new AbortController()
    const { signal } = listeners
    window.addEventListener('paste', event => {
      const file = clipboardImage(event.clipboardData)
      if (!file) return
      event.preventDefault()
      receiveFile(file)
    }, { signal })
    window.addEventListener('dragover', event => {
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      setDragging(true)
    }, { signal })
    window.addEventListener('dragleave', event => {
      if (!event.relatedTarget) setDragging(false)
    }, { signal })
    window.addEventListener('drop', event => {
      setDragging(false)
      const file = event.dataTransfer?.files[0]
      if (!file) return
      event.preventDefault()
      receiveFile(file)
    }, { signal })
    return () => listeners.abort()
  }, [active])

  return dragging
}
