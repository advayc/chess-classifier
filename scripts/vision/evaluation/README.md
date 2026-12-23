# Compare BetterTile readers

The [evaluation plan](../../../docs/vision/retraining.md) fixes the cohorts and the primary score. Both readers see the same decoded luminance array. The baseline detector, sampler, ONNX runtime wrapper and weights are checked against the artifacts in `9378774` before either model runs.

## Reproduce

Run from the repository root with Node 22 or later. The base commit must be present in the local Git history. Choose an empty output directory.

```sh
npm ci
RUN=out/benchmark
mkdir -p "$RUN/baseline"
git archive 93787747445eec7cad204208460a4be42f3c1848 packages/bettertile | tar -x -C "$RUN/baseline"
node packages/bettertile/training/fetch-themes.mjs "$RUN/themes"
git clone --filter=blob:none --no-checkout https://github.com/scoriiu/fenshot.git "$RUN/reference"
git -C "$RUN/reference" sparse-checkout set packages/fenshot/tests/fixtures
git -C "$RUN/reference" checkout c7c2255e26ddeab5dcc785916ebdb27b33ee6aed
node --test scripts/vision/evaluation/compare.test.mjs

# Smoke test with two development images per group
node scripts/vision/compare.mjs --suite dev --count 2 \
  --baseline "$RUN/baseline/packages/bettertile" --themes "$RUN/themes" --out "$RUN/smoke"

# Full frozen comparison
node scripts/vision/compare.mjs --suite all \
  --baseline "$RUN/baseline/packages/bettertile" --themes "$RUN/themes" \
  --fixtures "$RUN/reference/packages/fenshot/tests/fixtures" --out "$RUN/final" \
  --confidences --images-dir "$RUN/final/images"
```

- `--suite dev` is the default. Only this suite accepts `--count`. `site` runs 7,680 rendered test pages, `regression` runs 155 labeled boards and 25 negative controls, and `all` runs both.
- `--model path.onnx` replaces just the candidate weights. The candidate package code always comes from this checkout. Each run records both weight hashes.
- `--rounds N` runs each pair N times and retains the timings and per-image median. The default is one pair per input. `--skip-known-bounds` omits the separate direct classifier pass.
- `--confidences` keeps all 64 confidence values in screen order. `--images-dir` saves source bytes for exact replays, including a raw grayscale fixture. This can require several GB. Local fonts and platform libraries can affect rasterization, so compare the saved hashes before using regenerated images.
- After interruption, repeat the same command with `--resume`. Keep the original checkout, inputs and output paths stable. The runner checks the plan, code, versions, assets and weights, discards any unfinished final row, warms both sessions again and continues in order. Run one process per output directory.

## Interpret the results

To check the published 0.4 archive, use Node 22.12 or newer in a clean checkout of the evaluated reader. The same revision is needed to reproduce the original comparison above.

```sh
git switch --detach ecdd996101e4a5cf2ff2e3966fd47636b4400fa0
node scripts/vision/evaluation/verify.mjs docs/vision/v4
node scripts/vision/evaluation/release.mjs docs/vision/v4
```

The second command checks that the model, coordinate weights and reader code in the checkout match the benchmark. It checks the training manifest digest inside the ONNX model and recomputes both checkpoint choices from the training logs. It also matches the compact report, example image and original 6,144 rows to the complete archive. The [position overlap check](#repeated-chess-positions) uses the labels included in the archive. None of these checks require a separate training download.

`summary.json` contains the settings, environment, hashes and aggregates. `rows.jsonl.gz` contains a JSON object for each pair. Keep both files. The uncompressed `rows.jsonl` and `run.json` are local recovery files. To verify the compressed archive, per-image scores, timings and aggregates without rerunning the models, use `node scripts/vision/evaluation/verify.mjs "$RUN/final"`. Pass `"$RUN/final/images"` as a second argument to compare every saved image to its recorded hash. Resuming with `--images-dir` also checks the completed images before accepting new rows.

| Field | Definition |
| --- | --- |
| `primary` | 4,096 ordinary pages and 2,048 forced busy pages, all using the 70 regular themes. The ordinary generator itself enables busy mode about 30% of the time. |
| `separate` | 1,536 pages with Chessboart, Minimal Warmth or Monarchy. `separateThemes` has the breakdown. |
| `regression` | Native-size images scored with `readBoard`. A plausible placement, the expected orientation and the resulting FEN placement must all match. |
| `negatives` | A rejection means `readBoard` found no plausible position. `regionReturned`, `regionPlausible` and `regionReliable` describe the separate `readRegion` fallback check. Repeated controls are counted and distinct image hashes are reported. |
| `exact` | Site pages require all 64 labels from `readRegion` to match in screen order. An exact flagged placement still counts. Missing reads count as failures and contribute zero correct tiles. |
| `orientedExact` | Both inferred orientation and the oriented placement match, independently of plausibility. The orientation score for positions with both pawn colors is also listed separately. |
| `reliableWrongOriented` | The reader returned a confident placement, but a piece or the inferred viewing direction was wrong. The reliability flag evaluates pieces and plausible counts only. |
| `orientationWarnings`, `wrongWithoutWarning` | Explicit requests to confirm a weak viewing-direction estimate, and incorrect oriented results with neither a piece warning nor this prompt. The 0.3 orientation rule never emits the prompt. |
| `orientationFixed`, `orientationRegressed` | Changes from the pawn-only orientation rule when the reader also receives the screenshot and its own detected bounds. The 0.3 function ignores those arguments. Orientation runs outside the scan timer for both versions. |
| `wrongFlagged`, `wrongReliable` | Returned incorrect reads split by the reader's reliability flag. Misses have their own count. Each version's `uncertainBelow` records its tile review threshold. |
| `paired.errorReductionFactor` | Baseline failures divided by candidate failures on the same inputs. A null value means zero candidate failures, so there is no finite ratio to quote. |
| `paired.medianSpeedup` | Median of per-image baseline time divided by candidate time, including failures. The p50 uses the average of the middle two observations when the count is even. The p95 uses nearest rank. |
| `known` | The 0.3 sampler cuts the ground-truth crop for both classifiers. Each model receives the same 64 grayscale tiles and uses the same argmax decoder. The runner calls `predict(tiles, { board: true })` to select the whole-board output when available. The clock covers that call alone. |
| `known.candidate.independent` | The candidate classifies those tiles again with its primary independent tile scores. `contextVsIndependent` compares them with the full board output, which includes both shared context and the conditional second network in 0.4. A single-output model should return the same placements in both passes. |
| `rgbShadow` | A supplementary pass for models with native color support. It measures the candidate on the original RGB pixels after the paired grayscale runs. |

For color-capable models the runner saves a separate `rgbShadow` read in each row that has color data. Both passes use the same decoded, resized image. The primary pass supplies only luminance to both readers. The extra pass retains the RGB channels for sampling, including for the direct classifier if bounds are available. The raw grayscale fixture has no color data and stays in the grayscale comparison only.

In `summary.json`, `rgbShadow.primary.grayscale` and `rgbShadow.primary.rgb` compare the candidate with and without color on exactly the same subset. `vsGrayscale` counts changes in accuracy. The separate themes, regression cases and negatives follow the same grouping as the paired results. Color and independent-tile measurements always run after their corresponding paired measurements, so they report separate latency percentiles without a paired speedup claim.

Full-scan clocks cover finding, sampling, classification and the reader's fallback logic. They exclude decode, resizing, model startup, orientation, scoring, UI, Stockfish and disk I/O. Both sessions use single-threaded ONNX Runtime Web WASM. Each pair alternates which reader starts, including across repeated rounds. Six development pages warm the sessions for each full run. The development smoke uses one warm-up page.

`expected.bounds` uses source pixels. `corners` uses the decoded network input. Map each axis back using `sourceWidth / width` and `sourceHeight / height` to account for resize rounding. All `errors`, `uncertain` and optional `confidences` arrays use screen order, starting at the top left. For a missing read, `errors` is null. `replayImage(row, themes, fixtures)` in [scenes.mjs](scenes.mjs) regenerates the original encoded image and checks its SHA-256 before returning it.

## Sampling uncertainty

After verifying a full site run with the known-crop pass, use Python with the training requirements installed.

```sh
python scripts/vision/evaluation/intervals.py "$RUN/final"
python scripts/vision/evaluation/intervals.py docs/vision/v4 | diff -u docs/vision/v4/intervals.json -
```

This runs 10,000 paired bootstrap draws with a fixed seed. Each draw samples 4,096 ordinary and 2,048 busy pages with replacement. Both readers and the known-crop pass stay together on each sampled page. The two limits are the 2.5th and 97.5th percentiles of defined ratios. A draw with zero failures for both readers is excluded from that ratio and counted in `undefinedDraws`. If only the candidate is perfect, the ratio stays in the upper tail and counts toward `infiniteDraws`. A null limit means there were no defined draws or the percentile was unbounded. These intervals describe sampling variation for this renderer and machine. They cannot quantify how different a user's screenshots or hardware might be.

## Repeated chess positions

A fresh rendering can still show a common opening. Recompute the published overlap check from a checkout with Node 22.12 or newer. No training or downloads are needed. The file `training-labels.u8.gz` holds one byte per square in manifest order, including validation and excluding the independent sprites.

```sh
node scripts/vision/evaluation/positions.mjs docs/vision/v4 | diff -u docs/vision/v4/positions.json -
```

For a new run, place the [training run’s](../../../packages/bettertile/training/colab.md) `training-tensors.json` alongside the results. Pass the corresponding corpus directory and use `--save-labels` to include the compressed label archive.

```sh
cp out/training/model/training-tensors.json "$RUN/final/"
node scripts/vision/evaluation/positions.mjs "$RUN/final" out/training/data --save-labels > "$RUN/final/positions.json"
```

The script checks the model hash, the training manifest digest stored inside the ONNX file and the individual label hashes. By default it reads the packaged model. If the benchmark used `--model`, pass that file as the third argument to `positions.mjs`. For a new training run, use the complete `train-reader.sh` recipe to record the digest.

This diagnostic removes any primary screenshot with the same 64 labels as a training or validation board, seen from either side. It counts images and distinct placements separately. Single-sprite examples have no board position. The comparison concerns the 0.4 training corpus only.

## Compressed 8-bit development images

This diagnostic deliberately overrepresents tiny, blurred and recompressed pieces. It helped select training variants. It measures known crops in a single pass and stays outside the test counts. Each `errorIndices` entry is the index into the flattened label array. Board number is the integer quotient by 64. The remainder is the square index starting at bottom left.

```sh
node packages/bettertile/training/render-site-corpus.mjs "$RUN/val-bit" "$RUN/themes" 1024 \
  --seed 3278802594 --busy 0.55 --rgb --transcode --focus 1 --focus-themes 8_bit
node scripts/vision/evaluation/compressed.mjs "$RUN/baseline/packages/bettertile" "$RUN/val-bit" > "$RUN/compressed.json"
```

## Replay the earlier renderer

The release that reported 397 of 400 ordinary pages used an earlier renderer. Run two checks with that renderer and the current Node and Sharp installation. The first uses its default seed 913 for 400 ordinary pages. The second uses 200 pages apiece from 4242 and 777, the seeds listed in the 0.3 README. Their original split and the encoded image hashes are unknown. The script verifies the archived renderer source and records the new image hashes, labels and two grayscale reads. These pages are separate from the primary benchmark. The archived renderer needs to be below the repository root to resolve npm dependencies.

```sh
mkdir -p "$RUN/earlier"
git archive 5946763b5cbcc9b6da83c57895cbfc081e3cb6ec packages/bettertile public/themes | tar -x -C "$RUN/earlier"
node scripts/vision/evaluation/earlier.mjs "$RUN/earlier" "$RUN/baseline/packages/bettertile" "$RUN/themes" > "$RUN/earlier.json"
```

## Rebuild the archived 0.4 report

The [PDF generator](report.py) runs the archive verifier before drawing and checks the training manifest, placement audit, interval and example-image hashes. Its font comes from the project’s npm dependencies. The reference build used ReportLab 4.4.9, fontTools 4.69.1, Brotli 1.2.1 and Pillow 13.0.0. Install the PDF dependencies in the training environment.

```sh
python -m pip install reportlab==4.4.9 fonttools==4.69.1 brotli==1.2.1
python -m unittest discover -s scripts/vision/evaluation
python scripts/vision/evaluation/intervals.py "$RUN/final" > "$RUN/final/intervals.json"
```

Select a corrected primary page with an actual baseline placement. Give `report.py` the results directory, `--case` with its row ID, `--image` with the original encoded file, and `--output` with the PDF path. Optionally set `--index` to a specific corrected square, counting from zero at top left. The [model card](../../../docs/vision/v4/) records the exact command for the published example. Development archives require `--draft` and receive a visible sample label.
