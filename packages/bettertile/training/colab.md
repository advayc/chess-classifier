# Training BetterTile on a Colab GPU

The model trains on a laptop (Apple MPS, about 2 minutes an epoch for the 1.5x model) and on a Colab GPU, which is faster for bigger runs.
Paste each block into its own Colab cell. Use **Runtime → Change runtime type → T4 GPU** (or better).

```sh
# 1. Code, Node 22 and the Lichess piece sets
!git clone https://github.com/advayc/chess-classifier.git && cd chess-classifier && git log -1 --oneline
!curl -fsSL https://deb.nodesource.com/setup_22.x | bash - > /dev/null && apt-get install -y nodejs > /dev/null
%cd chess-classifier
!npm ci --ignore-scripts && npm rebuild sharp
!node packages/bettertile/training/fetch-themes.mjs /content/themes
```

```sh
# 2. Site-style training boards (Chess.com and Lichess boards with dots, rings, arrows, coordinates).
#    About 2.5 minutes per 1,000 boards on Colab's CPUs. 24,000 boards = 1.5M tiles.
!node packages/bettertile/training/render-site-corpus.mjs /content/corpus /content/themes 24000
```

```sh
# 3. Train. --width 1.5 is the shipped size; 2 is a little more accurate and 2x the file size.
!pip install -q onnx==1.23.2 pillow numpy
!python packages/bettertile/training/train.py --themes /content/themes --corpus /content/corpus \
    --width 1.5 --epochs 24 --device cuda --output /content/chess-tile-cnn.onnx
```

The log prints `site boards exact` each epoch: the share of held-out site boards read with all 64 squares right.

```sh
# 4. Check it end to end on screenshots it has never seen (page chrome, eval bar, dots, arrows).
!node scripts/vision/site-benchmark.mjs /content/themes 200 --seed 4242 --model /content/chess-tile-cnn.onnx
```

Download `/content/chess-tile-cnn.onnx`, then copy it over `packages/bettertile/model/chess-tile-cnn-v2.onnx`,
run `npm run test:vision`, and follow `RELEASE.md` to publish.
