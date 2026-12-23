# BetterTile board recognition

BetterTile reads the piece-placement field of a FEN from an overhead photo or a screenshot. Both readers run on the device. The [LaTeX report](photo/report.tex) follows one photo from pixels to placement. Rebuild the PDF with `npm run build:report` after `npm ci`, with Tectonic on your path.

[0.5 photo results](photo/) · [0.4 screenshot results](v4/) · [Technical report (PDF)](../../public/docs/bettertile-report.pdf) · [Package API](../../packages/bettertile/) · [Evaluation plan](retraining.md)

[![Three timed reads of the same board images with BetterTile 0.3 and 0.4](films/comparison.webp)](films/comparison.mp4)

[Watch the comparison](films/comparison.mp4) · [Watch a screenshot become a position](films/scan.mp4) · [See the shot list and timing method](../../scripts/vision/films/)

The comparison replays each scan at quarter speed. Both readers saw the same full-page grayscale pixels. The film shows the original color crops so you can inspect the pieces. The clocks use recorded scan times and the last frame summarizes all 6,144 primary pages.

## What to measure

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

## Reproduce

- [Build the training data and retrain on Metal, CUDA or CPU](../../packages/bettertile/training/colab.md)
- [Run a paired comparison, inspect per-square errors or audit the published archive](../../scripts/vision/evaluation/)
- [Render the app in an isolated Chrome profile and check the worker](../../scripts/vision/transfer/)
- [Replay the 6,144 primary files through the app worker](../../scripts/vision/transfer/pages.md)

The test pages are synthetic. They exercise varied piece styles, textures, overlays and crops, and cannot predict the accuracy of arbitrary screenshots or camera photos. Confirm the orientation, side to move, castling rights and en passant target before analysis.

## Historical measurements

The 0.3 release reported 397 exact placements on 400 pages generated before cursors, review badges and other clutter were added. For the 0.4 comparison the previous reader runs again on the same new images. The earlier [0.2 comparison with Fenshot](v2.md) used a different board finder, scoring rule and fixture mix.

[Source and artwork notices](NOTICES.md)
