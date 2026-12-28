# Replay the primary pages in Chrome

This supplemental check uses the same 6,144 synthetic files as the [grayscale comparison](../evaluation/README.md). It runs after model selection and adds no independent test images. The [156 app-rendered captures](README.md) provide the separate paired browser timing.

## Replay the 0.4 worker

For a fresh replay, run `npm ci` with Node 22.12 or newer at [6188da48](https://github.com/advayc/chess-classifier/tree/6188da48f28172e0266df084f00432423b785c3f) and set `CHROME_BIN` to the Chrome executable. This revision builds the archived 0.4 worker. Supply the frozen `--suite all` run separately in `$RUN/final`, including its original screenshots. The [published summary and rows](../../../docs/vision/v4/) were added later and do not include the screenshots. Choose an empty output directory.

```sh
RUN=out/benchmark
npm run prepare-assets
node scripts/vision/transfer/pages.mjs --candidate-only --input "$RUN/final" --out "$RUN/app"
```

The command can start once the first 6,144 primary rows are complete. It reads the live `run.json` and `rows.jsonl`, or the final `summary.json` and `rows.jsonl.gz`. It checks the SHA-256 of the first 6,144 uncompressed lines, including their newlines, against [measurements.json](../../../docs/vision/v4/measurements.json). It validates seed order, labels, the 0.4 model, reader source and prepared worker assets.

The runner checks each original PNG or JPEG under `$RUN/final/images` or a separate `--images-dir` for the recorded file hash, format and full resolution. Only the file reaches the worker. Each of 32 isolated Chrome sessions scans 192 files in archive order, once each. This mode records accuracy only. There are no warm-ups or latency estimates.

After interruption, repeat the command with `--resume`. Keep the same browser, computer, code, assets and inputs. Completed batches are saved atomically. An unfinished batch restarts from its first file. Use one process per output directory.

## Verify the published results

With dependencies installed, the current checkout can verify the archive offline without Chrome, inference or screenshot files.

```sh
node scripts/vision/transfer/pages.mjs --candidate-only --verify --input docs/vision/v4 --out docs/vision/v4/app
```

For a local check use `--input "$RUN/final" --out "$RUN/app"`. Publish only `summary.json` and `rows.jsonl.gz` from the app directory. The verifier checks the primary rows, reader identity, batch hashes, source metadata and scores before recomputing the totals in `summary.candidate`.

`rawExact` requires all 64 squares in screen order. `orientedExact` also requires the correct viewing direction and placement from White’s perspective. Misses count as failures with zero correct tiles. Piece review and orientation warnings are separate. `wrongWithoutWarning` counts incorrect oriented results returned without either warning.

## Optional paired replay

To compare both workers on these same files, wait for the entire 7,860-row archive. Keep the original 0.3 package and Git revision available. Use a separate output directory.

```sh
node scripts/vision/transfer/pages.mjs --input "$RUN/final" \
  --baseline "$RUN/baseline/packages/bettertile" --out "$RUN/app-paired"
node scripts/vision/transfer/pages.mjs --verify --input "$RUN/final" --out "$RUN/app-paired"
```

In this mode each session warms both workers on its first four files, then measures all 192 pairs with fresh source IDs and alternating order. The 0.3 worker uses grayscale and 0.4 accepts color. Timing covers the scan message through the final reply, including decode, canvas resizing, search, inference, orientation and messaging. It excludes file preparation, startup, UI and Stockfish. Speedup is the median of per-page time ratios, including misses. Each error ratio divides 0.3 failures by 0.4 failures and is null if 0.4 made none.
