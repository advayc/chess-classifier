import type { CropRect } from './crop'

export const EXAMPLE_SCREENSHOT = '/runtime/bettertile-example.jpg'

export function screenshotError(file: File): string | undefined {
  if (!/^image\/(png|jpeg|webp|bmp|gif|x-ms-bmp)$/.test(file.type) &&
      !(file.type === '' && /\.(png|jpe?g|webp|bmp|gif)$/i.test(file.name))) {
    return 'Choose a PNG, JPEG, WebP, BMP, or GIF image.'
  }
  if (file.size > 35 * 1024 * 1024) {
    return 'This image is larger than 35 MB. Crop it or export a smaller image.'
  }
}

export function clipboardImage(clipboard: DataTransfer | null): File | null {
  if (!clipboard) return null
  for (const item of clipboard.items) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile()
      if (file) return file
    }
  }
  return Array.from(clipboard.files).find(file => file.type.startsWith('image/')) ?? null
}

interface Detection {
  rectified?: Blob
  source: { width: number; height: number }
  bounds: { x: number; y: number; width: number; height: number }
  placement: string
  tiles: { confidence: number; uncertain: boolean; unknown?: boolean; alternative?: { piece: string; confidence: number } | null }[]
}

export type PhotoCorner = { x: number; y: number }
export type ScanRequest = { type: 'scan'; id: number; sourceId: number; file: File; crop?: CropRect; photo?: boolean; photoCorners?: PhotoCorner[] }
export type VisionRequest = ScanRequest | { type: 'prepare' } | { type: 'clear' }
export type ScanResult = {
  orientation: 'white' | 'black'
  orientationUncertain?: boolean
  clipped?: boolean
  uncertain: number[]
  unknown?: number[]
  placement: string
  detection: Detection
  reliable: boolean
}
export type VisionResponse =
  | { type: 'progress'; id: number; label: string; value: number }
  | { type: 'result'; id: number; result: ScanResult }
  | { type: 'error'; id: number; message: string }
