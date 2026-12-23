---
library_name: onnx
inference: false
pipeline_tag: image-classification
license: other
license_name: bettertile-weight-notes
license_link: https://huggingface.co/advaycc/bettertile-chess-classifier/blob/main/WEIGHTS.md
tags:
- chess
- chess-position-recognition
- chessboard
- fen
- computer-vision
- onnxruntime
- webassembly
model-index:
- name: BetterTile 0.5.1
  results:
  - task:
      type: image-classification
      name: Screenshot reader
    dataset:
      type: bettertile-rendered-screenshots
      name: BetterTile paired screenshots (6,144 synthetic grayscale pages)
    metrics:
    - type: exact_boards
      name: Exact placements in screen order out of 6,144
      value: 6136
    - type: oriented_boards
      name: Exact placements with orientation out of 6,144
      value: 6085
    source:
      name: Paired screenshot benchmark
      url: https://github.com/advayc/chess-classifier/tree/main/docs/vision/v4
  - task:
      type: image-classification
      name: Photo reader
    dataset:
      type: chess-board-dataset
      name: Chess Board Dataset (88 original views used during development)
    metrics:
    - type: oriented_photos
      name: Exact placements with orientation out of 88
      value: 73
    source:
      name: Photo replay
      url: https://github.com/advayc/chess-classifier/tree/main/docs/vision/photo/v51
---

<a href="https://chess.advay.ca/"><img src="https://huggingface.co/advaycc/bettertile-chess-classifier/resolve/main/media/bettertile.png" alt="BetterTile — Chess analysis in your browser. Review games with Stockfish 19 and turn screenshots into editable positions."></a>

**BetterTile 0.5.1** reads a chess position from a **2D screenshot** or a **photo of a physical board**. It runs locally in a browser or Node.js. The JavaScript reader finds the grid, classifies each square with ONNX Runtime and returns the piece-placement field of Forsyth–Edwards Notation (FEN).

[Try a photo](https://chess.advay.ca/position?example=photo) · [Try a screenshot](https://chess.advay.ca/position?example=bishop) · [Reader API](https://huggingface.co/advaycc/bettertile-chess-classifier/blob/main/API.md) · [Source and training](https://github.com/advayc/chess-classifier/tree/main/packages/bettertile) · [Technical report](https://chess.advay.ca/docs/bettertile-report.pdf)

## Choose the reader

| Input | Weights | What the reader does |
| --- | --- | --- |
| Flat, upright digital board | [Screenshot 0.4](https://huggingface.co/advaycc/bettertile-chess-classifier/resolve/main/model/chess-tile-cnn-v4.onnx) · 2.07 MB | Locates the grid on a page, compares tiles with the rest of the board and checks orientation using pieces and printed coordinates. |
| Physical board | [Photo 0.5.1](https://huggingface.co/advaycc/bettertile-chess-classifier/resolve/main/model/photo-v5-1.onnx) · 1.57 MB | Corrects perspective, reads rotated views of each tile and checks uncertain squares with shifted crops. |

Version 0.5.1 keeps the 0.4 screenshot weights. It adds two networks trained for blur and compression to the original photo network. The reader supports angled photos, manually aligned corners, partial boards and second choices for ambiguous squares.

## Run both examples

Use Node.js 22.12 or newer and the [Hugging Face CLI](https://huggingface.co/docs/huggingface_hub/guides/cli). This download includes the reader, both models, TypeScript declarations and sample images.

```sh
hf download advaycc/bettertile-chess-classifier --local-dir bettertile
cd bettertile
npm install --no-save onnxruntime-web@1.27.0 sharp@0.35.5
node examples/read.mjs photo examples/board-photo.jpg
node examples/read.mjs screenshot examples/screenshot.jpg
```

Replace the last filename with your own image and choose the matching mode. The example prints the placement to standard output. It stops if the grid is missing or the reader reports an incomplete board. See [read.mjs](https://huggingface.co/advaycc/bettertile-chess-classifier/blob/main/examples/read.mjs) for image decoding and [the API guide](https://huggingface.co/advaycc/bettertile-chess-classifier/blob/main/API.md) for browser setup, confidence scores and manual corners.

### From a photo to a position

| Camera image | Position read by BetterTile |
| :---: | :---: |
| <img src="https://huggingface.co/advaycc/bettertile-chess-classifier/resolve/main/examples/board-photo.jpg" width="320" alt="Physical chessboard with a white knight on d4 and a black bishop on c8"> | <img src="https://huggingface.co/advaycc/bettertile-chess-classifier/resolve/main/examples/position.png" width="320" alt="Diagram drawn from the reader's predicted placement, with White at the bottom"> |

```text
r1b1kb1r/ppqp1ppp/2n1pn2/8/3NP3/2N3P1/PPP2P1P/R1BQKB1R
```

This is the first command’s output for a reframed photo from the evaluation collection. Check the pieces and viewing side before analysis. A board image alone cannot establish whose turn it is, castling rights, the en passant target or the move counters.

### What happens when the camera tilts?

<img src="https://huggingface.co/advaycc/bettertile-chess-classifier/resolve/main/media/perspective.png" alt="A simulated tilt of the sample board, the grid after perspective correction and the resulting position">

The reader locates the grid and maps it to a 512 × 512 image. In this [simulated tilt](https://chess.advay.ca/position?example=tilted), the position matches the overhead view. Run `node examples/read.mjs photo examples/tilted.png` to check it. Real pieces can hide each other at steep angles.

<img src="https://huggingface.co/advaycc/bettertile-chess-classifier/resolve/main/media/crop.png" alt="The cropped input is missing the a-file. The reader marks all eight squares with question marks. The full reference is shown separately.">

In [this crop](https://chess.advay.ca/position?example=cropped), the entire a-file is missing. The reader flags all eight unseen squares. The board on the right is the full reference for comparison. The command-line example rejects `examples/cropped.png` to prevent a partial position from being mistaken for a complete one.

For photos, start with an overhead view and all four corners visible. In the [web app](https://chess.advay.ca/position?mode=photo), choose **Align corners** when the grid is off. Match a8, h8, h1 and a1, extending the grid beyond the photo if needed. Fill in every square marked **?**. The API lists these squares in `unknown` and leaves blank placeholders in the placement.

### Reading through a move arrow

<img src="https://huggingface.co/advaycc/bettertile-chess-classifier/resolve/main/media/screenshot.png" alt="A move arrow crosses the bishop on c3. The middle panel enlarges the actual 32 by 32 RGB sample. The reader identifies a white bishop.">

In the [full screenshot](https://huggingface.co/advaycc/bettertile-chess-classifier/resolve/main/examples/screenshot.jpg), the arrow passes through the white bishop on c3. The reader uses the other 63 squares to recognize the piece style. All 64 squares and the orientation match the rendered position.

## How well does it read a whole board?

These results measure the **full reader**. One missing, extra or misidentified piece costs the entire board. A missed grid is also a failure. Review warnings do not disqualify a correct read.

### Screenshots

| Evaluation | All 64 squares in screen order | Also correct orientation |
| --- | ---: | ---: |
| 0.4 reader in Node, synthetic grayscale pages | 6,136 / 6,144 | 6,085 / 6,144 |
| 0.4 browser worker, same files decoded by Chrome | 6,134 / 6,144 | 6,083 / 6,144 |
| 0.5.1 worker, separate app-rendered regression set | 156 / 156 | 151 / 156 |

The first row includes one missed grid and seven incorrect placements. Another 51 boards had the right pieces but the wrong orientation. The pages use new rendering seeds and familiar artwork. Of the 5,482 pages whose placements were absent from training and validation in either orientation, 5,475 matched in screen order. The Chrome replay reuses the same files. The regression set covers 39 app piece sets.

[Paired measurements and limits](https://github.com/advayc/chess-classifier/tree/main/docs/vision/v4) · [Chrome replay](https://github.com/advayc/chess-classifier/blob/main/docs/vision/v4/app/summary.json) · [0.5.1 regression](https://github.com/advayc/chess-classifier/blob/main/docs/vision/photo/v51/screenshots.json)

### Physical boards

<img src="https://huggingface.co/advaycc/bettertile-chess-classifier/resolve/main/media/photo-results.png" alt="Exact positions out of 88 for 0.5 and 0.5.1. Original 66 to 73, light compression 61 to 71, moderate degradation 41 to 63, severe degradation 0 to 18, rotated 34 to 72, rotated and degraded 0 to 50, simulated tilt 7 to 64.">

The largest gain was on simulated tilt, from 7 to 64 exact positions. Severe blur and compression still caused 70 failures. A high square score can hide those errors.

| Input to the Chrome worker | Exact, including orientation | Correct squares |
| --- | ---: | ---: |
| Original views | 73 / 88 | 5,603 / 5,632 |
| Rotated | 72 / 88 | 5,586 / 5,632 |
| Simulated tilt | 64 / 88 | 5,499 / 5,632 |
| Severe blur and JPEG compression | 18 / 88 | 5,436 / 5,632 |

The same 88 photos cover 80 positions on familiar equipment. We used these cases during scanner development. The rows are different views of those cases, so they cannot predict performance on an unfamiliar set. Simulated tilt projects a flat crop and cannot reproduce one piece hiding another.

**Cropped boards** are scored on visible squares only. Automatic alignment missed 44 grids and got every visible square right on 38 of 88 inputs. With the true corners and orientation supplied, 77 of 88 matched on visible squares and all 1,056 hidden squares were marked unknown. Hand-placed corners may be less precise. Neither figure counts recovered full positions.

[All 12 photo conditions, paired baseline and per-image predictions](https://github.com/advayc/chess-classifier/tree/main/docs/vision/photo/v51)

## Direct ONNX inference

Both graphs classify **32 × 32 tiles**. To pass a complete image, use the reader above. For raw inference, feed the input named `tiles` as a float32 matrix with values in [0, 1]. Flatten each tile in row-major order. RGB channels are interleaved per pixel.

| Graph | Input shape | Outputs, each shaped `[N, 13]` |
| --- | --- | --- |
| Screenshot | `[N, 1024]` grayscale or `[N, 3072]` RGB | `probs` for independent tiles. For `boardProbs`, put all 64 tiles of one board first, followed by any extra views of its squares. |
| Photo | `[N, 3072]` RGB | `probs` averages three networks. `lowResProbs` uses the optical-blur network alone. |

Each output row follows `1 K Q R B N P k q r b n p`. The first class means empty, uppercase means White and lowercase means Black. The JavaScript sampler starts at the **bottom left** of the aligned image and moves right, one rank at a time. FEN lists the top rank first.

### Screenshot model

Four convolutional layers encode each tile. The [screenshot network](https://github.com/advayc/chess-classifier/blob/93011d7c61983eac6ee0436fe7f2eb473d668429/packages/bettertile/training/train_board.py) combines those features with a shared representation of the board. When any of the first 64 primary board scores peaks below 0.985, the graph consults a second network. It then combines logits with weights of 0.6 and 0.4 before softmax.

### Photo model

<img src="https://huggingface.co/advaycc/bettertile-chess-classifier/resolve/main/media/recheck.png" alt="The actual four rotated views and 25 shifted crops of c8 in the sample photo, followed by the black bishop prediction with a score of 0.742.">

The black bishop on c8 was the hardest square in the example photo. The reader averaged four rotated views, then checked 25 shifted crops because the best score was below 0.90. It gives the shifted mean twice the weight of the first mean. The final bishop score was **0.742**.

The reader selects `lowResProbs` when either projected square spacing at the grid center is below 24 pixels. It offers a second choice when the best score is below 0.90 and the next score reaches 0.08. Scores guide review and do not measure the probability that the whole position is correct.

## Training and provenance

- **Screenshots.** Each network trained on the same 90,112 rendered boards and 589,824 individual tiles, totaling 6,356,992 labeled squares. Grayscale validation on 2,048 boards selected epochs 25 and 23. A separate coordinate reader is bundled in the JavaScript package. [Training recipe and input hashes](https://github.com/advayc/chess-classifier/blob/main/packages/bettertile/training/colab.md)
- **Photos.** The [Chess Board Dataset](https://github.com/samryan18/chess-dataset/tree/62a8f5b0a45a931c91fd11bf6e1fe0c9fa0d25d9) contains 500 photos. Grouping duplicate placements gave 372 training, 40 validation and 88 evaluation photos. Neighboring moves can cross splits. The two new networks trained for 48 epochs each. Validation selected epoch 43 for compression and epoch 41 for optical blur. [Training runs and assembly](https://github.com/advayc/chess-classifier/tree/main/docs/vision/photo/v51)
- **Release.** [BetterTile 0.5.1 source](https://github.com/advayc/chess-classifier/tree/93011d7c61983eac6ee0436fe7f2eb473d668429/packages/bettertile) by Advay Chandorkar · [Weight checksums](https://huggingface.co/advaycc/bettertile-chess-classifier/blob/main/SHA256SUMS) · [Previous 0.3.0 Hub snapshot](https://huggingface.co/advaycc/bettertile-chess-classifier/tree/d7989822ba13c13c8b6ae5936ca883564ac89ad0)

The reader source is [MIT licensed](https://huggingface.co/advaycc/bettertile-chess-classifier/blob/main/LICENSE). The training artwork and photo dataset have separate terms. See [weight provenance and license notes](https://huggingface.co/advaycc/bettertile-chess-classifier/blob/main/WEIGHTS.md) and [third-party notices](https://huggingface.co/advaycc/bettertile-chess-classifier/blob/main/NOTICES.md) before reuse.
