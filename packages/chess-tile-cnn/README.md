# Chess Tile CNN

A trained convolutional neural network that reads the 64 squares of an axis-aligned 2D chessboard. The package includes its ONNX weights. Inference runs locally through ONNX Runtime Web.

```sh
npm install https://github.com/advayc/chess-classifier/releases/download/chess-tile-cnn-v0.1.0/advayc-chess-tile-cnn-0.1.0.tgz
```

Copy the model at `import.meta.resolve('@advayc/chess-tile-cnn/model')` to a static asset in your web build. Pass its URL to the classifier, or read the model into a `Uint8Array` in Node. Reuse the classifier across requests, and call `dispose()` when you are done with it.

```js
import { createTileClassifier, decodeBoard, extractTiles } from '@advayc/chess-tile-cnn'
import { env } from 'onnxruntime-web/wasm'

env.wasm.numThreads = 1
const classifier = await createTileClassifier('/models/chess-tile-cnn-v1.onnx')
const grayImage = { data: grayscalePixels, width, height } // luma in [0, 255]
const bounds = { x0: left, y0: top, x1: right, y1: bottom } // right/bottom are exclusive
const result = decodeBoard(await classifier.predict(extractTiles(grayImage, bounds)))
console.log(result.placement, result.minConfidence)
```

`predict()` also accepts smaller or larger batches. Supply contiguous row-major 32 × 32 grayscale tiles in `[0, 1]`. Its flat output has 13 probabilities per tile in `LABELS` order, where `1` means empty. For board decoding, the 64 tiles run from A1 at the image's bottom left to H8 at its top right. Board location, orientation, and other FEN fields are the caller's responsibility.

The model was trained from scratch on synthetic tiles. It follows Fenshot 0.1.6's published tensor and label conventions for compatibility. The website still uses Fenshot to locate the board and infer orientation. See the [training and evaluation instructions](https://github.com/advayc/chess-classifier/blob/chess-tile-cnn-v0.1.0/docs/vision/README.md).

Monarchy and Minimal Warmth are left out of training. On 24 rendered boards from those sets, these weights match 5 boards exactly. One Minimal Warmth board is wrong only on the color of a king, and that read still clears the 0.7 confidence floor (`lichess-minimal-warmth-10` in the benchmark).
