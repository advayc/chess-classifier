# BetterTile 0.4

BetterTile reads the pieces on a chessboard screenshot. On **6,144 paired full pages**, 0.4 read all 64 squares correctly on **6,136**. The [previous reader](https://github.com/advayc/chess-classifier/tree/93787747445eec7cad204208460a4be42f3c1848/packages/bettertile) got 4,705 right. These are synthetic pages with new rendering seeds and familiar artwork.

[Use the reader](../../../packages/bettertile/) · [Retrain](../../../packages/bettertile/training/colab.md) · [Technical report (PDF)](report.pdf) · [Measurements](measurements.json) · [Evaluation plan](../retraining.md)

## Whole-board placement

Both readers saw the same grayscale pixels. The primary score uses screen order. A missing board, an extra piece or a single incorrect square costs the entire placement. Correct reads count even when the app asks for review. Orientation is scored separately.

<picture>
  <source media="(max-width: 699px)" srcset="../films/results-mobile.svg">
  <img src="../films/results.svg" alt="Errors fell on ordinary, busy and separate-style boards. The median warm scan took 9.82 ms, down from 766.34 ms.">
</picture>

| Grayscale pages | Pages | 0.3 failures | 0.4 failures | Reduction factor |
| --- | ---: | ---: | ---: | ---: |
| Ordinary, including occasional clutter | 4,096 | 791 | 5 | 158.2× |
| Forced busy | 2,048 | 648 | 3 | 216.0× |
| **Primary** | **6,144** | **1,439** | **8** | **179.9×** |

The new reader fixed 1,431 previous failures and introduced none on these pages. Across 10,000 paired bootstrap samples, the 95% interval for error reduction was 104.4× to 480.7×. With eight errors, a few different outcomes can move this ratio substantially. The interval describes variation within this renderer and mix of styles.

**What comes from the trained model?** Given identical grayscale tiles from the true board bounds, the old classifier failed on 1,633 boards and the new model on 8. This 204.1× reduction excludes grid finding and shifted retries. The new primary network’s independent tile predictions failed on 287 boards. The full model adds board context and a conditional second network.

**Do familiar openings explain the result?** We removed 662 pages whose complete placement occurred on any training or validation board, viewed from either side. On the remaining 5,482 pages with 5,478 distinct placements, failures fell from 1,308 to 7.

## A corrected read

<img src="example.jpg" width="640" alt="A white bishop on c3 crossed by a move arrow in a game screenshot">

On page `busy-89`, an arrow crosses the white bishop on c3. Version 0.3 read a black bishop and flagged that square. It made the same mistake with known corners. Version 0.4 read the entire position correctly without a warning in both grayscale and color. The [measurements](measurements.json) include the original image digest and both predictions.

## What still needs review

Seven incorrect placements were returned and flagged. One board was missed. The reader also asked for piece review on 83 correct boards. The tile review threshold rose from 0.70 to 0.98. Scores guide review and do not estimate the probability that the entire board is correct.

Requiring the correct viewing direction as well as all 64 pieces reduced failures from **1,588 to 59**. Fifty-one correct placements were oriented incorrectly. The new reader requested orientation checks on 210 pages. Of the returned boards, 296 triggered at least one of the two warnings. No incorrect result cleared both checks in this sample.

The separate color pass produced 9 placement failures and 60 failures including orientation. Again no incorrect result cleared both checks. Keep the whole grid visible. Check the viewing side, turn, castling rights, en passant target and move counters before analysis.

## Styles outside full-board training

These 1,536 pages use three additional piece sets. Both versions saw Monarchy and Minimal Warmth as individual sprites in training. Neither saw Chessboart as sprites or boards. The pages still use the same rendering software.

| Pieces | Pages | 0.3 exact | 0.4 exact |
| --- | ---: | ---: | ---: |
| Chessboart | 516 | 405 | 515 |
| Minimal Warmth | 497 | 433 | 497 |
| Monarchy | 523 | 452 | 523 |
| **Total** | **1,536** | **1,290** | **1,535** |

The one failure, `separate-1162`, had two wrong squares and prompted review. The 0.4 reader also flagged 36 correct placements. Including the viewing side, correct reads rose from 1,251 to 1,530. A separate 0.4 color pass missed the same placement. All six incorrect oriented results in each 0.4 pass triggered at least one warning.

## Regression checks

The 155 historical boards require a plausible read, all pieces in their correct squares and the right orientation. Version 0.3 passed 110. Version 0.4 passed all 155, including the 48 style regressions where 0.3 passed four. These cases appeared in earlier development work. We keep them separate from new test images.

On 25 board-free controls (19 distinct images), both versions rejected all 25 with `readBoard`. With the more permissive `readRegion` fallback, 0.3 returned 25 results and marked none reliable. Version 0.4 returned no positions in grayscale or color.

We also [replayed 800 pages](earlier.json) from the [earlier renderer](https://github.com/advayc/chess-classifier/tree/5946763b5cbcc9b6da83c57895cbfc081e3cb6ec). On 400 ordinary pages from its default seed 913, the grayscale readers got 365 and 400 placements right. On another 400 drawn equally from seeds 4242 and 777, they got 360 and 400 right. We could not reproduce the earlier 0.3 figure of 397/400. The original image hashes and split between seeds were unavailable. These checks use familiar seed streams and contribute no pages to the primary comparison.

## Speed on an Apple M3

| Warm measurement | 0.3 median | 0.4 median | Median paired speedup |
| --- | ---: | ---: | ---: |
| Full grayscale scan | 766.34 ms | 9.82 ms | 70.67× |
| Classifier with known corners | 14.76 ms | 7.99 ms | 1.88× |

The finder checks the seven interior lines on each axis before falling back to a wider search. The full scan includes detection, sampling, classification and retries. Both versions use one WebAssembly thread. The timer excludes decoding, resizing, session startup, orientation, rendering and Stockfish.

The reported speedup is the median of the 6,144 individual time ratios. It was 70.24× when 0.3 went first and 71.02× when 0.4 went first. The 95% bootstrap interval was 70.06× to 71.19×. Other work ran on the Mac during parts of the measurement. Hardware and browser workloads can change these times.

At the 95th percentile the full grayscale scan took 2,155.25 ms with 0.3 and 33.92 ms with 0.4. Most of the speed gain comes from finding the grid. The classifier alone runs 1.88× faster when given the board bounds.

## In the browser

The [0.4 app worker](app/summary.json) read **6,134 of the same 6,144 files** exactly after Chrome decoded and resized them. It flagged all nine incorrect placements it returned and missed one board. Including orientation, 6,083 reads were correct. It requested at least one check on 262 returned boards. This replay measures accuracy only.

For a separate [head-to-head comparison](browser/worker-paired.json), Chrome rendered 156 positions across all 39 of the app’s piece sets. The boards use the app’s own components. Clocks, review controls and surrounding panels are simulated. The two workers received identical files, alternating which went first.

| Original Chrome captures | 0.3 | 0.4 |
| --- | ---: | ---: |
| All squares correct | 129 / 156 | 152 / 156 |
| All squares and viewing side correct | 117 / 156 | 148 / 156 |
| Incorrect results without a warning | 14 | 0 |
| Median worker time | 833.89 ms | 29.86 ms |
| 95th percentile | 1,627.84 ms | 98.52 ms |

The 0.4 worker was faster on 154 of 156 files. The median paired speedup was **25.63×**. Timing starts when the app sends the file and ends when the worker replies. It includes decode, resizing, inference, orientation and messaging. Both workers were warm. Initial loading, UI painting and Stockfish are excluded.

### Why four positions failed

All four placement errors used the shaded ChessKid set. Tall pieces could extend into the next square or disappear behind the board edge. We changed the board CSS to fit each image within its own square while keeping its proportions, then [replayed the same positions](browser/layout.json) with the same weights. Only the 16 shaded captures changed. All 140 flat-art files and their readings stayed identical.

| 0.4 replay | Placement before | Placement after | Including orientation before | Including orientation after |
| --- | ---: | ---: | ---: | ---: |
| Original size | 152 / 156 | 156 / 156 | 148 / 156 | 151 / 156 |
| [Smaller JPEG](browser/worker-compressed.json) | 151 / 156 | 156 / 156 | 141 / 156 | 145 / 156 |

The JPEGs retain the surrounding page and cap the board at 192 pixels per side at quality 62. Every remaining wrong orientation prompted confirmation. This follow-up measures a display fix on known cases. The original captures and paired timing above remain unchanged.

## Training

Both networks trained on an Apple M3 with PyTorch’s Metal backend. The [0.3 recipe](https://github.com/advayc/chess-classifier/blob/93787747445eec7cad204208460a4be42f3c1848/packages/bettertile/README.md) used 23,000 rendered boards and 262,144 individual tiles. Each 0.4 network saw the **same** 90,112 rendered boards and 589,824 individual squares, giving 6,356,992 labeled tiles. The [primary](primary.json) and [auxiliary](auxiliary.json) runs each lasted 26 epochs. Grayscale validation on 2,048 boards selected epochs 25 and 23. A separate network learned to read coordinate marks from 359,131 patches.

The first network compares each square with other pieces on its board. A second network with local color contrast runs if the first gives any square a winning probability below 0.985. The model weights their logits 60/40 before softmax. Close calls get four shifted views, with twice the weight on the center view.

The [compressed 8-bit development diagnostic](compressed.json) concentrates on tiny, low-contrast pieces. With known corners, 0.3 failed on 462 of 1,024 boards. Version 0.4 failed on 76 in grayscale and 47 in color. This set helped select training variants and contributes no pages to the primary result. Camera photos, perspective boards and unfamiliar artwork are outside the validated use.

[Run settings](training.json) and [input hashes](training-tensors.json) identify the training inputs and [exported ONNX file](../../../packages/bettertile/model/chess-tile-cnn-v4.onnx). Follow the [paired test instructions](../../../scripts/vision/evaluation/) to regenerate the measurements. The primary digest in `measurements.json` covers the first 6,144 uncompressed JSON lines including the trailing newline.

## Verify the release

The [summary](summary.json) and [compressed predictions](rows.jsonl.gz) cover all 7,860 pairs. The [placement audit](positions.json) uses the saved training labels. The [confidence intervals](intervals.json) use paired resampling. The [app replay](../../../scripts/vision/transfer/pages.md) and [browser checks](../../../scripts/vision/transfer/) have separate archives.

Use the [0.4 source revision](https://github.com/advayc/chess-classifier/tree/ecdd996101e4a5cf2ff2e3966fd47636b4400fa0) in a clean checkout. The release check compares the package version and source hashes with the archive. The final command requires the [report dependencies](../../../scripts/vision/evaluation/#rebuild-the-archived-04-report).

```sh
git switch --detach ecdd996101e4a5cf2ff2e3966fd47636b4400fa0
npm ci
D=docs/vision/v4
node scripts/vision/evaluation/verify.mjs "$D"
node scripts/vision/evaluation/release.mjs "$D"
node scripts/vision/evaluation/positions.mjs "$D" | diff -u "$D/positions.json" -
python scripts/vision/evaluation/intervals.py "$D" | diff -u "$D/intervals.json" -
node scripts/vision/transfer/verify.mjs "$D/browser"
node scripts/vision/transfer/pages.mjs --candidate-only --verify --input "$D" --out "$D/app"
node scripts/vision/transfer/layout.mjs --verify --input "$D/browser" --out "$D/browser"
python scripts/vision/evaluation/report.py "$D" --image "$D/example.jpg" \
  --case busy-89 --index 42 --revision 2f7b64140bb36f2892085c986d8fb4639d76992c \
  --output docs/vision/v4/report.pdf
```
