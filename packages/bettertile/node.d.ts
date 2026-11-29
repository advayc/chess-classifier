import type { TileClassifier } from './index.js'

export { decodeBoard, extractTiles, findBoards, isPlausible, LABELS, orientPlacement, readBoard, readRegion, rgbaToGray, TILE_SIZE, UNCERTAIN_BELOW } from './index.js'
export type { BoardBounds, BoardCandidate, BoardPrediction, BoardRead, GrayImage, TileClassifier } from './index.js'

export function createTileClassifier(source?: string | Uint8Array | ArrayBuffer): Promise<TileClassifier>
