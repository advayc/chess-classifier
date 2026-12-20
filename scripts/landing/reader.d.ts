// The example image uses the reader's internal RGB sampler. Keep the types
// for that build-only import here, outside the model's public API.
declare module '*/packages/bettertile/board.js' {
  import type { BoardBounds, GrayImage } from '@advayc/bettertile'
  export { TILE_SIZE } from '@advayc/bettertile'
  export function smoothTiles(image: GrayImage, bounds: BoardBounds, indices: number[], rgb: boolean): Float32Array
}

declare module '*/packages/bettertile/detect.js' {
  export { rgbaToGray } from '@advayc/bettertile'
}
