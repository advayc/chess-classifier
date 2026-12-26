import { MAX_PGN_BYTES, PGN_TIMEOUT_MS, type PgnWorkerMessage } from './pgn-protocol'
import type { GameRecord } from './types'

interface PgnResult {
  games: GameRecord[]
  skipped: number
}

/** Returns an error message when the source is empty or too large, otherwise null. */
export function checkPgnSource(source: string | File): string | null {
  if (typeof source === 'string' ? !source.trim() : !source.size) return 'Paste a game or choose a PGN file first.'
  // One UTF-16 code unit encodes to at most three bytes. Only measure strings
  // close enough to the file limit for multi-byte characters to matter.
  const size = typeof source === 'string' ? source.length : source.size
  if (size > MAX_PGN_BYTES ||
    (typeof source === 'string' && size * 3 > MAX_PGN_BYTES && new Blob([source]).size > MAX_PGN_BYTES)) {
    return 'Choose a PGN smaller than 5 MB.'
  }
  return null
}

/**
 * Parses a PGN in a worker and reports progress as games are read.
 * Rejects with an Error whose message is safe to show to the user.
 */
export function parsePgn(source: string | File, onProgress: (done: number, total: number) => void, signal?: AbortSignal): Promise<PgnResult> {
  return new Promise((resolve, reject) => {
    let worker: Worker | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    const finish = (error: string | null, result?: PgnResult) => {
      signal?.removeEventListener('abort', abort)
      clearTimeout(timer)
      worker?.terminate()
      worker = null
      if (error || !result) reject(new Error(error || 'Could not load this PGN.'))
      else resolve(result)
    }
    const abort = () => finish('PGN import cancelled.')
    if (signal?.aborted) return abort()
    signal?.addEventListener('abort', abort, { once: true })
    try {
      worker = new Worker('/runtime/pgn-reader.js', { type: 'module' })
      worker.onmessage = ({ data }: MessageEvent<PgnWorkerMessage>) => {
        if (data.type === 'progress') onProgress(data.done, data.total)
        else if (data.type === 'done') finish(null, { games: data.games, skipped: data.skipped })
        else finish(data.error)
      }
      worker.onerror = () => finish('Could not open the PGN reader. Try again.')
      timer = setTimeout(() => finish('PGN import took too long. Try a smaller file.'), PGN_TIMEOUT_MS)
      worker.postMessage(source)
    } catch {
      finish('Could not open the PGN reader. Try again.')
    }
  })
}
