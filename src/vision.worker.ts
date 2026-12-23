import {
  createTileClassifier, orientPlacement, readPhoto, readRegion, rgbaToGray, UNCERTAIN_BELOW, type TileClassifier,
} from '@advayc/bettertile'
import * as ort from 'onnxruntime-web/wasm'
import { MIN_CROP_SIZE } from './crop'
import type { ScanRequest, ScanResult, VisionRequest, VisionResponse } from './screenshot'

const sessions = new Map<string, Promise<TileClassifier>>()
const runtime = new URL('./', self.location.href)
const post = (message: VisionResponse) => self.postMessage(message)

function loadModel(photo = false): Promise<TileClassifier> {
  const name = photo ? 'photo-v5-1.onnx' : 'chess-tile-cnn-v4.onnx'
  let session = sessions.get(name)
  if (!session) {
    ort.env.wasm.numThreads = 1
    ort.env.wasm.wasmPaths = {
      mjs: new URL('ort-wasm-simd-threaded.mjs', runtime).href,
      wasm: new URL('ort-wasm-simd-threaded.wasm', runtime).href,
    }
    session = createTileClassifier(new URL(name, runtime).href).catch(error => {
      sessions.delete(name)
      throw error
    })
    sessions.set(name, session)
  }
  return session
}

interface Crop { x: number; y: number; w: number; h: number }

function toGray(bitmap: ImageBitmap, crop?: Crop | null) {
  const x = crop ? Math.round(crop.x * bitmap.width) : 0
  const y = crop ? Math.round(crop.y * bitmap.height) : 0
  const width = crop ? Math.round(crop.w * bitmap.width) : bitmap.width
  const height = crop ? Math.round(crop.h * bitmap.height) : bitmap.height
  if (Math.min(width, height) < MIN_CROP_SIZE) throw new Error('The board area is too small. Try a larger image or crop.')
  const scale = Math.min(1, 1600 / Math.max(width, height))
  const canvas = new OffscreenCanvas(Math.round(width * scale), Math.round(height * scale))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('This browser cannot read images in the background.')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(bitmap, x, y, width, height, 0, 0, canvas.width, canvas.height)
  return {
    gray: rgbaToGray(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height),
    source: { width: bitmap.width, height: bitmap.height },
    region: { x, y, width, height },
  }
}

let pending: ScanRequest | null = null
let latestId: number | null = null
let reading = false
let cachedImage: { sourceId: number; bitmap: ImageBitmap } | null = null

function clearImage() {
  cachedImage?.bitmap.close()
  cachedImage = null
}

async function readScreenshot({ id, sourceId, file, crop, photo, photoCorners }: ScanRequest) {
  const current = () => id === latestId
  const status = (label: string, value: number) => post({ type: 'progress', id, label, value })
  const model = loadModel(photo).catch(() => null)
  let uncachedBitmap: ImageBitmap | null = null
  try {
    let bitmap = cachedImage?.sourceId === sourceId ? cachedImage.bitmap : null
    if (!bitmap) {
      clearImage()
      try {
        bitmap = await createImageBitmap(file)
        uncachedBitmap = bitmap
      } catch {
        throw new Error('This image could not be opened. Try a PNG, JPEG, or WebP image.')
      }
      if (!current()) return
      if (bitmap.width * bitmap.height <= 12_000_000) {
        cachedImage = { sourceId, bitmap }
        uncachedBitmap = null
      }
    }
    const { gray, source, region } = toGray(bitmap, photoCorners ? undefined : crop)
    uncachedBitmap?.close()
    uncachedBitmap = null

    status('Finding the board', 2)
    const session = await model
    if (!current()) return
    if (!session) {
      throw new Error('The vision model could not start. Try scanning again or enter the position as FEN.')
    }
    const classifier: TileClassifier = {
      supportsRgb: session.supportsRgb,
      supportsContext: session.supportsContext,
      predict: async (tiles, options) => {
        if (!current()) throw new Error('Scan superseded')
        return session.predict(tiles, options)
      },
      dispose: () => session.dispose(),
    }
    let announced = false
    if (photo) status('Reading board photo', 3)
    const scan = photo ? await readPhoto(gray, classifier, { photoCorners }) : await readRegion(gray, classifier, {
      cropped: Boolean(crop),
      onCandidate: () => {
        if (!announced) {
          status('Reading pieces', 3)
          announced = true
        }
      },
    })
    if (!current()) return
    if (!scan) {
      if (photoCorners) throw new Error('Check the four corners and keep part of the board inside the photo.')
      if (photo) throw new Error('Use Align corners to mark the grid or try another photo taken directly above the board.')
      throw new Error('Couldn’t find a complete board. Crop close to all 64 squares and try again.')
    }
    const { placement, orientation, orientationUncertain } = 'rectified' in scan
      ? { placement: scan.orientedPlacement, orientation: scan.orientation, orientationUncertain: true }
      : orientPlacement(scan.placement, { image: gray, bounds: scan.corners })
    const missing = new Set('unknown' in scan ? scan.unknown : [])
    const tiles = Array.from({ length: 64 }, (_, index) => {
      const tile = (7 - Math.floor(index / 8)) * 8 + index % 8
      const confidence = scan.confidences[tile]
      const alternative = 'alternatives' in scan ? scan.alternatives[tile] : undefined
      return { confidence, uncertain: confidence < UNCERTAIN_BELOW, unknown: missing.has(tile), alternative }
    })
    const unknown = tiles.flatMap((tile, index) =>
      tile.unknown ? [orientation === 'black' ? 63 - index : index] : [],
    )
    const uncertain = tiles.flatMap((tile, index) =>
      tile.uncertain ? [orientation === 'black' ? 63 - index : index] : [],
    )
    const scaleX = region.width / gray.width
    const scaleY = region.height / gray.height
    const { x0, y0, x1, y1 } = scan.corners
    const bounds = {
      x: region.x + x0 * scaleX, y: region.y + y0 * scaleY,
      width: (x1 - x0) * scaleX, height: (y1 - y0) * scaleY,
    }
    const detection: ScanResult['detection'] = { source, bounds, placement: scan.placement, tiles }
    if ('rectified' in scan) {
      const { width, height, rgba } = scan.rectified
      const canvas = new OffscreenCanvas(width, height)
      const ctx = canvas.getContext('2d')!
      const frame = ctx.createImageData(width, height)
      frame.data.set(rgba)
      ctx.putImageData(frame, 0, 0)
      detection.rectified = await canvas.convertToBlob()
      detection.source = { width, height }
      detection.bounds = { x: 0, y: 0, width, height }
    }
    if (current()) post({
      type: 'result', id, result: {
        placement, orientation, orientationUncertain: photo || orientationUncertain,
        uncertain, unknown, reliable: scan.reliable, clipped: 'clipped' in scan && scan.clipped, detection,
      },
    })
  } catch (error) {
    if (current()) post({ type: 'error', id, message: (error as Error).message || 'Couldn’t read this image.' })
  } finally {
    uncachedBitmap?.close()
  }
}

async function drainScans() {
  reading = true
  while (pending) {
    const request = pending
    pending = null
    await readScreenshot(request)
  }
  reading = false
}

self.onmessage = ({ data }: MessageEvent<VisionRequest>) => {
  if (data.type === 'prepare') {
    void loadModel().catch(() => {})
  } else if (data.type === 'clear') {
    latestId = null
    pending = null
    clearImage()
  } else {
    latestId = data.id
    pending = data
    if (!reading) void drainScans()
  }
}
