import type { TileClassifier } from './index.js'

export { decodeBoard, extractTiles, LABELS, TILE_SIZE } from './index.js'
export type { BoardBounds, BoardPrediction, GrayImage, TileClassifier } from './index.js'

export function createTileClassifier(source?: string | Uint8Array | ArrayBuffer): Promise<TileClassifier>
