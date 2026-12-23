import * as ort from 'onnxruntime-web/wasm'
import { startClassifier } from './runtime.js'

export { readPhoto, rectifyPhoto } from './photo.js'
export { decodeBoard, extractTiles, LABELS, TILE_SIZE } from './board.js'
export { findBoards, isPlausible, orientPlacement, readBoard, readRegion, rgbaToGray, UNCERTAIN_BELOW } from './detect.js'

export function createTileClassifier(source) {
  return startClassifier(ort, source)
}
