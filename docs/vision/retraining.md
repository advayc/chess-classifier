# BetterTile 0.4 evaluation plan

The reference is the model and finder in `93787747445eec7cad204208460a4be42f3c1848`. The December update added cursors, badges, dimming and heavier annotations to the renderer after 0.3 shipped. The old 397/400 figure used the earlier renderer. Both versions must see the same pixels from the current renderer.

## What counts as better

The primary goal is 50× fewer **whole-board placement failures** on the site themes used for training, with 20× as the minimum target. A single color mistake, an extra piece, an omitted piece or no result is a failure. We count exact reads with a review warning as correct, and report warnings and unflagged errors separately. Score the raw screen-order placement against all 64 rendered labels, before the app guesses which player is at the bottom. Some generated endgames have no orientation cues. Score orientation separately where ground truth is available.

Measure full scan latency as a second target. Use the same grayscale input, single-threaded WebAssembly backend and warmed sessions. Alternate which version goes first. Include board finding, sampling and classification. Exclude file decode, resizing, session startup, UI and Stockfish. Report p50, p95 and the median ratio of paired latencies. Speed and error reduction are different metrics.

## Splits fixed before model selection

| Split | Boards | Use |
| --- | ---: | --- |
| Rendered training | 40,960 | Independent training streams, including busy screens and extra examples of difficult styles |
| Rendered validation | 2,048 | Checkpoint selection by exact boards, then square accuracy |
| Development screenshots | seed 913 and 9621 | Inspect errors and tune the scan path |
| Test, ordinary renderer | 4,096 | Primary, includes the renderer's default 30% chance of busy mode |
| Test, forced busy | 2,048 | Primary, with several types of clutter together |
| Test, separate themes | 1,536 | Report separately from the primary result |
| Regression suite | 155 + 25 negatives | Historical fixtures and rendered boards including orientation, then board-free controls |

Use the existing site-benchmark seed formula with seed **17839** and group offsets 0, 2 and 1 respectively. Check for overlapping generator seeds before running. The 70 regular themes come from the repository and the pinned Lichess download. Chessboart, Monarchy and Minimal Warmth are outside the site training pool. Only Chessboart is also absent from 0.3's single-tile training. Prior uses of the regression suite make it a regression check, not a blind test.

The site results measure synthetic pages rendered with the same software as the training boards. They cannot establish an error rate for user screenshots, photographs, arbitrary new piece art or perspective views.

## Development decisions

Keep the primary comparison in grayscale. If a model supports RGB, run it again on the original color data after the paired timing pass. Keep those results separate. Measure each classifier on the same known crops too, so gains from the model and changes in the search can be inspected independently.

Match the 0.3 sprite pool for the final training run. The first two pilots omitted Monarchy and Minimal Warmth and struggled on both in development. Including them in the single-square training data again leaves both outside the 70 full-board styles. Chessboart stays outside both training sources.

The app includes four additional shaded WebP piece sets with names beginning `3d_`. The original trainer skipped them. In development, neither 0.3 nor the first board-aware pilot got a single one of 160 known crops right on those sets. Add a separate training supplement of 2,048 boards and 65,536 sprites, preserving each sprite's aspect ratio as the app does. Keep the original 40,960 training boards, the 70 primary themes and all test seeds unchanged. Shaded sprites are still flat images on a square grid. This adds no perspective correction.

The [comparison runner](../../scripts/vision/evaluation/README.md) checks the baseline files and generator seeds, warms both sessions and archives individual reads. The test split stays closed until the reader and its thresholds have been selected on development data.

The pilot also struggled with low-contrast silhouettes behind arrows, especially 8-bit and Pirouetti. Reserve another 8,192 independent training boards, starting at seed 1193450347, for a refinement experiment. These use the same 70 regular themes with extra weight on eight difficult styles. This stream is disjoint from the validation, development and test seeds. Report which training streams the selected weights used.

On the separate 160-board development check of shaded artwork, a later model still confused pieces on ChessKid boards. Add 4,096 fresh examples of the four shaded styles at seed 1389031183 for the second training run. One quarter of the new draws explicitly select ChessKid and the remainder sample all four sets uniformly. Keep the primary and browser test cases unchanged.

Different rendering seeds can still produce a familiar opening position. As a separate check, exclude primary pages whose complete placement appears in a rendered training or validation board, including the opposite viewpoint. Count all remaining screenshots, including missed reads, and report how many distinct placements they show. This diagnostic leaves the 6,144-image primary score unchanged.

Downscaling and re-encoding development screenshots exposed failures on small boards and sidebars that line up with the grid. Reserve 12,288 fresh training boards at seed 2416203181 to test learning from already-rendered boards compressed as JPEG or WebP. For a separate development check, use indices 1024–1791 of the ordinary and forced-busy streams at development seed 9621, with additional resizing and compression. These 1,536 development pages have different seeds from the 1,536 separate-style test pages.

As a historical regression check, rerun both readers on 400 ordinary pages with the earlier renderer from `5946763` and its default seed 913. These familiar seeds overlap the development stream of the newer renderer. The 0.3 README names two other seeds for its 397/400 result but does not specify the sample size per seed. Include a second regression check with the first 200 ordinary pages each from 4242 and 777. The original image hashes are unavailable, so a balanced reconstruction cannot verify which exact images were used. Report these checks separately and exclude them from model selection and paired speed measurements.

Use the [browser transfer check](../../scripts/vision/transfer/) for a different rendering path. After model selection, replay its 156 Chrome captures in the current app worker. Send a second copy of each full screenshot through the same worker after resizing it to cap the board at 192 pixels per side and re-encoding as JPEG at quality 62. Preserve the original aspect ratio and keep the surrounding page. Report both passes separately. These are two views of the same positions and neither contributes to the primary score or speed measurement.

On the 160 shaded development boards, the first color model still made seven placement errors after reduction to a 192-pixel JPEG. All seven used ChessKid. Reserve 4,096 additional compressed training boards at seed 3031117609, with one quarter of the draws targeting ChessKid and the rest sampling all four shaded sets. Test whether letting each tile compare itself directly to other squares on its board helps when part of a piece is obscured. Keep the global context and the same independent tile interface for comparison.

For an estimate closer to app use, compare the baseline and current browser workers on the original 156 captures. Warm both with the first four captures, then time all 156, alternating the worker that goes first. Send a new image ID for every scan to prevent reuse of an already decoded bitmap. Count every scan from the posted file to the response, including decode, canvas resizing, orientation and messaging. File preparation, startup, rendering the UI and Stockfish are excluded. Keep this measurement separate from the primary grayscale scan times.

On 3,930 mobile and altered development views, the first pair trained with downsized boards still missed 24 placements. Twelve used the app’s 8-bit pieces. Pale gold silhouettes on light squares lost detail after compression. Reserve 8,192 new training boards at seed 3537476369. Three quarters of the draws target that set and the rest sample the regular styles. Vary the board’s offset within compression blocks and sometimes start from a JPEG. Keep a separate development diagnostic of 1,024 compressed 8-bit boards at seed 3278802594. Compare on the original mix too, so a gain on one style cannot hide a broader regression. Neither stream contributes to the final test score.

The separate coordinate reader helps on positions where pawns give little evidence about which player is at the bottom. Train it only on empty edge squares and include compressed boards. Randomize ink contrast and noise. Keep the last 2,048 boards of train-b for glyph validation. Check both reading directions, single-axis marks, missing or shuffled labels and conflicting coordinates. When printed coordinates are inconclusive and both back-rank kings disagree with the pawns, ask for confirmation. Preserve this distinction between orientation and piece errors throughout the comparison.

Thin outlines under move arrows caused several of the remaining development errors. The original training sampler uses one bilinear lookup per pixel. On larger boards the app uses four to preserve fine edges. Reserve two new streams using the app sampler, 6,144 original-size boards at seed 3732291229 and 4,096 downsized, recompressed boards at seed 3966111983. Use a 90% chance of busy mode and a 70% chance of choosing a style from 8-bit, Firi, Kiwen Suwi, Luca, Condal, Ejgfv, Neo Wood, Pirouetti, Riohacha and Xkcd. Keep both input samplers in training. Leave the fixed comparison, its known-crop inputs and all validation sets unchanged.

In a direct check on the compressed 8-bit development set, a pair trained before the two outline streams still failed on 79 of 1,024 color boards. Yellow pieces could differ in hue from their square while having almost identical brightness. Try an additional network using the same training shards as the outline experiment. Give it two extra channels, the red–green and blue–green differences normalized within each square. Check this variant on ordinary, cluttered, shaded and resized development images as well as the compressed 8-bit set. Use the same grayscale evaluation and report the color pass separately.

## Frozen reader for the paired test

The selected model uses the outline and color-contrast networks, trained on the same 90,112 boards and 589,824 single pieces or empty squares. If the primary network gives any square a top probability below 0.985, combine the networks’ logits 60/40 before softmax. Recheck squares below 0.985 with four shifts, giving the original twice the weight of each shift. Ask for review on any disagreement, implausible counts or a score below 0.98. Test this policy unchanged in both modes.

Across 8,718 development views, this configuration missed five placements. It asked for review on all five and on 153 correct reads. These include multiple views of some screenshots and were used for selection. The final model SHA-256 is `f0e41421adc24ac008fc3b8f02c9bd707610776e1fb90691bb47524ddec70908`. The coordinate weights SHA-256 is `d20505ad0efd32e9438321d3073113dc064d90e9fd326164b95ccea648e1f5f1`.

## Supplementary browser replay

After the primary grayscale pass, we added an accuracy check on the same 6,144 files in the 0.4 application worker. Use every original full page in order, with no manual crops. Process 32 batches of 192 files in separate Chrome profiles. The worker decodes each source file, resizes it, uses the color channels and estimates the orientation.

The initial supplemental plan also timed the old worker on these 6,144 files. We dropped that extra timing pass to shorten the run. The [runner](../../scripts/vision/transfer/pages.md) supports it as an option. The 156 positions drawn by Chrome still provide the planned head-to-head browser timing. Neither browser check affects the choice of weights or thresholds.
