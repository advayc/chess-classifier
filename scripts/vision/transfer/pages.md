# Replay the primary pages in Chrome

This supplemental check uses the same 6,144 synthetic pages as the [grayscale comparison](../evaluation/README.md). It runs after model selection. It adds no independent test images. The 156 app-rendered captures have [their own protocol](README.md).

## Run

Use Node 22.12 or newer with the project dependencies installed. Complete the frozen `--suite all` comparison with `--images-dir` first. Keep the original 0.3 package and Git revision available. From the repository root, set `CHROME_BIN` to the Chrome executable and use an empty output directory.

```sh
RUN=out/benchmark
npm run prepare-assets
node scripts/vision/transfer/pages.mjs --input "$RUN/final" \
  --baseline "$RUN/baseline/packages/bettertile" --out "$RUN/app"
```

The command verifies the complete archive and checks the packaged readers and worker assets. It reads the original PNG and JPEG files from `$RUN/final/images` or a separate `--images-dir`, checking each hash, format and full resolution. Only the file reaches the worker. The original placement and viewing direction remain in the primary archive for scoring.

After an interruption, repeat the command with `--resume`. Keep the same browser, computer, code, assets and inputs. Each completed batch is saved atomically. An unfinished batch restarts from its first warm-up. Run one process per output directory.

## Check the published results

With the dependencies installed, this command runs offline without Chrome, inference or the source images.

```sh
node scripts/vision/transfer/pages.mjs --verify --input docs/vision/v4 --out docs/vision/v4/app
```

For a local check use `--input "$RUN/final" --out "$RUN/app"`. Publication needs only `summary.json` and `rows.jsonl.gz` from the app directory. The verifier checks the primary archive, reader identities, batch hashes, row order, source metadata, scoring and timings before recomputing the totals.

## Read the numbers

Each of 32 isolated Chrome sessions replays 192 pages in archive order. The first four pairs warm the workers, then all 192 pairs count once. The workers alternate who starts and each scan has a fresh source ID within that session. The 0.3 worker uses grayscale and 0.4 accepts color. The clock starts at the scan message and ends at the final reply, including decode, canvas resizing, search, inference, orientation and messaging. It excludes file preparation, startup, UI and Stockfish.

`rawExact` requires all 64 squares in screen order. `orientedExact` also requires the correct viewing direction and placement from White’s perspective. Misses count as failures with zero correct tiles and stay in the timing sample. Piece review and orientation warnings are separate. `wrongWithoutWarning` counts incorrect oriented results returned without either warning. Each error ratio divides 0.3 failures by 0.4 failures and is null if 0.4 made none. Speedup is the median of the per-page time ratios.
