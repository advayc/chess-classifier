export const LABELS: '1KQRBNPkqrbnp'
export const TILE_SIZE: 32

export interface GrayImage {
  readonly width: number
  readonly height: number
  readonly data: ArrayLike<number>
  readonly rgba?: ArrayLike<number>
}

export interface BoardBounds {
  x0: number
  x1: number
  y0: number
  y1: number
}

export interface BoardPrediction {
  placement: string
  confidences: number[]
  minConfidence: number
  meanConfidence: number
}

export interface TileClassifier {
  readonly supportsRgb?: boolean
  readonly supportsContext?: boolean
  predict(tiles: Float32Array, options?: { board?: boolean; rgb?: boolean; context?: Float32Array; lowResolution?: boolean }): Promise<Float32Array>
  dispose(): Promise<void>
}

export function extractTiles(image: GrayImage, bounds: BoardBounds): Float32Array
export function decodeBoard(probabilities: Float32Array): BoardPrediction
export function createTileClassifier(source: string | Uint8Array | ArrayBuffer): Promise<TileClassifier>

export interface BoardCandidate extends BoardBounds {
  score: number
}
export interface BoardRead extends BoardPrediction {
  corners: BoardBounds
  plausible: boolean
  reliable: boolean
}
export const UNCERTAIN_BELOW: number
export function rgbaToGray(rgba: ArrayLike<number>, width: number, height: number): { data: Float32Array; width: number; height: number; rgba: ArrayLike<number> }
export function findBoards(image: GrayImage, options?: { limit?: number; minSide?: number }): BoardCandidate[]
export function isPlausible(placement: string): boolean
export function orientPlacement(
  placement: string,
  options?: { image: GrayImage; bounds: BoardBounds; sideHint?: 'white' | 'black' } | { sideHint: 'white' | 'black' },
): { placement: string; orientation: 'white' | 'black'; orientationUncertain?: boolean }
export function readBoard(
  image: GrayImage,
  classifier: TileClassifier,
  options?: { limit?: number; onCandidate?: (bounds: BoardCandidate) => void },
): Promise<BoardRead | null>
export function readRegion(
  image: GrayImage,
  classifier: TileClassifier,
  options?: { cropped?: boolean; limit?: number; onCandidate?: (bounds: BoardCandidate) => void },
): Promise<(BoardRead & {
  viaCrop?: boolean
  /** Incomplete manual crop. The estimated bounds may extend outside the image. Check all edge squares. */
  clipped?: boolean
}) | null>

export interface PhotoImage extends GrayImage {
  readonly rgba: ArrayLike<number>
}
type PhotoCorners = readonly import('./projection.js').PhotoPoint[]
export function rectifyPhoto(image: PhotoImage, photoCorners?: PhotoCorners): (PhotoImage & { unknown?: number[] }) | null
export function readPhoto(image: PhotoImage, classifier: TileClassifier, options?: { photoCorners?: PhotoCorners }): Promise<(BoardRead & {
  rectified: PhotoImage
  orientation: 'white' | 'black'
  orientedPlacement: string
  /** Alternate labels for close calls, in the same order as confidences. */
  alternatives: ({ piece: string; confidence: number } | null)[]
  /** Unseen tiles in a1-to-h8 order before orientation, blank placeholders in placement. */
  unknown: number[]
}) | null>
