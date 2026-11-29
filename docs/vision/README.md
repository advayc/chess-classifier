# Screenshot CNN

[Short report (PDF)](report.pdf) · [LaTeX source](report.tex) · [Per-image results](benchmark.json) · [Installable package](https://github.com/advayc/chess-classifier/releases/tag/chess-tile-cnn-v0.1.0)

![Flowchart showing the screenshot worker, board detector, CNN, and position review](pipeline.png)

![Bar charts comparing warm latency and exact board accuracy](benchmark.png)

## Try it in the site

Run `npm ci` and `npm run dev`. Open `/position`, select **Screenshot**, and drop a full 2D board screenshot. Open **Screenshot detection** to check the detected bounds and square labels before analyzing. Use **Correct orientation** when a pawnless position leaves the camera side ambiguous.

![Screenshot detection output for a generated board. The classifier labels all 32 pieces correctly.](demo.png)

## Reproduce the model and benchmark

From the repository root, with an npm install and Python 3.11:

```sh
python3.11 -m venv /tmp/chess-vision-env
/tmp/chess-vision-env/bin/pip install -r packages/chess-tile-cnn/training/requirements.txt
node packages/chess-tile-cnn/training/fetch-themes.mjs /tmp/chess-vision-themes
/tmp/chess-vision-env/bin/python packages/chess-tile-cnn/training/train.py \
  --device mps --themes /tmp/chess-vision-themes \
  --output packages/chess-tile-cnn/model/chess-tile-cnn-v1.onnx \
  --samples 196608 --epochs 12 --seed 2147

git clone https://github.com/scoriiu/fenshot.git /tmp/chess-vision-reference
git -C /tmp/chess-vision-reference checkout c7c2255e26ddeab5dcc785916ebdb27b33ee6aed
npm run benchmark:vision -- \
  --fixtures /tmp/chess-vision-reference/packages/fenshot/tests/fixtures \
  --themes /tmp/chess-vision-themes
npm run test:vision
```

Use `--device cpu` on machines without Apple Metal support. Training seeds are fixed, and floating-point results can vary by device. The published model is the file tested in the comparison.

Training uses the site's piece art and board textures plus Lichess piece art at a pinned [revision](https://github.com/lichess-org/lila/tree/92da3a134970547e9664326c7e21bc873e40f9d7/public/piece). The fetched art stays outside the npm tarball. The [Fenshot 0.1.6 npm artifact](https://www.npmjs.com/package/@scoriiu/fenshot/v/0.1.6) supplies the baseline model. The [upstream fixture directory](https://github.com/scoriiu/fenshot/tree/c7c2255e26ddeab5dcc785916ebdb27b33ee6aed/packages/fenshot/tests/fixtures) supplies independently labeled reference data. The generated cohorts use seeded positions, seven themes, and controlled JPEG artifacts, brightness changes and resolution shifts. Theme-held-out boards use Monarchy and Minimal Warmth, which the training run excludes.

`fixedTilesCorrect` compares the model on known bounds before orientation. `tilesCorrect` measures the full scan with inferred bounds and orientation. Exact placement requires 64 correct labels. `reliableWrong` counts wrong placements that passed the detector's confidence gate. The benchmark records median and p95 warm latency from the same machine and reports ONNX file sizes separately from the shared WASM runtime.

To regenerate the figures and report after a fresh benchmark:

```sh
/tmp/chess-vision-env/bin/pip install matplotlib==3.11.2
/tmp/chess-vision-env/bin/python scripts/vision/figures.py
(cd docs/vision && tectonic report.tex)
```
