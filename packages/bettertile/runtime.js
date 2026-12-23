import { LABELS, TILE_SIZE } from './board.js'

const TILE_AREA = TILE_SIZE ** 2

export async function startClassifier(ort, source) {
  const session = await ort.InferenceSession.create(source, { executionProviders: ['wasm'] })
  const width = session.inputMetadata[0].shape[1]
  const supportsRgb = width === 'gray_or_rgb' || width === 3 * TILE_AREA
  const supportsContext = session.outputNames.includes('boardProbs')
  return {
    supportsRgb, supportsContext,
    async predict(tiles, { board = false, rgb = false, context, lowResolution = false } = {}) {
      if (rgb && !supportsRgb) throw new RangeError('This model only accepts grayscale tiles')
      const area = rgb ? 3 * TILE_AREA : TILE_AREA
      const count = tiles.length / area
      if (!Number.isInteger(count) || count < 1) {
        throw new RangeError('Expected one or more contiguous 32 × 32 tiles')
      }
      if (board && count !== 64) throw new RangeError('Board context requires exactly 64 tiles')
      // Prepend the original grid when classifying shifted views of a few
      // squares. The network pools the first 64 tiles and scores every row.
      let data = tiles
      if (context) {
        if (!supportsContext || board || context.length !== 64 * area) {
          throw new RangeError('Supplemental tiles require one reference board and a context-aware model')
        }
        data = new Float32Array(context.length + tiles.length)
        data.set(context)
        data.set(tiles, context.length)
      }
      // Interleave once here. For the dual-width model this also avoids
      // broadcasting every grayscale pixel in the WASM graph.
      if (supportsRgb && !rgb) {
        const mono = data
        data = new Float32Array(mono.length * 3)
        for (let i = 0; i < mono.length; i++) data[3 * i] = data[3 * i + 1] = data[3 * i + 2] = mono[i]
      }
      const rows = count + (context ? 64 : 0)
      const input = new ort.Tensor('float32', data, [rows, data.length / rows])
      const name = (board || context) && supportsContext ? 'boardProbs' :
        lowResolution && session.outputNames.includes('lowResProbs') ? 'lowResProbs' : 'probs'
      const outputs = await session.run({ tiles: input }, [name])
      const predictions = outputs[name].data
      return context ? predictions.subarray(64 * LABELS.length) : predictions
    },
    dispose: () => session.release(),
  }
}
