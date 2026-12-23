# BetterTile 0.5.1 photo benchmark

[Summary](summary.json) · [0.5 per-image results](baseline.json.gz) · [0.5.1 per-image results](results.json.gz) · [Screenshot regression](screenshots.json)

| Input | 0.5 exact | 0.5.1 exact | 0.5.1 missed | 0.5.1 visible squares correct |
| --- | ---: | ---: | ---: | ---: |
| Original | 66/88 | 73/88 | 0 | 5603/5632 (99.49%) |
| Light compression | 61/88 | 71/88 | 0 | 5587/5632 (99.20%) |
| Moderate degradation | 41/88 | 63/88 | 0 | 5559/5632 (98.70%) |
| Severe degradation | 0/88 | 18/88 | 0 | 5436/5632 (96.52%) |
| Rotated | 34/88 | 72/88 | 0 | 5586/5632 (99.18%) |
| Rotated and degraded | 0/88 | 50/88 | 0 | 5449/5632 (96.75%) |
| Simulated tilt | 7/88 | 64/88 | 0 | 5499/5632 (97.64%) |
| Simulated tilt, aligned | — | 67/88 | 0 | 5588/5632 (99.22%) |
| Cropped (visible only) | 0/88 | 38/88 | 44 | 2453/4576 (53.61%) |
| Cropped, aligned (visible only) | — | 77/88 | 0 | 4556/4576 (99.56%) |
| Composed | 35/88 | 75/88 | 0 | 5569/5632 (98.88%) |
| Composed, aligned | — | 76/88 | 0 | 5610/5632 (99.61%) |

Automatic alignment returned 44 partial boards and marked 352 of 1,056 hidden squares unknown across all 88 images. With the true corners supplied, it marked 1,056 of 1,056 unknown. No partial board counts as a fully recovered position.

## How to read the scores

The browser received image bytes with numeric filenames. Exact requires the right piece or empty label on all 64 squares in the right orientation. A missed grid earns zero correct squares. The cropped test scores visible squares only. “Aligned” uses known corners from the transformation, including the location of a8. That measures the best case for manual alignment. Actual hand placement can be less precise.

Two GitHub-hosted training runs kept the [original split](../) of 372 training, 40 validation and 88 test photos. Each selected the highest validation score over 48 epochs, with the clean square count weighted three times as much as either degraded count.

- [Compressed model](https://github.com/advayc/chess-classifier/actions/runs/51431501575), [epoch 43](training.json). Each tile came from a clean board (60%) or a board compressed at 192 px (20%) or 136 px (20%).
- [Optical blur model](https://github.com/advayc/chess-classifier/actions/runs/51434202940), [epoch 41](optical.json). Tiles came from clear (40%), mildly blurred (20%) and more heavily degraded images (40%). The latter varied image width from 124 to 204 pixels, blur before compression, JPEG quality and block alignment.

The packaged ONNX graph averages the probabilities from both networks and 0.5. If either projected step from the grid center is shorter than 24 pixels, the reader uses the optical blur output alone. We compared these choices on development images before the full replay. The app shows a second choice when the top score is below 90% and the runner-up reaches 8%. Scores are model outputs, not calibrated probabilities of correctness. Second choices never earn credit.

The manual [photo workflow](../../../../.github/workflows/photo.yml) trains both variants on GitHub, then [combines them](../../../../scripts/vision/pack-photo.mjs) with the frozen 0.5 network in a single ONNX file. The published weights used the outputs of [the optical run](https://github.com/advayc/chess-classifier/tree/0ed0b064bd16caffeca152e8ac6446812dbf2e9d) and [the compression run](https://github.com/advayc/chess-classifier/tree/91c79834f556d12eda31a77801bdb832e2dde189). Fresh runs can produce different weights.

The 88 photos represent 80 positions on familiar equipment. We used these cases to develop the scanner. Replays measure changes on this collection, and do not estimate accuracy on an unfamiliar set. Original labels remain intact, including an apparent a1/d1 rook discrepancy in photo 44 (zero-based source 43). Before deriving examples from the prepared crops, we rotated one misaligned crop clockwise for both versions. The [original predictions](../results.json) are unchanged.

- Light, moderate and severe set width to 800, 600 and 320 pixels, blur sigma to 0, 0.6 and 1, and JPEG quality to 75, 60 and 25.
- Rotation cycles through 15°, −30°, 45°, −60°, 75°, −90°, 135° and 180°. Combined adds a 600 px resize, blur, reduced contrast and JPEG quality 45.
- Simulated perspective projects the flat crop at 24°, 36°, 48° or 56° with varying roll. This cannot reproduce pieces blocking each other at real camera angles.
- Cropping removes one or two ranks or files. Composed positions shuffle tiles within each square color and remove the black king. They test recognition independently of legal play.

## Replay in Chrome

Extract the [workflow](../../../../.github/workflows/photo.yml) evaluation artifact under `out/camera/evaluation` so it contains `photos/` and `crops/`. Rerun the workflow on GitHub if the artifact has expired. Set `CHROME_BIN` to Chrome. The runner compares image hashes, labels, hidden squares, Chrome and Sharp versions against the archived baseline.

```sh
npm ci
npm run prepare-assets
gzip -dc docs/vision/photo/v51/baseline.json.gz > out/baseline.json
node scripts/vision/photo-stress.mjs --compare out/baseline.json --assisted --output out/replay.json
```

For a different browser version, regenerate the baseline. Run `npm ci` and `npm run prepare-assets` in a separate copy of [0.5](https://github.com/advayc/chess-classifier/tree/8a313bad0071d429bd5e7ed8f0d3932045be63e9), then run the current script with `--baseline --runtime /path/to/old/public/runtime --output out/baseline.json`. The baseline must reproduce all 88 archived original predictions.
