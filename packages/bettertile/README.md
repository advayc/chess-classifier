# BetterTile

Read a chess screenshot or a photo of a physical board. The reader finds the grid, samples the 64 squares and runs the selected model locally with ONNX Runtime Web. The result is the piece-placement field of FEN. The image stays on the device.

[Models on Hugging Face](https://huggingface.co/advaycc/bettertile-chess-classifier) · [Photo evaluation](https://github.com/advayc/chess-classifier/tree/main/docs/vision/photo/v51) · [Photo training](https://github.com/advayc/chess-classifier/actions/workflows/photo.yml) · [Screenshot evaluation](https://github.com/advayc/chess-classifier/tree/main/docs/vision/v4) · [Screenshot training](https://github.com/advayc/chess-classifier/blob/main/packages/bettertile/training/colab.md)

## Install from source

Use Node.js 22.12 or newer. The [Hugging Face quickstart](https://huggingface.co/advaycc/bettertile-chess-classifier#run-both-examples) includes both sample images and a runnable reader. To use the package from source, run these commands at the [GitHub repository](https://github.com/advayc/chess-classifier) root.

```sh
npm ci
npm pack ./packages/bettertile
```

Install the resulting archive in your project, replacing the path below.

```sh
npm install /path/to/advayc-bettertile-0.5.1.tgz onnxruntime-web@1.27.0 sharp@0.35.5
```

## Read a photo

A near-overhead view with all four corners visible works best. For angled or cropped images, you can supply the corners yourself. Save this as `read-photo.mjs` and run `node read-photo.mjs board.jpg`.

```js
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { createTileClassifier, readPhoto, rgbaToGray } from '@advayc/bettertile'

const { data, info } = await sharp(process.argv[2]).rotate()
  .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
  .toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true })
const image = rgbaToGray(data, info.width, info.height)
const weights = await readFile(new URL(import.meta.resolve('@advayc/bettertile/photo-model')))
const photo = await createTileClassifier(weights)
try {
  const read = await readPhoto(image, photo)
  if (!read) console.log('No grid found')
  else if (read.unknown.length) console.log('Review hidden tiles', read.unknown)
  else console.log(read.orientedPlacement)
} finally {
  await photo.dispose()
}
```

`readPhoto` requires RGBA pixels. It returns null when it cannot fit the grid. Bounds and confidences refer to the returned 512 × 512 corrected image. For a manual scan pass `{ photoCorners }` as the third argument with four normalized `{x, y}` points marking the outer corners at a8, h8, h1, a1. They may extend beyond the image. `placement` and `unknown` use the aligned view, with tile indices starting at the bottom left. `orientedPlacement` applies the estimated viewing side. Unseen squares are blank placeholders until reviewed. Each non-null entry in `alternatives` gives a second choice for the matching tile. An empty string denotes a vacant square. Always check orientation and piece types.

## Read a screenshot

Save this as `read-board.mjs` and run `node read-board.mjs screenshot.png`. In Node, the classifier loads the bundled model from disk.

```js
import sharp from 'sharp'
import { createTileClassifier, orientPlacement, readRegion, rgbaToGray } from '@advayc/bettertile'

const { data, info } = await sharp(process.argv[2])
  .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
  .toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true })
const image = rgbaToGray(data, info.width, info.height)
const classifier = await createTileClassifier()
try {
  const read = await readRegion(image, classifier)
  if (!read) {
    console.log('No complete board found')
  } else {
    const result = orientPlacement(read.placement, { image, bounds: read.corners })
    console.log(result.placement, result.orientation, read.reliable ? 'Check orientation' : 'Review pieces and orientation')
  }
} finally {
  await classifier.dispose()
}
```

Reuse a classifier for multiple screenshots. `rgbaToGray` composites transparency over white for grid detection and retains the original RGBA buffer for models that accept color. A plain `{ data, width, height }` object with luminance in the range 0–255 runs the grayscale path. Pass `{ cropped: true }` as the third argument of `readRegion` when the user has explicitly cropped to the board.

- `read.placement` follows the screen from the top left. `orientPlacement` maps the result to White’s perspective, estimating the viewing direction from pawns and, when needed, printed coordinates. Its `orientation` names the side at the bottom of the original image.
- `read.corners` uses pixels of the supplied image, with exclusive right and bottom edges. The 64 entries in `read.confidences` run left to right starting on the **bottom** row. Entry zero is the bottom-left square on screen.
- A manual crop can cut through the outer squares. When the seven internal lines on each axis and the central six-by-six pattern still agree, the reader can return a partial estimate with `clipped: true` and `reliable: false`. The estimated corners can extend beyond the image. All 28 edge squares need review. A wider crop with four visible corners is preferable.
- `read.reliable` checks material counts, confidence and stability under small shifts. It does not certify legality or orientation. Check low-confidence squares, the viewing direction, side to move, castling rights and en passant before analysis.
- With a screenshot and bounds, `orientPlacement` checks printed coordinates. It lets those labels decide which side is at the bottom when either side has two pawns or fewer, or their mean ranks are less than 1.5 squares apart. It sets `orientationUncertain` when those pawns lack legible coordinates or when two strong cues disagree. On crowded boards it may use the kings and the distribution of pieces to break a tie. Ask the user to confirm the side at the bottom whenever orientation is uncertain, even if `read.reliable` is true.

## Classify a screenshot with known bounds

```js
import { decodeBoard, extractTiles } from '@advayc/bettertile'

// Use an open classifier and the image from the example above.
const tiles = extractTiles(image, { x0, y0, x1, y1 })
const read = decodeBoard(await classifier.predict(tiles, { board: true }))
```

`extractTiles` produces a grayscale batch of 64 normalized 32 × 32 tiles. With `board: true`, the network shares information about the board style across the 64 rows. This direct call bypasses the grid search and shifted rechecks.

| Input to `predict` | Result |
| --- | --- |
| `tiles` | Independent predictions for any positive number of contiguous row-major grayscale tiles |
| `tiles, { board: true }` | Board-aware predictions for exactly 64 tiles |
| `tiles, { rgb: true, board: true }` | The same, with interleaved RGB samples in the range 0–1 |
| `extra, { context: tiles }` | Predictions for extra grayscale tiles using a 64-tile reference board |

Each result is a flat `Float32Array` with 13 probabilities per tile in `LABELS` order, `1KQRBNPkqrbnp`. The digit means empty. RGB rechecks require `rgb: true` and RGB inputs for both arrays. `supportsRgb` and `supportsContext` describe the loaded model.

## Browser

A browser bundler selects the ESM browser entry. Copy the file resolved by `@advayc/bettertile/model` or `@advayc/bettertile/photo-model` to your static assets and pass its URL or raw bytes to `createTileClassifier`. When self-hosting the WASM runtime, set `env.wasm.wasmPaths` before creating a classifier. See the [worker](https://github.com/advayc/chess-classifier/blob/main/src/vision.worker.ts) for a single-threaded example.

## Source and weights

The JavaScript reader is [MIT licensed](https://huggingface.co/advaycc/bettertile-chess-classifier/blob/main/LICENSE). See [weight provenance](WEIGHTS.md) for training data and terms for the two ONNX files. The package includes the 0.4 screenshot model and the 0.5.1 photo ensemble. Both return tile scores. The reader handles alignment, orientation and review.
