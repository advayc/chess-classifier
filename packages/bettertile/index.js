import * as ort from 'onnxruntime-web/wasm'
import { startClassifier } from './runtime.js'

export { decodeBoard, extractTiles, LABELS, TILE_SIZE } from './board.js'

export function createTileClassifier(source) {
  return startClassifier(ort, source)
}
