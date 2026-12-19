# Retraining BetterTile 0.4

The reference run used an Apple M3 with 16 GB of memory and PyTorch’s Metal backend. The same trainer accepts `cuda` or `cpu`. Training writes local checkpoints and an ONNX export. It leaves the package and website unchanged.

## Local run

Start in the repository root. Use Python 3.11 and Node 22 or newer. The reference environment used Python 3.11.15 and Node 24.22.0. Allow at least 30 GiB of working space for the corpus and checkpoints, plus room for dependencies. The paired screenshot archive needs additional space.

```sh
npm ci
T=packages/bettertile/training
RUN="$PWD/out/training"
mkdir -p "$RUN"
python3.11 -m venv "$RUN/venv"
export PYTHON="$RUN/venv/bin/python"
"$PYTHON" -m pip install -r "$T/requirements.txt"
"$PYTHON" -m unittest discover -s "$T" -p 'test_*.py'
node "$T/fetch-themes.mjs" "$RUN/themes"
sh "$T/prepare-corpus.sh" "$RUN/data" "$RUN/themes"
sh "$T/train-reader.sh" "$RUN/data" "$RUN/model" mps
```

Choose a fresh data directory. The renderer downloads no games. It creates chess.js positions and sparse endgames, then draws complete boards using the app’s artwork and piece sets from a fixed Lichess revision. It also draws single-square examples for broader variation in scale, texture and color.

If training stops after a completed epoch, rerun the final command with `--resume`. Use the same paths, device, inputs and settings. The wrapper checks the input hashes before restoring model weights, optimizer, schedule and random number states. The most recent completed epochs are in `primary.pt` and `auxiliary.pt`. The two runs train in sequence. Resuming can also start a pending second run. Each network’s best validation epoch has its own `.best.pt`, `.onnx` and `.npy` files. For a color model, the raw color predictions are in `.rgb.npy`. Each JSON history records both grayscale and color scores. Compare `training-tensors.json` with the [recorded inputs](../../../docs/vision/v4/training-tensors.json). Font rasterization, image libraries and accelerator arithmetic can differ across machines.

## Training data

| Shard | Examples | First seed | What varies |
| --- | ---: | ---: | --- |
| train-a | 8,192 boards | 12000377 | Grayscale, 65% busy, 15% extra draws from five challenging styles |
| train-b | 16,384 boards | 240003113 | Color and grayscale, 75% busy, 9% extra draws from seven styles |
| train-c | 16,384 boards | 528539471 | Color and grayscale, 75% busy, 5% extra draws from seven styles |
| train-raised | 2,048 boards | 810033377 | The four taller, shaded WebP sets drawn on the app’s flat grid |
| train-hard | 8,192 boards | 1193450347 | A 68% chance of a draw from eight difficult themes |
| train-raised-b | 4,096 boards | 1389031183 | Shaded app styles, with 25% of draws reserved for ChessKid |
| train-small | 12,288 boards | 2416203181 | Scaled and compressed pages with extra draws from ten styles |
| train-raised-small | 4,096 boards | 3031117609 | Compressed shaded boards with extra ChessKid examples |
| train-repost | 8,192 boards | 3537476369 | Recompressed pages with randomized margins and extra 8-bit pieces |
| train-outlines | 6,144 boards | 3732291229 | Full-size boards with fine outlines, app sampling and frequent overlays |
| train-outlines-small | 4,096 boards | 3966111983 | Compressed versions of those styles on fresh positions |
| sprites | 524,288 tiles | 17337 | Single-square examples from 72 piece sets |
| raised | 65,536 tiles | 377303 | Single-square examples from the four shaded sets |
| val | 2,048 boards | 916273111 | Grayscale and color validation, 55% busy, uniform theme sampling |

The training arrays contain 6,356,992 labeled squares. The validation boards are separate. Every full-board stream advances its seed by 6,007 and the trainer checks for collisions. The 70 regular sets exclude Monarchy, Minimal Warmth and Chessboart. Monarchy and Minimal Warmth occur only in the single-square stream. Chessboart stays outside all training. Single-square examples are grouped in random batches of 64, so those groups provide no consistent piece style.

Each optimizer step uses 16 groups of 64 tiles. Training uses AdamW with a one-cycle learning-rate schedule, label smoothing of 0.003, shifts and lighting noise. The grayscale rate applies to boards from color-capable streams. The marks rate controls the extra annotations drawn on individual tiles.

| Network | Variant | Epochs | Seed | Peak rate | Grayscale | Marks |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| primary | Per-square attention with both sampling methods | 26 | 274763 | 0.00215 | 43% | 16% |
| auxiliary | Max pooling, per-square attention and local color contrast | 26 | 583663 | 0.00215 | 31% | 14.5% |

For board predictions the exported ONNX graph first runs the primary network. If its lowest winning probability across the 64 squares falls below 0.985, the auxiliary network also runs. The two sets of logits receive weights 0.6 and 0.4 before softmax. Shifted rechecks use the same decision. Independent tile scores always come from the primary network.

The trainer selects the fewest wrong grayscale boards, then the fewest wrong tiles, then the fewest unflagged board errors. That last figure uses a 0.7 tile-confidence cutoff before the app’s additional rechecks.

The separate coordinate network uses 9 × 9 patches of empty edge squares from `train-a`, `train-hard`, `train-raised-b`, `train-small` and `train-b`. The trainer sometimes reverses contrast and adds noise to simulate labels on dimmed or resaved images. It reserves the final 2,048 boards of train-b for its own validation. The CPU trainer writes `coordinate-weights.js` next to the ONNX file. This helper informs rotation on ambiguous positions. It never changes piece predictions.

## Colab or another CUDA machine

[Open the notebook](https://colab.research.google.com/github/advayc/chess-classifier/blob/main/packages/bettertile/training/train-colab.ipynb) or upload this checkout’s [train-colab.ipynb](train-colab.ipynb). Select a GPU runtime. Set `REF` to a branch or tag containing the trainer. The notebook reuses the runtime’s CUDA build of PyTorch, prints the library versions, then runs the same scripts and downloads the candidate and its logs. Check the available storage and runtime limits before rendering.

## Evaluate

Use the [paired comparison](../../../scripts/vision/evaluation/README.md) with `--model "$RUN/model/chess-tile-cnn-v4.onnx"` to test another set of weights without changing the package. That flag replaces only the tile model. The coordinate reader and search come from the checkout. Use development pages for selection. Keep the registered evaluation separate. Run the [browser transfer check](../../../scripts/vision/transfer/README.md) to test a different rendering path.
