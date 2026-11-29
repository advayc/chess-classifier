# BetterTile benchmarks

[Model on Hugging Face](https://huggingface.co/advaycc/bettertile-chess-classifier) · [Watch the timed comparison](https://github.com/advayc/chess-classifier/releases/download/chess-tile-cnn-v0.2.0/chess-tile-cnn-social.mp4) · [Install the Node package](../../packages/bettertile) · [Technical report (PDF)](report.pdf) · [Per-image data](benchmark.json)

[![Fenshot and BetterTile stop their clocks after reading the same Chess.com screenshot](demo-poster.png)](https://github.com/advayc/chess-classifier/releases/download/chess-tile-cnn-v0.2.0/chess-tile-cnn-social.mp4)

BetterTile is the classifier name. The v0.2.0 classifier is published as `@advayc/chess-tile-cnn` on npm and installs as `@advayc/bettertile` from the release tarball. The application uses a board finder from this repository.

## What the network reads

BetterTile's own finder locates the checkerboard (the tables below are historical: they were measured when Fenshot supplied the bounds). The screenshot worker bilinearly samples the proposed bounds into a 256 × 256 grid, normalizes luminance to `[0, 1]`, and sends 64 tiles to the CNN at once. The model runs the same filters on every tile. Detected pieces get a box and a short label (`wN`, `bK`, …). Pawn direction decides which side is at the bottom. The worker flags low-confidence squares before the user confirms the position.

![The screenshot, sampled grayscale grid, and detected position with review labels](pipeline.png)

A 5 × 5 convolution with stride 2 produces 16 maps at 16 × 16. The next three convolutions use 3 × 3 kernels with 24, 40, and 56 channels. Batch normalization and a ReLU follow each convolution. Max pooling after convolutions two and three reduces the grid to 8 × 8 and then 4 × 4. The 896 final activations feed 48 dense units, then 13 scores. A softmax assigns probability to empty or one of the six pieces in each color. The figure follows a **real knight tile** through the shipped weights.

![One knight tile, three feature-map stacks with actual model activations, and its three highest output probabilities](architecture.png)

The model trains from scratch on rendered sprites over flat colors or board textures. Training varies glyph size, facing, background, position, brightness, noise, and annotations. The loss uses 0.02 label smoothing. The final training run gives extra weight to Horsey, Kiwen Suwi, and XKCD after an earlier candidate misread those styles. The release uses the checkpoint with the highest square accuracy on a separate rendered validation split. Training uses rendered tiles and never reads the benchmark images. The regression inputs helped identify which piece styles to include.

## Benchmarks

| Measure | Fenshot 0.1.6 | BetterTile 0.1.0 | BetterTile 0.2.0 |
| --- | ---: | ---: | ---: |
| Upstream screenshots and diagrams | 11/11 | 11/11 | 11/11 |
| Familiar rendered themes | 45/48 | 46/48 | 46/48 |
| Monarchy and Minimal Warmth | 0/24 | 5/24 | 24/24 |
| Kiwen Suwi and XKCD | 44/48 | 6/48 | 40/48 |
| Held-out Chessboart | 23/24 | 21/24 | 24/24 |
| **All exact boards** | **123/155** | **89/155** | **145/155** |
| Exact-board failure rate | 20.6% | 42.6% | 6.5% |
| Missed or rejected | 23 | 40 | 0 |
| Wrong, warned | 9 | 10 | 10 |
| Wrong, passed confidence | 0 | 16 | 0 |
| Tile accuracy with known bounds | 99.1% | 94.7% | 99.8% |
| Board-free inputs rejected | 25/25 | 25/25 | 25/25 |

| Measure | Fenshot 0.1.6 | BetterTile 0.1.0 | BetterTile 0.2.0 |
| --- | ---: | ---: | ---: |
| 64-tile inference, median / p95 | 66.1 / 105.8 ms | 33.8 / 52.4 ms | 19.8 / 32.7 ms |
| Full scan, median / p95 | 362.5 / 1580.2 ms | 242.7 / 943.2 ms | 124.9 / 460.9 ms |
| ONNX weights | 1289 kB | 428 kB | 310 kB |

On an Apple M3, v0.2.0 was faster on 147/155 paired full scans against Fenshot. The median speedup of the per-image pairs was 2.84× for the full scan and 3.28× for inference.

![Warm p50 and p95 for inference and full scan, with one point per paired full scan](benchmark.png)

![Board failure rates, missed boards, flagged wrong reads and unflagged wrong reads by model](accuracy.png)

### Tile extraction follow-up

The branch now precomputes sampling coordinates and writes each tile row contiguously. On 154 detected image crops on the Apple M3, median tile extraction dropped from **1.72 ms to 0.78 ms**. The before and after runs produced bit-identical input tensors. This measures preprocessing alone. The comparison above still describes the published 0.2.0 run.

```sh
git fetch origin tag chess-tile-cnn-v0.2.0
npx tsx scripts/vision/benchmark-sampler.mjs /tmp/chess-vision-benchmark-images
```

[Sampler measurements](sampler-benchmark.json)

### How to read the numbers

- **Exact placement** requires all 64 squares to match after orientation. A missed or rejected board, wrong orientation, or single wrong piece counts as a failure.
- **Wrong, passed confidence** counts incorrect plausible boards that the worker would present without a low-confidence warning. A high softmax score is the model's confidence in a class. It can be wrong.
- **Tile accuracy with known bounds** runs the model on the ground-truth crop when bounds exist. It scores screenshot-order labels before orientation. The JSON also includes the full scan's result, confidence and mismatched squares.
- **Warm inference** times one 64-tile tensor batch with no crop extraction or decoding. **Full scan** starts at the grayscale image and includes search, candidate crops, CNN calls and orientation. Both exclude file decode, WASM/model startup, browser rendering and Stockfish.
- Both packages see the same images, including the same proposed-board algorithm in the full scan. Fenshot uses its own tile extraction and decoder for the full scan. The inference comparison uses the same pre-cropped tensor for all three models. The benchmark warms the sessions and varies run order for each input. Each paired full scan uses one sample per labeled screenshot. The per-image JSON retains every timing sample.
- **Upstream** contains ten PNG screenshots and print diagrams plus one grayscale fixture. Some show the same game position. **Familiar** and **prior weak** rerun the v0.1.0 synthetic cases. Monarchy and Minimal Warmth were held out of v0.1.0 and are in v0.2.0 training. **Style regression** uses Kiwen Suwi and XKCD. Both appear in the Fenshot training asset list and entered the final v0.2.0 training set after the first candidate struggled on them. **Held-out** uses Chessboart, which remains outside BetterTile training and is absent from Fenshot’s published asset list. These three styles have 24 rendered boards each, across six treatments and two orientations. [Upstream training asset list](https://github.com/scoriiu/fenshot/blob/c7c2255e26ddeab5dcc785916ebdb27b33ee6aed/tools/tile-classifier/download-assets.ts)
- The 25 negative controls include one upstream screenshot without a board, empty checkerboards, and generated interface grids. Model file sizes count ONNX weights only. Results describe these inputs and this machine.

## Sample reads

![Detector overlays for three different screenshots, including a hard case](examples.png)

The video starts both clocks together and freezes each clock at its recorded time. The video replays the sequentially measured scans at one-fifth speed. The background music is generated by the demo script. These examples illustrate the results in the full benchmark.

| Screenshot | Fenshot 0.1.6 | BetterTile 0.2.0 |
| --- | ---: | ---: |
| Chess.com green board (`chesscom-italian-white.png`) | 64/64 in 241.7 ms | 64/64 in 166.5 ms |
| Minimal Warmth (`lichess-minimal-warmth-10`) | rejected in 759.5 ms | 64/64 in 124.4 ms |
| Small Chessboart JPEG (`lichess-chessboart-small-jpeg-3.png`) | 64/64 in 154.4 ms | 64/64 in 174.9 ms |
| XKCD, flagged color error (`lichess-xkcd-highlighted-4.png`) | 64/64 in 317.1 ms | 63/64, review flagged in 297.0 ms |

BetterTile took longer on the small Chessboart JPEG. In the XKCD example it flagged the read for review and got `h6` wrong (`P` instead of `p`). The red overlay uses the known labels to show the error. Across the XKCD cohort Fenshot got 20/24 boards exactly right and BetterTile got 16/24.

In the site, open **Screenshot detection** to inspect the box around each piece. If the side at the bottom was inferred incorrectly, use **Correct orientation**.

The browser build read all 64 squares correctly in each of these three uploads. The screenshots show the site's per-square confidence readout.

[![Chess.com board with per-piece detection boxes](chess-scan.png)](chess-scan.png)

[Minimal Warmth, white king on e1](examples/minimal-warmth.png) · [Printed diagram, black pawn on h6](examples/book.png)

## Current board finder

The current app uses BetterTile's own finder. In a separate Node CPU run on the same suite, 146/155 boards were exact. Of those, 106 were unflagged and 40 were flagged for review. All nine wrong placements were flagged, and the finder rejected all 25 board-free inputs. The release timing comparison describes the earlier Fenshot-based setup.

## Reproduce

Run from the repository root. The established model ships in the package. Train separately if you want a new checkpoint.

```sh
npm ci
python3.11 -m venv /tmp/chess-vision-env
/tmp/chess-vision-env/bin/pip install -r packages/bettertile/training/requirements.txt
node packages/bettertile/training/fetch-themes.mjs /tmp/chess-vision-themes
/tmp/chess-vision-env/bin/python packages/bettertile/training/train.py \
  --device mps --themes /tmp/chess-vision-themes --output /tmp/chess-tile-cnn-trained.onnx \
  --samples 262144 --epochs 16 --seed 6084
```

> Historical note: the tables, figures, and video here compare v0.2.0 with Fenshot 0.1.6. The application no longer uses Fenshot. Fixtures and the baseline still come from its MIT-licensed repository; see [NOTICES.md](NOTICES.md) (also served at `/third-party-notices.txt`). Reproducing the comparison needs `npm install --no-save @scoriiu/fenshot@0.1.6`.

Use `--device cpu` without Apple Metal. Floating-point results can vary by device. The file hashes in the benchmark identify the exact weights used.

```sh
git clone https://github.com/scoriiu/fenshot.git /tmp/chess-vision-reference
git -C /tmp/chess-vision-reference checkout c7c2255e26ddeab5dcc785916ebdb27b33ee6aed
git show 8daa98e:packages/bettertile/model/chess-tile-cnn-v1.onnx > /tmp/chess-tile-cnn-v1.onnx
npm run benchmark:vision -- \
  --fixtures /tmp/chess-vision-reference/packages/fenshot/tests/fixtures \
  --themes /tmp/chess-vision-themes \
  --legacy /tmp/chess-tile-cnn-v1.onnx \
  --images-dir /tmp/chess-vision-benchmark-images
node scripts/vision/detect-benchmark.mjs \
  --fixtures /tmp/chess-vision-reference/packages/fenshot/tests/fixtures \
  --themes /tmp/chess-vision-themes
npm run test:vision
```

The v0.1.0 ONNX file is also in the original [release tarball](https://github.com/advayc/chess-classifier/releases/tag/chess-tile-cnn-v0.1.0). Piece art comes from this site's themes and Lichess at [revision 92da3a1](https://github.com/lichess-org/lila/tree/92da3a134970547e9664326c7e21bc873e40f9d7/public/piece). The npm tarball contains the trained weights and JavaScript API. The fetched sprites stay outside the package.

```sh
/tmp/chess-vision-env/bin/pip install matplotlib==3.11.2 onnxruntime==1.32.0
/tmp/chess-vision-env/bin/python scripts/vision/figures.py
/tmp/chess-vision-env/bin/python scripts/vision/demo.py --images-dir /tmp/chess-vision-benchmark-images \
  --case chesscom-italian-white.png 'Chess.com green board' \
  --case lichess-minimal-warmth-10 'Minimal Warmth' \
  --case lichess-chessboart-small-jpeg-3.png 'Small Chessboart JPEG' \
  --case lichess-xkcd-highlighted-4.png 'XKCD, flagged color error'
/tmp/chess-vision-env/bin/python scripts/vision/diagrams.py \
  --images-dir /tmp/chess-vision-benchmark-images --image chesscom-italian-white.png
(cd docs/vision && tectonic report.tex)
cp docs/vision/report.pdf public/docs/bettertile-report.pdf
```
