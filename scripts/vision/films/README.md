# BetterTile films

The comparison replays three selected pairs from the [paired evaluation](../evaluation/README.md). Both readers received the same grayscale image of the entire page. The film shows identical crops from the original color screenshot for easier viewing.

The clocks start together on screen. The benchmark ran the two readers sequentially, alternating order. Each clock stops at the measured duration of the warmed `readRegion` call. Decoding, resizing, orientation and UI work fall outside that time. The moving line illustrates elapsed time.

The small brackets use each reader’s detected grid. The middle inset and its reference label come from the known square. A red wash shows a mismatch with that label. Review warnings come from the reader. The end card counts the complete primary split, including missing boards. Its speedup is the median of the per-image time ratios.

The vertical film follows one unflagged, correctly oriented read. Each close-up is a crop of the source image. The clean board uses the predicted symbols and the app’s Classic pieces. The two lines below it form the first field of FEN. The screenshot alone cannot supply the full game state.

The selected examples show correct 0.4 placements. The importer checks the orientation and all squares against the reference, including the separate RGB read when available. Only the paired grayscale reads contribute to the clocks and results.

## Source measurements

Both films use the 6,144 primary rows, comprising 4,096 ordinary pages followed by 2,048 forced busy pages. The [published measurements](../../../docs/vision/v4/measurements.json) record the SHA-256 of those uncompressed JSON lines, including their line endings, as `primaryRowsSha256`. The four source images retain their own hashes in the rows.

For a rebuild, give the collector the complete evaluation archive. Both the collector and the results figure check the primary rows against the published hash, summary and environment. Another run can produce different timings even on identical images. Use `--draft` to preview that run. The supplemental pages have no effect on either film. The figure also displays errors on the separate piece themes.

## Shot list

The [comparison](../../../docs/vision/films/comparison.mp4) runs at quarter speed during each scan. Each clock starts half a second into its shot. A wooden tap marks the finish on the corresponding side of the stereo mix.

| Seconds | Source | Detail |
| --- | --- | --- |
| 0–6 | `busy-884` | A pointer crosses an arrow on d5. The square is empty. |
| 6–12 | `seen-3219` | Both versions recognize a painted white knight on h3. |
| 12–18 | `seen-3567` | An arrow covers part of a pixel-art black bishop on f8. |
| 18–24 | Full primary split | Incorrect or missed boards and median warm scan times. |

The [vertical film](../../../docs/vision/films/scan.mp4) stays on `busy-998`. Three seconds each reveal the black bishop on c8, the white pawn on e2 and the empty square under the pointer on e6. At 9 seconds the reader labels the board. The reconstruction and FEN appear at 13 seconds, then the original screenshot returns at 17 seconds.

The Neo, Graffiti, Alpha and Classic pieces come from the app’s [Chess.com assets](../../../src/app/licenses/page.tsx). The Pixel pieces come from the [pinned Lichess artwork](https://github.com/lichess-org/lila/tree/92da3a134970547e9664326c7e21bc873e40f9d7/public/piece/pixel) used in the evaluation.

## Rebuild

Run from the repository root with npm dependencies installed, Python with NumPy and Pillow (including FreeType, RAQM and WOFF2 support), and FFmpeg with libx264 and AAC. The npm install supplies Instrument Sans. Point `RUN` at the directory containing the benchmark results and the downloaded piece themes.

```sh
node scripts/vision/films/collect.mjs "$RUN/final/rows.jsonl.gz" "$RUN/themes" out/films/v03/prep \
  --images "$RUN/final/images"
python scripts/vision/films/render.py out/films/v03/prep out/films --version v03
```

Omit `--images` to regenerate the selected inputs from their seeds. Text rasterization can differ across platforms. The importer checks the encoded image hashes and stops on a mismatch. It also verifies the archive hash, primary seeds and summary.

Run `python -m unittest discover -s scripts/vision/films` to check the encoder frame counts and durations without rendering the artwork. Each portrait close-up runs for 90 frames. The storyboard samples a still at 2.98 seconds within that three-second shot.

## Results figure

Run `node scripts/vision/films/results.mjs "$RUN/final" out/films/v03` with just the summary and compressed rows. The script runs the archive verifier and draws `results.svg` and `results-mobile.svg` from the same grayscale measurements. Use the narrow layout below 700 px. Add `--draft` to preview a development run.

The three groups share one error-rate scale starting at zero. The timing panel covers only ordinary and forced busy boards. It shows each version’s median time and the median of the per-image speed ratios.

## Edit

Choose image IDs, the board squares to highlight, questions and playback rate in [edit.json](edit.json). A `replayRate` of `"1/4"` plays each measured second over four seconds of video. The comparison’s `timeline.json` records the exact playback fraction, clock starts in seconds and scan durations in milliseconds. Run the importer again after changing the selection. Use a new version directory for each cut. The generated `prep/sequence.json` retains the selected scans and aggregate alongside the source images.

- `render.py` defines the shot order, durations and cue positions. Use `--film comparison` or `--film scan` for one film. Use `--storyboard` for timed stills, `--sample` for the first five seconds or `--preview` for a half-size motion review.
- `graphics.py` draws the clocks, board overlays, close-ups and end card.
- `score.py` synthesizes the music and wooden taps. The cue sheet in each film’s `timeline.json` lists seconds, sound and stereo pan. The separate 48 kHz music and cue WAV files can be mixed again independently.
- The 24-second comparison exports a 1920 × 1080 MP4, a poster and a six-second README loop. The 20-second vertical film exports a 1080 × 1920 MP4 and poster. Both films run at 30 fps.

## Landing-page comparison

The landing page uses the separate `public/landing/three-reader-full.mp4` edit with Fenshot 0.1.6, BetterTile 0.2 and BetterTile 0.4. The four inputs are the Chess.com Italian Game fixture, Minimal Warmth case 10, Chessboart small JPEG 3, and XKCD dim case 1. They come from the historical 155-board benchmark. The readings are drawn over matched crops of the benchmark images, and timings from the separate Apple M3 runs play at one-fifth speed. The scorecard counts correctly read boards, including orientation.

`npm run build:previews` generates the inline comparison and the complete scan from that film. The complete scan uses the first case's BetterTile 0.4 board and ends by rendering the decoded placement. The separate Position workspace loop still uses the original portrait film.
