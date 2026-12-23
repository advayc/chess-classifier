# BetterTile board recognition

BetterTile 0.5.1 includes two local readers. Choose **photo** for a physical board or **screenshot** for a flat digital board. Each returns the piece-placement field of FEN. Check the pieces and viewing side, then supply the remaining game state before analysis.

[Hugging Face](https://huggingface.co/advaycc/bettertile-chess-classifier) · [Package API](../../packages/bettertile/) · [Technical report (PDF)](../../public/docs/bettertile-report.pdf) · [Weight provenance](../../packages/bettertile/WEIGHTS.md)

From the repository root, run `npm ci` with Node.js 22.12 or newer. Try the two example images built into this checkout.

```sh
node packages/bettertile/examples/read.mjs photo public/landing/board-photo.jpg
node packages/bettertile/examples/read.mjs screenshot docs/vision/v4/example.jpg
```

## Physical boards

The [0.5.1 Chrome replay](photo/v51/) read **73 of 88** original photos exactly, including orientation. With severe blur and compression, 18 matched. These views cover 80 positions on equipment used during development. Scores for cropped boards cover visible squares only. Fill in every unknown square before using a position.

The [photo workflow](../../.github/workflows/photo.yml) combines two new networks with the [frozen 0.5 network](../../packages/bettertile/training/photo-v5.onnx). The [data split and baseline](photo/) explain which examples were used for training and evaluation.

## Screenshots

The [0.4 screenshot reader](v4/) remains part of 0.5.1. On 6,144 synthetic grayscale pages, **6,136** matched in screen order and **6,085** also matched in orientation. The [0.5.1 regression check](photo/v51/screenshots.json) separately measures the browser worker on the app’s own themes.

[![Three timed reads of the same board images with BetterTile 0.3 and 0.4](films/comparison.webp)](films/comparison.mp4)

[Watch the comparison](films/comparison.mp4) · [Watch a screenshot become a position](films/scan.mp4) · [See the shot list and timing method](../../scripts/vision/films/)

The comparison replays each scan at quarter speed. Both readers saw the same full-page grayscale pixels. The film shows the original color crops so you can inspect the pieces. The clocks use recorded scan times and the last frame summarizes all 6,144 primary pages.

### What the screenshot tests measure

A single extra, missing or misidentified piece can change the best move. The primary 0.4 comparison counts a board only if all 64 squares match the rendered image in screen order. An unlocated board counts as a failure. Warnings, unflagged mistakes and orientation are reported separately.

| Check | Question |
| --- | --- |
| 6,144 paired full pages | Can each reader locate and read the same board with the same grayscale pixels? |
| Known bounds on those pages | How much comes from the trained weights alone? How does the full model compare with its primary tile scores? |
| Color input | How does the 0.4 reader behave when it sees the original RGB channels? |
| 1,536 separate-style pages | What happens on styles outside the full-board training pool? |
| 155 regression boards and 25 controls | Does the reader handle earlier fixtures, printed diagrams and images without boards? |
| 156 Chrome captures | Does it transfer to the app's own rendering path, including all four shaded sets? |

The paired times measure warmed Node WebAssembly scans. They exclude file decoding, resizing, model startup, orientation, rendering and Stockfish. The browser worker uses a different decoder and resampler. The [browser check](../../scripts/vision/transfer/) measures the actual worker separately.

### Reproduce the screenshot evaluation

- [Build the training data and retrain on Metal, CUDA or CPU](../../packages/bettertile/training/colab.md)
- [Run a paired comparison, inspect per-square errors or audit the published archive](../../scripts/vision/evaluation/)
- [Render the app in an isolated Chrome profile and check the worker](../../scripts/vision/transfer/)
- [Replay the 6,144 primary files through the app worker](../../scripts/vision/transfer/pages.md)

The [evaluation plan](retraining.md) defines the cohorts and scoring rules. The rendered pages exercise varied piece styles, textures, overlays and crops. Results on other sites and artwork can differ.

## Build the release files

- `npm run build:hub` rebuilds `out/huggingface/` from the package file list and [model card](MODEL_CARD.md). It verifies both model hashes, runs the examples and draws the photo prediction. It works locally without credentials. Publishing is a separate step.
- `npm run build:report` uses Tectonic to compile the [photo report](photo/report.tex). The worked example uses the original 0.5 network. The final section covers 0.5.1.
- `npm run build:previews` uses FFmpeg with libx264 to regenerate the landing page’s screenshot videos and posters. Ordinary builds use the checked-in media.

[Source and artwork notices](NOTICES.md)
