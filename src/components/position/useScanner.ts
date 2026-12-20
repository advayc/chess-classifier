import { useEffect, useRef, useState } from 'react'
import type { CropRect } from '../../crop'
import { screenshotError, type ScanRequest, type ScanResult, type VisionResponse } from '../../screenshot'
import { opposite, type Orientation } from './position-state'

type Source = { file: File; url: string; sourceId: number; crop?: CropRect; example: boolean }
type Accepted = Source & { id: number; result: ScanResult; orientation: Orientation; duration: number }
const unavailable = 'The scanner could not start. Try again in a recent browser or load a FEN.'

export function useScanner(hold: () => void, accept: (result: ScanResult, previous: Orientation | undefined, example: boolean) => Orientation) {
  const [accepted, setAccepted] = useState<Accepted>()
  const [pending, setPending] = useState<Source>()
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [cropping, setCropping] = useState(false)
  const worker = useRef<Worker | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const sequence = useRef(0)
  const source = pending ?? accepted
  const urls = useRef(new Set<string>())

  // Keep the last accepted file available through a failed replacement, even
  // when the new file is a crop of the same screenshot.
  useEffect(() => {
    for (const url of urls.current) {
      if (url === accepted?.url || url === pending?.url) continue
      URL.revokeObjectURL(url)
      urls.current.delete(url)
    }
  }, [accepted, pending])

  useEffect(() => () => {
    clearTimeout(timer.current)
    worker.current?.terminate()
    worker.current = null
    for (const url of urls.current) URL.revokeObjectURL(url)
    urls.current.clear()
  }, [])

  function getWorker() {
    if (worker.current) return worker.current
    const next = new Worker('/runtime/position-vision.js', { type: 'module' })
    worker.current = next
    next.onerror = next.onmessageerror = () => {
      if (worker.current === next) retire(unavailable)
    }
    return next
  }

  function retire(message: string) {
    clearTimeout(timer.current)
    sequence.current++
    worker.current?.terminate()
    worker.current = null
    setProgress('')
    setError(message)
  }

  function scan(next: Source) {
    const id = ++sequence.current
    clearTimeout(timer.current)
    setPending(next)
    setProgress('Opening screenshot…')
    setError('')
    setCropping(false)
    hold()
    try {
      const reader = getWorker()
      const started = performance.now()
      reader.onmessage = ({ data }: MessageEvent<VisionResponse>) => {
        if (reader !== worker.current || data.id !== id || id !== sequence.current) return
        if (data.type === 'progress') {
          setProgress(data.label)
          return
        }
        clearTimeout(timer.current)
        setProgress('')
        if (data.type === 'error') {
          setError(data.message)
          return
        }
        const duration = performance.now() - started
        const previous = accepted?.file === next.file ? accepted.orientation : undefined
        const orientation = accept(data.result, previous, next.example)
        setAccepted({ ...next, result: data.result, orientation, id, duration })
        setPending(undefined)
      }
      const { sourceId, file, crop } = next
      reader.postMessage({ type: 'scan', id, file, sourceId, crop } satisfies ScanRequest)
      timer.current = setTimeout(() => retire('Scanning took too long. Try a closer crop or load a FEN.'), 45_000)
    } catch {
      retire(unavailable)
    }
  }

  function open(file: File, example = false) {
    const problem = screenshotError(file)
    if (problem) { setError(problem); return }
    const url = URL.createObjectURL(file)
    urls.current.add(url)
    scan({ file, url, sourceId: sequence.current + 1, example })
  }

  function dismiss(keepAccepted = false) {
    clearTimeout(timer.current)
    sequence.current++
    worker.current?.postMessage({ type: 'clear' })
    setPending(undefined)
    setError('')
    setProgress('')
    setCropping(false)
    if (!keepAccepted) setAccepted(undefined)
  }

  return {
    source, accepted, error, progress, cropping, open, dismiss, setError,
    held: Boolean(pending || cropping),
    replacing: Boolean(pending),
    prepare() {
      try { getWorker().postMessage({ type: 'prepare' }) } catch { /* Retry on file selection. */ }
    },
    correct() {
      if (accepted) setAccepted({ ...accepted, orientation: opposite(accepted.orientation) })
    },
    startCrop() {
      hold()
      setCropping(true)
    },
    cancelCrop() { setCropping(false) },
    submitCrop(crop: CropRect) {
      if (source) scan({ file: source.file, sourceId: source.sourceId, url: source.url, crop, example: source.example })
    },
  }
}

export type Scanner = ReturnType<typeof useScanner>
