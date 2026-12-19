# BetterTile 0.4

BetterTile reads the pieces on a chessboard screenshot. On **6,144 paired full pages**, 0.4 read all 64 squares correctly on **6,136**. The [previous reader](https://github.com/advayc/chess-classifier/tree/93787747445eec7cad204208460a4be42f3c1848/packages/bettertile) got 4,705 right. These are synthetic pages with new rendering seeds and familiar artwork.

[Use the reader](../../../packages/bettertile/) · [Retrain](../../../packages/bettertile/training/colab.md) · [Measurements](measurements.json) · [Evaluation plan](../retraining.md)

## Whole-board placement

Both readers saw the same grayscale pixels. The primary score uses screen order. A missing board, an extra piece or a single incorrect square costs the entire placement. Correct reads count even when the app asks for review. Orientation is scored separately.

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

## Speed on an Apple M3

| Warm measurement | 0.3 median | 0.4 median | Median paired speedup |
| --- | ---: | ---: | ---: |
| Full grayscale scan | 766.34 ms | 9.82 ms | 70.67× |
| Classifier with known corners | 14.76 ms | 7.99 ms | 1.88× |

The finder checks the seven interior lines on each axis before falling back to a wider search. The full scan includes detection, sampling, classification and retries. Both versions use one WebAssembly thread. The timer excludes decoding, resizing, session startup, orientation, rendering and Stockfish.

The reported speedup is the median of the 6,144 individual time ratios. It was 70.24× when 0.3 went first and 71.02× when 0.4 went first. The 95% bootstrap interval was 70.06× to 71.19×. Other work ran on the Mac during parts of the measurement. Hardware and browser workloads can change these times.

## Training

Both networks trained on an Apple M3 with PyTorch’s Metal backend. Each saw the **same** 90,112 rendered boards and 589,824 individual squares, giving 6,356,992 labeled tiles. The [primary](primary.json) and [auxiliary](auxiliary.json) runs each lasted 26 epochs. Grayscale validation on 2,048 boards selected epochs 25 and 23. A separate network learned to read coordinate marks from 359,131 patches.

The first network compares each square with other pieces on its board. A second network with local color contrast runs if the first gives any square a winning probability below 0.985. The model weights their logits 60/40 before softmax. Close calls get four shifted views, with twice the weight on the center view.

The [compressed 8-bit development diagnostic](compressed.json) concentrates on tiny, low-contrast pieces. With known corners, 0.3 failed on 462 of 1,024 boards. Version 0.4 failed on 76 in grayscale and 47 in color. This set helped select training variants and contributes no pages to the primary result. Camera photos, perspective boards and unfamiliar artwork are outside the validated use.

[Run settings](training.json) and [input hashes](training-tensors.json) identify the training inputs and [exported ONNX file](../../../packages/bettertile/model/chess-tile-cnn-v4.onnx). Follow the [paired test instructions](../../../scripts/vision/evaluation/) to regenerate the measurements. The primary digest in `measurements.json` covers the first 6,144 uncompressed JSON lines including the trailing newline.
