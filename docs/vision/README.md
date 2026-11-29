# Screenshot CNN

[Report (PDF)](report.pdf) · [LaTeX](report.tex) · [Per-image results](benchmark.json)

The site finds a board with [Fenshot](https://www.npmjs.com/package/@scoriiu/fenshot), then [Chess Tile CNN](../../packages/chess-tile-cnn) names the piece on each square. The network runs locally in the browser.

## The network

A square arrives as 1,024 grayscale values, reshaped to 32×32. The first layer is a 5×5 convolution with stride 2: 24 maps at 16×16. Three 3×3 convolutions follow, with 32, 56, and 64 maps. Max pooling after the second convolution and after the third leaves 4×4. Each convolution has no bias, then batch norm and a ReLU. Flattening the last maps gives 1,024 numbers. A layer of 48 units, with dropout 0.12 while training, feeds 13 scores. Softmax makes them probabilities. The classes, in order, are empty, white K Q R B N P, and black k q r b n p.

The weight file has 105,909 parameters and is 428 KB. ONNX Runtime Web runs it on one WASM thread. At inference the dropout is off, so the same pixels give the same labels.

```mermaid
flowchart TD
  tile["32x32 gray square"] --> c1["Conv 5x5, stride 2, 24 maps"]
  c1 --> c2["Conv 3x3, 32 maps"]
  c2 --> pool1["Max pool, 8x8"]
  pool1 --> c3["Conv 3x3, 56 maps"]
  c3 --> pool2["Max pool, 4x4"]
  pool2 --> c4["Conv 3x3, 64 maps"]
  c4 --> dense["48 units"]
  dense --> probs["13 probabilities"]
```

Training samples are sprites from this site and from Lichess at a pinned revision, pasted onto flat colors or board textures. Size, position, brightness, blur, noise, hatch lines, and edge marks vary. The loss is cross-entropy. Monarchy and Minimal Warmth never enter training.

```mermaid
flowchart TD
  shot["Screenshot"] --> gray["Grayscale, long side near 1600 px"]
  gray --> find["Fenshot finds the board"]
  find --> tiles["64 tiles, A1 at the lower left"]
  tiles --> net["Chess Tile CNN"]
  net --> side["Fenshot chooses the side at the bottom"]
  side --> place["Placement. Scores under 0.7 are marked for review"]
```

## Reads

The first clip is a Chess.com screenshot. Labels fill in one rank at a time. All 64 squares match the Italian Game.

![Chess.com Italian Game, labeled rank by rank](examples/chesscom.gif)

![Same Chess.com board with every occupied square labeled](examples/chesscom.png)

The next board is the same position on Lichess, photographed with Black at the bottom. The labels are the pieces as they appear. All 64 match. The worker then rotates the placement so the FEN has White's back rank at the bottom.

![Lichess Italian Game from Black's side](examples/lichess-black.png)

A printed diagram from the reference set, with hatched squares. All 64 match.

![Printed chess diagram](examples/book.png)

Minimal Warmth was left out of training. On this board, 63 squares match. The white king on e1 is called a black king. That score is 0.996, so it clears the 0.7 review line. The gold box is the wrong square. Across 24 boards from Monarchy and Minimal Warmth, 5 match exactly. Fenshot matches none of those 24. On familiar piece sets the count is 46 of 48 for this network and 45 of 48 for Fenshot. Both are exact on all 11 reference screenshots. Median warm inference on the test machine is 55.8 ms for this network and 105.7 ms for Fenshot.

![Minimal Warmth board. The gold box is a white king read as black.](examples/minimal-warmth.png)

Inside the site, on a Horsey set. Thirty-two pieces, and none were marked for review.

![Screenshot detection in the site, Horsey pieces](demo.png)

## Try it

`npm ci`, then `npm run dev`. Open `/position`, choose **Screenshot**, and drop a full 2D board. **Screenshot detection** shows the bounds and the square labels. Use **Correct orientation** when a position with no pawns leaves the camera side ambiguous.

## Reproduce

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

Use `--device cpu` when the machine has no Apple Metal. Seeds are fixed. Floating-point results can still differ by device. The published file is the one measured above.

Piece art comes from the site and from Lichess at [92da3a1](https://github.com/lichess-org/lila/tree/92da3a134970547e9664326c7e21bc873e40f9d7/public/piece). The fetched art stays out of the npm tarball. The baseline model is the [Fenshot 0.1.6](https://www.npmjs.com/package/@scoriiu/fenshot/v/0.1.6) weight file. Reference images are the [upstream fixtures](https://github.com/scoriiu/fenshot/tree/c7c2255e26ddeab5dcc785916ebdb27b33ee6aed/packages/fenshot/tests/fixtures).

```sh
/tmp/chess-vision-env/bin/pip install matplotlib==3.11.2
/tmp/chess-vision-env/bin/python scripts/vision/figures.py
(cd docs/vision && tectonic report.tex)
```
