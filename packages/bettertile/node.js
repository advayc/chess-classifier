import { readFile } from 'node:fs/promises'
import * as ort from 'onnxruntime-web'
import { startClassifier } from './runtime.js'

export { readPhoto, rectifyPhoto } from './photo.js'
export { decodeBoard, extractTiles, LABELS, TILE_SIZE } from './board.js'
export { findBoards, isPlausible, orientPlacement, readBoard, readRegion, rgbaToGray, UNCERTAIN_BELOW } from './detect.js'

export async function createTileClassifier(source) {
  const model = source ?? await readFile(new URL('./model/chess-tile-cnn-v4.onnx', import.meta.url))
  return startClassifier(ort, model)
}
