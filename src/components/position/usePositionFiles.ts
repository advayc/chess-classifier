import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { checkPgnSource, parsePgn } from '../../pgn-client'
import { clipboardImage, EXAMPLE_SCREENSHOT } from '../../screenshot'
import type { GameRecord } from '../../types'
import { usePendingScreenshot } from '../ScreenshotHandoff'
import type { Scanner } from './useScanner'

// Lossless WebP preserves the blurred JPEG's decoded pixels across browser decoders.
const examples = new Map([
  ['photo', 'board-photo.jpg'], ['tilted', 'tilted.png'], ['blurred', 'blurred.webp'],
  ['cropped', 'cropped.png'], ['composed', 'composed.png'],
])

export type Tab = 'screenshot' | 'setup' | 'fen' | 'pgn'

export function usePositionFiles(active: boolean, scan: Scanner, loadGame: (game: GameRecord) => void) {
  const incoming = usePendingScreenshot()
  const [tab, setTab] = useState<Tab>('screenshot')
  const [games, setGames] = useState<GameRecord[]>([])
  const [selected, setSelected] = useState(0)
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)
  const [exampleLoading, setExampleLoading] = useState(false)
  const parser = useRef<AbortController | null>(null)
  const example = useRef<AbortController | null>(null)

  function cancelExample() {
    example.current?.abort()
    example.current = null
    setExampleLoading(false)
  }

  function cancelPgn() {
    if (!parser.current) return
    parser.current.abort()
    parser.current = null
    setLoading(false)
    setMessage('Import cancelled.')
  }

  function selectTab(name: Tab) {
    cancelExample()
    if (name !== 'pgn') cancelPgn()
    if (name !== 'screenshot') {
      if (scan.replacing) scan.dismiss(true)
      else if (scan.cropping) scan.cancelCrop()
    }
    setTab(name)
  }

  async function openPgn(source: string | File) {
    if (loading || scan.progress || scan.cropping) return
    selectTab('pgn')
    const problem = checkPgnSource(source)
    setError(problem ?? '')
    setMessage('')
    if (problem) return
    const controller = new AbortController()
    parser.current = controller
    setLoading(true)
    setMessage('Loading games…')
    try {
      const result = await parsePgn(source, (done, total) => setMessage(`Reading game ${done} of ${total}…`), controller.signal)
      if (controller.signal.aborted) return
      setGames(result.games)
      setSelected(0)
      loadGame(result.games[0])
      const count = result.games.length
      setMessage(`${count} ${count === 1 ? 'game' : 'games'} loaded.` +
        (result.skipped ? ` Skipped ${result.skipped} incomplete, illegal or unsupported games.` : ''))
    } catch (e) {
      if (controller.signal.aborted) return
      setError(e instanceof Error ? e.message : 'Could not read the PGN.')
      setMessage('')
    } finally {
      if (parser.current === controller) {
        parser.current = null
        setLoading(false)
      }
    }
  }

  function openFile(file: File) {
    if (loading) return
    if (/\.pgn$/i.test(file.name)) {
      void openPgn(file)
      return
    }
    selectTab('screenshot')
    scan.open(file)
  }

  async function openExample(photo = false, filename = 'board-photo.jpg') {
    cancelExample()
    const controller = new AbortController()
    example.current = controller
    setExampleLoading(true)
    try {
      const response = await fetch(photo ? '/landing/' + filename : EXAMPLE_SCREENSHOT, { signal: controller.signal })
      if (!response.ok) throw new Error()
      const image = await response.blob()
      if (!controller.signal.aborted) {
        setTab('screenshot')
        const name = photo ? 'BetterTile ' + filename : 'BetterTile example.jpg'
        scan.open(new File([image], name, { type: image.type }), !photo, photo)
      }
    } catch {
      if (!controller.signal.aborted) scan.setError('The example could not load. Choose an image or try again.')
    } finally {
      if (!controller.signal.aborted) setExampleLoading(false)
    }
  }

  const receiveFile = useEffectEvent(openFile)
  const loadExample = useEffectEvent(openExample)
  const enablePhoto = useEffectEvent(() => scan.setPhoto(true))
  useEffect(() => {
    // Defer taking the handoff until after a possible Strict Mode cleanup.
    let mounted = true
    queueMicrotask(() => {
      if (!mounted) return
      if (incoming.current) {
        const file = incoming.current
        incoming.current = null
        receiveFile(file)
        return
      }
      const query = new URLSearchParams(location.search)
      const filename = examples.get(query.get('example') ?? '')
      const photo = Boolean(filename)
      if (photo || query.get('mode') === 'photo') enablePhoto()
      if (photo || query.get('example') === 'bishop') void loadExample(photo, filename)
    })
    return () => {
      mounted = false
      example.current?.abort()
      parser.current?.abort()
    }
  }, [incoming])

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

  return {
    tab, selectTab, games, loading, message, error, openFile, openPgn, cancelPgn, selected, dragging,
    exampleLoading, openExample, cancelExample,
    chooseGame(index: number) {
      setSelected(index)
      loadGame(games[index])
    },
  }
}

export type PositionFiles = ReturnType<typeof usePositionFiles>
