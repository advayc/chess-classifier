import { TILE_SIZE } from './board.js'

const TILE_AREA = TILE_SIZE ** 2

export async function startClassifier(ort, source) {
  const session = await ort.InferenceSession.create(source, { executionProviders: ['wasm'] })
  return {
    async predict(tiles) {
      if (!tiles.length || tiles.length % TILE_AREA) {
        throw new RangeError('Expected one or more contiguous 32 × 32 tiles')
      }
      const input = new ort.Tensor('float32', tiles, [tiles.length / TILE_AREA, TILE_AREA])
      const { probs } = await session.run({ tiles: input })
      return probs.data
    },
    dispose: () => session.release(),
  }
}
