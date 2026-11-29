# Chess Engine

Review a full game with Stockfish 19, or open **Position** to analyze a screenshot, FEN, PGN position, or manually arranged board. Game review, screenshot recognition, and PGN parsing run in browser workers.

## Run locally

Use Node.js 20.19+ or 22.12+.

```sh
npm ci
npm run dev
```

Open the URL Next.js prints. Use `npm run build` and `npm start` for a production build.

## Game review

Import a Chess.com or Lichess username or game link, paste PGN, or choose a PGN file. When a site blocks a link import, paste its exported PGN. The board shows the players, ratings when available, and the engine's leading move and alternatives for the displayed position. Open **Game results and accuracy** below the board for the graph, classification totals, and estimated game rating. **Game history** also shows a rating prediction from recent results; see [Rating prediction](#rating-prediction).

Play or drag a legal move to branch from the current position. **Back to game** restores the original line. In **Position**, turn on **Edit board** to drag freely, including moves that would be illegal in a game.

### How screenshot detection works

In **Position**, a board screenshot is read in a browser worker before Stockfish runs. The image (PNG, JPEG, or WebP) is decoded, cropped if you selected a region, scaled so the long side is near 1600 px, and turned into grayscale. [Fenshot](https://www.npmjs.com/package/@scoriiu/fenshot) finds the board and, from the pawn ranks, decides which color is at the bottom. [Chess Tile CNN](packages/chess-tile-cnn) then labels the 64 squares. Squares under 0.7 confidence are marked for review. Castling is inferred from the kings and rooks. En passant starts empty. If the detector misses the board and you cropped tightly, the worker still classifies the crop when it contains one white king and one black king.

Each square is a 32×32 grayscale tile, pixels in `[0, 1]`. The first convolution is 5×5 with stride 2 and produces 24 maps at 16×16. Three 3×3 convolutions follow, with 32, 56, and 64 maps. A 2×2 max pool after the 32-map layer and another after the 56-map layer leave a 4×4 grid. Every convolution is followed by batch norm and a ReLU. The 1,024 values pass through 48 units (dropout 0.12 during training only) and then 13 scores. Softmax turns those scores into probabilities for an empty square and the twelve piece types, in the order `1 K Q R B N P k q r b n p`. The weight file has 105,909 parameters and is 428 KB. It runs in the browser through ONNX Runtime Web, one WASM thread.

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

Training is cross-entropy on synthetic tiles from the site's piece art and pinned Lichess sets. Monarchy and Minimal Warmth are left out. On the measured boards the network matches Fenshot on 11 reference screenshots, and it is exact on 46 of 48 familiar boards against Fenshot's 45. On the two left-out sets it is exact on 5 of 24 boards. One of those misses is a white king read as a black king, with confidence 0.996. The clip below is a Chess.com screenshot of the Italian Game. All 64 squares match. [More reads](docs/vision), including a Lichess board from Black's side, a printed diagram, and that miss, are saved with the report.

![Chess.com Italian Game. Labels appear rank by rank. Every square matches.](docs/vision/examples/chesscom.gif)

## Rating prediction

**Estimated Elo** in **Game history** predicts a rating from your results and opponent ratings in up to 50 recent games in the same rating pool. It shows a 95% model range, or a one-sided bound for an all-win or all-loss sample. Expected scores follow the usual Elo logistic in rating difference. Chess.com games add 18 points for White's first-move advantage, the constant in equation (4.1) of Jeffrey S. Rosenthal, [*An Investigation Into Probabilities of Streaks in Online Chess*](https://hdsr.mitpress.mit.edu/pub/ex6vbavk/release/2), *Harvard Data Science Review* 7(2), 2025 ([DOI](https://doi.org/10.1162/99608f92.6939122d)). Other games use a 12-point White adjustment.

### How classification works

Once a position is set (from a reviewed game, FEN, PGN, manual setup, or a confirmed screenshot), Stockfish searches up to three lines per position with a depth target of 14 and a 350 ms time budget. If the played move is outside those lines, the engine searches that move separately. The classifier compares the estimated win chance for the player who moved against the engine's best line. Opening matches can earn Book, a uniquely strong move can earn Great, and a near-best sacrifice can earn Brilliant. Accuracy combines the move labels and feeds a rough game-rating estimate.

Stockfish 19 Lite loads a roughly 2 MB engine and reuses it for subsequent searches. Game length, position complexity, and device speed affect total review time. Position analysis and live variations search up to three lines in one pass with an 850 ms budget and a depth target of 18. In **Position**, choose **Keep searching** for deeper analysis.

### Position analysis

Upload or paste a full 2D board screenshot, enter FEN, load PGN, or start from an empty board. Screenshot recognition follows [How screenshot detection works](#how-screenshot-detection-works) above. Confirm whose turn it is before searching. Expand **Historical game results** below the workspace for matching completed games from the imported PGN or the bundled Lichess opening sample. Those results are independent of Stockfish's estimates.

To rebuild the bundled opening sample, feed the decompressed October 2025 [Lichess standard rated PGN export](https://database.lichess.org/#standard_games) into `npx tsx scripts/build-opening-sample.ts > src/opening-sample.json`. Opening names and ECO codes come from the [Lichess opening dataset](https://github.com/lichess-org/chess-openings). See [open-source credits](public/licenses.html).
