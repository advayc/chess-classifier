# Browser transfer check

This optional check measures how the screenshot reader handles a different rendering path. Chrome lays out the app’s React chessboard, styles, font, WebP textures and piece images. Surrounding clocks, evaluation values and review controls are simulated. Chrome encodes PNG or JPEG directly. The standard comparison uses Sharp to decode the captures at their original dimensions.

## Run

For fresh 0.4 captures and browser timing, use Node 22.12 or newer and run `npm ci` in a clean checkout of [6188da48](https://github.com/advayc/chess-classifier/tree/6188da48f28172e0266df084f00432423b785c3f). Its build and replay checks use the same unminified worker as the published run. Start in the repository root with local Chrome or Chromium and commit `9378774` available. The [standard evaluation](../evaluation/README.md) uses the same verified 0.3.0 baseline. No additional themes, game archives or fixture downloads are needed.

```sh
mkdir -p out/base
git archive 93787747445eec7cad204208460a4be42f3c1848 packages/bettertile | tar -x -C out/base
export CHROME_BIN=google-chrome
node --test scripts/vision/transfer/transfer.test.mjs
node scripts/vision/transfer/run.mjs --baseline out/base/packages/bettertile --out out/browser-dev
```

Set `CHROME_BIN` to the browser executable if it is not named `google-chrome` on your PATH. The runner uses an isolated profile, an offline page and a private pipe. The browser test runs when `CHROME_BIN` is set. On the reference build (Chrome 159.0.8154.110 on macOS arm64), it checks the eight encoded images against their original digest. On other builds it checks the DOM, reports the image digest and verifies the saved files. Browser and font rasterization differences can change the pixels.

By default the command runs eight development cases using the checkout’s packaged candidate and current board layout. Use `--model path/to/model.onnx` to replace its weights. Use a fresh output directory for each comparison.

The published comparison was captured before the fix for tall pieces. To reproduce its input pixels, use `--original-layout` as shown below. This loads the original board stylesheet from the baseline commit and checks its digest. Omit this option for new captures with the current layout. The Chrome test checks both sets of development images. On the current layout it also verifies that every image box fits its square.

```sh
node scripts/vision/transfer/run.mjs --baseline out/base/packages/bettertile --out out/browser-full --cohort --original-layout
```

## Replay through the app worker

Use a completed transfer run made with the packaged candidate. Keep `CHROME_BIN` set. Run the development check on the eight saved images, or use the last command for all 156 after model selection.

```sh
npm run prepare-assets
node scripts/vision/transfer/worker.mjs --input out/browser-dev
node scripts/vision/transfer/worker.mjs --input out/browser-full --cohort
```

The check verifies the plan, screenshot hashes, model, bundled worker and WASM assets. Isolated headless Chrome loads only those files over loopback. The worker receives uncropped files and uses its own `createImageBitmap`, 1,600-pixel canvas limit and native color path when available. The separate `worker.json` records per-image reads, missed boards, square errors and reliable mistakes before and after orientation. A missing board counts as a failure. A broken runtime aborts the check. This measures browser accuracy only. Keep it separate from Node scan timings and the original-size Sharp comparison below.

### Paired browser timing

After preparing assets, use the original transfer captures and the same baseline directory. Keep commit `9378774` available locally. The runner builds its original browser worker against the verified 0.3 package and checks the current worker against the packaged candidate. Only the explicit `--cohort` command runs all 156 pairs and requires version 0.4.

```sh
node scripts/vision/transfer/pair-worker.mjs --baseline out/base/packages/bettertile --input out/browser-dev
node scripts/vision/transfer/pair-worker.mjs --baseline out/base/packages/bettertile --input out/browser-full --cohort
```

One Chrome session warms both workers with the first four images, then scans every file again with fresh image IDs. Both workers receive the same uncropped file, one at a time, alternating who goes first. Timing runs from posting the scan through its final reply, including decoding, resizing, inference, orientation and messaging. It excludes file preparation, worker and model startup, UI and Stockfish.

`worker-paired.json` keeps misses in both accuracy and latency. It includes per-image results, p50 and p95 times and the median of the per-image 0.3-to-candidate time ratios. This browser measurement is separate from the paired grayscale Node benchmark and the smaller JPEG check.

### Smaller JPEGs

Use `--compressed` for a supplemental accuracy check on the current app worker. It reuses the same verified captures, with no timing or comparison against an older reader.

```sh
node scripts/vision/transfer/worker.mjs --input out/browser-dev --compressed
node scripts/vision/transfer/worker.mjs --input out/browser-full --cohort --compressed
```

Sharp scales the entire screenshot by `min(1, 192 / (geometry.side * dpr))`, rounding width and height independently to the nearest pixel. This targets a board side of at most 192 physical pixels while retaining the surrounding page. Sharp uses Lanczos3 and encodes every image as JPEG at quality 62 with 4:2:0 chroma subsampling. The worker receives only the resulting JPEG, with no board location.

`worker-compressed.json` records the encoder versions and settings. Each row identifies the in-memory JPEG by filename, SHA-256 and dimensions and links it to the original capture under `source`. Both the source files and `worker.json` remain unchanged.

## Verify saved reports

Run `node scripts/vision/transfer/verify.mjs out/browser-full` with the directory containing `plan.json`, `summary.json` and all three worker reports. This checks the frozen plan, linked hashes, placements, warnings, paired order and timings, and recomputes the group and overall scores without Chrome or image files. It also prints the mean time per worker and the median paired speedup. To check the actual image bytes too, append `out/browser-full/images` as a second argument. This also regenerates the smaller JPEGs and checks their hashes, which requires matching encoder versions.

## Reproduce the tall-piece layout fix

The original stylesheet let tall piece images extend beyond their squares. This follow-up renders the [same 156 positions](../../../docs/vision/v4/browser/plan.json) with the corrected CSS and checks that each piece fits its square. The 0.4 worker, model and WASM files stay fixed. The [original full-size](../../../docs/vision/v4/browser/worker.json) and [compressed](../../../docs/vision/v4/browser/worker-compressed.json) reports remain the benchmark. The [layout recheck](../../../docs/vision/v4/browser/layout.json) measures accuracy only.

With dependencies installed, the current checkout can verify the published scores and changes without Chrome or screenshot files.

```sh
node scripts/vision/transfer/layout.mjs --verify --input docs/vision/v4/browser --out docs/vision/v4/browser
```

To recreate both layouts locally, use the 0.4 checkout from [Run](#run) and the same Chrome executable for every step. Set `CHROME_BIN` to its path if needed. Keep commit `9378774` available and choose fresh output directories. The `--original-layout` flag applies only to the reference captures. `layout.mjs` always renders the current stylesheet.

```sh
npm run prepare-assets
mkdir -p out/base
git archive 93787747445eec7cad204208460a4be42f3c1848 packages/bettertile | tar -x -C out/base
node scripts/vision/transfer/run.mjs --baseline out/base/packages/bettertile --out out/browser-full --cohort --original-layout
node scripts/vision/transfer/worker.mjs --input out/browser-full --cohort
node scripts/vision/transfer/worker.mjs --input out/browser-full --cohort --compressed
node scripts/vision/transfer/layout.mjs --input out/browser-full --out out/browser-layout
node scripts/vision/transfer/layout.mjs --verify --input out/browser-full --out out/browser-layout
```

If you already produced both original worker reports above, run only the last two commands. The script requires all 140 flat-art captures and their readings to match in both passes. In the published run, only the 16 shaded-art captures changed. Exact piece placements rose from 152 to 156 at full size and from 151 to 156 on smaller JPEGs. Including orientation, the totals rose from 148 to 151 and from 141 to 145 respectively. Every remaining orientation error triggered a warning.

## Protocol

Both manifests are regenerated from deterministic chess.js playouts and checked against frozen SHA-256 digests. Development and cohort placements are disjoint. Each of the app’s 39 piece sets gets all four combinations of viewpoint and ordinary or annotated play, one example per layout, game phase and device scale (1, 1.25, 1.5 and 2). The 33 board textures appear four or five times each. The cohort includes 16 positions using 3D-style art. Annotations use the app’s own arrows, move badges, selection and legal targets.

The reader gets the whole image without a crop hint. Each pair sees identical grayscale pixels, alternating which reader runs first. A color-capable candidate also runs on the original color channels for every board, reported separately as `rgb`. Inference runs serially with one WASM thread. A separate known-bounds diagnostic uses the baseline bilinear sampler for both grayscale inputs and the corresponding color sampler for RGB.

The output contains `plan.json` with game histories and labels, `images/` with the actual screenshots and `summary.json` with model and image hashes, per-board predictions, aggregates and paired changes. Raw exact requires all 64 labels in screen order. Oriented exact also requires the correct side and canonical placement. Misses count as failures and receive zero correct tiles. Reliability comes from each reader. Inspect both `reliableWrongRaw` and `reliableWrongOriented`, since a correct grid can still be rotated incorrectly. Use this small synthetic cohort as evidence of transfer across rendering paths. It does not establish accuracy on arbitrary websites or unseen artwork.
