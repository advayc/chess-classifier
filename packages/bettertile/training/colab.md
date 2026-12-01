# Training BetterTile on a Colab GPU

Train in Colab, not on a laptop. Open
[train-colab.ipynb in Colab](https://colab.research.google.com/github/advayc/chess-classifier/blob/main/packages/bettertile/training/train-colab.ipynb),
pick **Runtime → Change runtime type → T4 GPU**, then **Runtime → Run all**. On a free T4 it takes about 1.5 hours.

The notebook:

1. clones this repository, installs Node 22 and downloads the Lichess piece sets;
2. renders 30,000 site-style boards (`render-site-corpus.mjs`), with move dots, capture rings, arrows, review badges, highlights, a cursor and coordinates;
3. trains `train.py` on the GPU (`--device cuda`). All of that clutter is labelled as the square underneath, so the model learns to report only pieces;
4. runs `scripts/vision/site-benchmark.mjs` on unseen screenshots: seen piece sets, busy boards, and piece sets never used in training;
5. downloads `chess-tile-cnn.onnx`.

To ship the new weights:

1. Copy the download over `packages/bettertile/model/chess-tile-cnn-v2.onnx`.
2. Run `npm run test:vision`.
3. Bump `packages/bettertile/package.json`.
4. Publish to npm as `@advayc/chess-tile-cnn`, and upload the weights and model card to `advaycc/bettertile-chess-classifier` on Hugging Face.

`train.py` prints `site boards exact` each epoch: the share of the 1,000 held-out site boards with all 64 squares right.
