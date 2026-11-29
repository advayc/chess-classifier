# BetterTile

Read an axis-aligned 2D chessboard crop with a trained convolutional neural network. The package includes the ONNX weights and runs on the CPU through ONNX Runtime Web. The caller supplies the board bounds and can use the predicted placement as the first field of FEN.

The released ONNX weights and model card are also available on [Hugging Face](https://huggingface.co/advaycc/bettertile-chess-classifier).

## Install

```sh
npm install https://github.com/advayc/chess-classifier/releases/download/chess-tile-cnn-v0.2.0/advayc-bettertile-0.2.0.tgz
```

The tarball installs as `@advayc/bettertile`. It includes ESM entry points, TypeScript declarations, and the tested weights. BetterTile is the classifier name. npm publishes the same v0.2.0 classifier as `@advayc/chess-tile-cnn`.

> The board finder (`findBoards`, `readBoard`, `readRegion`, `orientPlacement`) is in this repository's source and is used by the web app. It is not in the published 0.2.0 tarball or npm package. Install the repository source to use it.

## Node.js

In Node.js 22 or later, the package loads the bundled model from disk. This example uses Sharp to open a PNG that is already cropped to the 64 squares.

```sh
npm install sharp
node read-board.mjs board.png
```

```js
// read-board.mjs
import sharp from 'sharp'
import { createTileClassifier, decodeBoard, extractTiles } from '@advayc/bettertile'

const { data: rgb, info: { width, height } } = await sharp(process.argv[2])
  .flatten({ background: '#fff' }).toColourspace('srgb').raw()
  .toBuffer({ resolveWithObject: true })
const data = Float32Array.from({ length: width * height }, (_, i) =>
  0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2],
)
const classifier = await createTileClassifier()
try {
  const tiles = extractTiles({ data, width, height }, { x0: 0, y0: 0, x1: width, y1: height })
  const result = decodeBoard(await classifier.predict(tiles))
  console.log(result.placement, result.minConfidence)
} finally {
  await classifier.dispose()
}
```

Reuse the classifier when reading many boards. With known bounds, `extractTiles` takes one luminance value in `[0, 255]` per screenshot pixel. The right and bottom coordinates are exclusive. `predict` also accepts any positive number of contiguous row-major 32 × 32 grayscale tiles in `[0, 1]`. Its output contains 13 probabilities per tile in `LABELS` order, with `1` for empty. `decodeBoard` expects 64 tiles from the bottom-left square through the top-right square, in screenshot order. Orient a Black-side screenshot before using its placement as FEN.

## Browser

The same import selects the browser build in browser bundlers. Copy the file resolved by `@advayc/bettertile/model` into your static assets and pass its URL to `createTileClassifier(url)`. The browser build also accepts model bytes. If you self-host the ONNX Runtime Web WASM files, configure `env.wasm.wasmPaths` before creating a classifier.

## Model

Version 0.2.0 trains a smaller CNN from scratch. Four convolutions learn features of the piece silhouettes. Two pooling layers reduce the grid, and a 48-unit layer feeds the 13 class scores. Training uses rendered tiles with theme, background, brightness, and crop variation. Board detection (`findBoards`, `readBoard`) and orientation (`orientPlacement`) are in `detect.js` in this package.

The [benchmark and sample reads](https://github.com/advayc/chess-classifier/blob/chess-tile-cnn-v0.2.0/docs/vision/README.md) show where unfamiliar piece styles fail. Softmax scores can be high even when the label is wrong. The model reads piece placement. Side to move, castling rights, and en passant need game context.
