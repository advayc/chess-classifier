// Fractions of the source image, as consumed by the vision worker.
export interface CropRect {
  x: number
  y: number
  w: number
  h: number
}

export const MIN_CROP_SIZE = 80

// Keep fractional source pixels while editing so even a small image responds
// to a single arrow key. Only round to whole pixels when submitting the crop.
export type CropDraft = { width: number; height: number; x: number; y: number; side: number }
type Point = { x: number; y: number }

export function clamp(n: number, max: number) {
  return Math.max(0, Math.min(max, n))
}

function fit(width: number, height: number, x: number, y: number, requested: number): CropDraft {
  const side = Math.max(MIN_CROP_SIZE, Math.min(width, height, requested))
  return { width, height, x: clamp(x, width - side), y: clamp(y, height - side), side }
}

export function initialCrop(width: number, height: number, previous?: CropRect) {
  const limit = Math.min(width, height)
  if (limit < MIN_CROP_SIZE) return null
  if (previous) return fit(width, height, previous.x * width, previous.y * height, previous.w * width)
  const side = Math.max(MIN_CROP_SIZE, Math.round(limit * .9))
  return fit(width, height, (width - side) / 2, (height - side) / 2, side)
}

export function resizeCrop({ width, height, x, y, side }: CropDraft, size: number) {
  const offset = (side - size) / 2
  return fit(width, height, x + offset, y + offset, size)
}

export function dragCrop(crop: CropDraft, start: Point, end: Point) {
  const left = end.x < start.x
  const up = end.y < start.y
  const side = Math.min(
    Math.max(Math.abs(end.x - start.x), Math.abs(end.y - start.y)),
    left ? start.x : crop.width - start.x,
    up ? start.y : crop.height - start.y,
  )
  if (side < MIN_CROP_SIZE) return crop
  return { ...crop, x: left ? start.x - side : start.x, y: up ? start.y - side : start.y, side }
}

export function cropSelection({ width, height, x, y, side }: CropDraft): CropRect {
  const size = Math.round(side)
  return {
    x: Math.min(Math.round(x), width - size) / width,
    y: Math.min(Math.round(y), height - size) / height,
    w: size / width,
    h: size / height,
  }
}
