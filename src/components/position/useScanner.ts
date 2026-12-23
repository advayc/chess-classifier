import { useEffect, useRef, useState } from 'react'
import type { CropRect } from '../../crop'
import { screenshotError, type PhotoCorner, type ScanRequest, type ScanResult, type VisionResponse } from '../../screenshot'
import { opposite, type Orientation } from './position-state'

type Source = { file: File; url: string; sourceId: number; crop?: CropRect; photoCorners?: PhotoCorner[]; example: boolean; photo: boolean }
type Accepted = Source & { overlay: string; id: number; result: ScanResult; orientation: Orientation; duration: number }
const unavailable = 'The scanner could not start. Try again in a recent browser or load a FEN.'

export function useScanner(hold: () => void, accept: (result: ScanResult, previous: Orientation | undefined, example: boolean) => Orientation) {
  const [accepted, setAccepted] = useState<Accepted>()
  const [photo, setPhoto] = useState(false)
  const [pending, setPending] = useState<Source>()
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [cropping, setCropping] = useState(false)
  const worker = useRef<Worker | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const sequence = useRef(0)
  const source = pending ?? accepted
  const urls = useRef(new Set<string>())

  useEffect(() => {
    for (const url of urls.current) {
      if (url === accepted?.url || url === accepted?.overlay || url === pending?.url) continue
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
    setProgress(next.photo ? 'Opening photo…' : 'Opening screenshot…')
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
        const previous = !next.photoCorners && accepted?.file === next.file ? accepted.orientation : undefined
        const orientation = accept(data.result, previous, next.example)
        const rectified = data.result.detection.rectified
        const overlay = rectified ? URL.createObjectURL(rectified) : next.url
        urls.current.add(overlay)
        setAccepted({ ...next, overlay, result: data.result, orientation, id, duration })
        setPending(undefined)
      }
      const { sourceId, file, crop, photo, photoCorners } = next
      reader.postMessage({ type: 'scan', id, file, sourceId, crop, photo, photoCorners } satisfies ScanRequest)
      timer.current = setTimeout(() => retire('Scanning took too long. Try a closer crop or load a FEN.'), 45_000)
    } catch {
      retire(unavailable)
    }
  }

  function open(file: File, example = false, asPhoto = source?.photo ?? photo) {
    const problem = screenshotError(file)
    if (problem) { setError(problem); return }
    const url = URL.createObjectURL(file)
    urls.current.add(url)
    scan({ file, url, sourceId: sequence.current + 1, example, photo: !example && asPhoto })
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
    photo: source?.photo ?? photo,
    setPhoto(value: boolean) {
      setPhoto(value)
      if (source && source.photo !== value) {
        const { file, sourceId, url, crop } = source
        scan({ file, sourceId, url, crop, photo: value, example: false })
      }
    },
    held: Boolean(pending || cropping),
    replacing: Boolean(pending),
    prepare() {
      if (source?.photo ?? photo) return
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
    submitCorners(photoCorners: PhotoCorner[]) {
      if (source?.photo) scan({ ...source, crop: undefined, photoCorners })
    },
    submitCrop(crop: CropRect) {
      if (source) scan({ photo: source.photo, file: source.file, sourceId: source.sourceId, url: source.url, crop, example: source.example })
    },
  }
}

export type Scanner = ReturnType<typeof useScanner>
