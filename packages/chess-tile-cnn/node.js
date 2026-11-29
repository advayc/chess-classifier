import { readFile } from 'node:fs/promises'
import * as ort from 'onnxruntime-web'
import { startClassifier } from './runtime.js'

export { decodeBoard, extractTiles, LABELS, TILE_SIZE } from './board.js'

export async function createTileClassifier(source) {
  const model = source ?? await readFile(new URL(import.meta.resolve('@advayc/chess-tile-cnn/model')))
  return startClassifier(ort, model)
}
