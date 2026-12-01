# BetterTile

Read an axis-aligned 2D chessboard crop with a trained convolutional neural network. The package includes the ONNX weights and runs on the CPU through ONNX Runtime Web. The caller supplies the board bounds and can use the predicted placement as the first field of FEN.

The ONNX weights and model card are also available on [Hugging Face](https://huggingface.co/advaycc/bettertile-chess-classifier).

## Install

```sh
npm install @advayc/chess-tile-cnn
```

npm publishes BetterTile as `@advayc/chess-tile-cnn`. The [v0.3.0 release tarball](https://github.com/advayc/chess-classifier/releases/download/chess-tile-cnn-v0.3.0/advayc-bettertile-0.3.0.tgz) is the same code and installs as `@advayc/bettertile`. Both include ESM entry points, TypeScript declarations, the weights, and, from 0.3.0, the board finder (`findBoards`, `readBoard`, `readRegion`, `orientPlacement`).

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

Version 0.3.0 is the same four-convolution design as 0.2.0 at 1.5x the channel width (689 kB). It was trained on two sources:

- 262,144 single tiles rendered from piece sprites over flat colours and board textures;
- 1.47 million tiles cut from 23,000 rendered site boards (`training/site-boards.mjs`): Chess.com textures and Lichess colours, last-move highlights, check glow, legal-move dots, capture rings, arrows, and rank and file letters inside the edge squares. The tiles are cut with up to 7% grid error.

Dots, rings, highlights, arrows and coordinates are always labelled as the square underneath them, so the model reports only pieces. 0.2.0 read a Chess.com move dot as a piece; 0.3.0 does not.

`readBoard` snaps the grid to the square edges, then averages the CNN over that grid and four one-pixel shifts of it. Squares whose label changes under a shift are flagged.

On 400 unseen site screenshots (`scripts/vision/site-benchmark.mjs`, seeds 4242 and 777), 397 were read exactly. The 3 misses were flagged; none was marked reliable. Each miss was a piece read as the wrong colour, from sets whose black pieces are blue or grey and look almost the same as white once converted to grayscale. Retrain with `training/train.py`; `training/colab.md` has the GPU steps.

Softmax scores can be high even when the label is wrong. The model reads piece placement. Side to move, castling rights, and en passant need game context. It is meant for 2D screenshots, not photos or 3D boards.
