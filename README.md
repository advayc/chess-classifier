# Chess Engine

[![npm](https://img.shields.io/npm/v/@advayc/chess-engine.svg)](https://www.npmjs.com/package/@advayc/chess-engine)

Review a full game with Stockfish 19, or open **Position** to analyze a screenshot, FEN, PGN position, or manually arranged board. Game review, screenshot recognition, and PGN parsing run in browser workers.

[![BetterTile labels each piece on a Chess.com board](docs/vision/chess-scan.gif)](docs/vision)

**npm:** [`@advayc/chess-engine`](https://www.npmjs.com/package/@advayc/chess-engine) · [`@advayc/chess-tile-cnn`](https://www.npmjs.com/package/@advayc/chess-tile-cnn) 0.3.0, classifier and board finder · [BetterTile v0.3.0 release tarball](https://github.com/advayc/chess-classifier/releases/download/chess-tile-cnn-v0.3.0/advayc-bettertile-0.3.0.tgz) (same package, installs as `@advayc/bettertile`).

**Model:** [BetterTile 0.3.0 on Hugging Face](https://huggingface.co/advaycc/bettertile-chess-classifier) — ONNX weights, model card, and evaluation details.

## Run from npm

With Node.js 20.19+ or 22.12+, run `npx @advayc/chess-engine` and open the local URL shown. Pass `-p 3001` to choose a port.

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

In **Position**, a board screenshot is read in a browser worker before Stockfish ever runs. The pipeline:

1. **Open and crop** — The image (PNG, JPEG, or WebP) is decoded, optionally cropped to your selection, scaled down if needed (longest side capped near 1600 px), and converted to grayscale.
2. **Find the board** — BetterTile's own finder (`packages/bettertile/detect.js`) searches the grayscale image for an 8×8 grid, reads the squares, and returns the board corners. It re-checks each square after small shifts of the grid and lowers the confidence of squares whose label changes.
3. **Classify each square** — The board is split into 64 tiles. Each tile is scored by [BetterTile](docs/vision) (the classifier in `packages/bettertile`) through onnxruntime-web (WASM, one thread). Softmax outputs become a piece letter or empty for every square. Occupied squares get a red detection box and a short label (`wN`, `bK`, …) in the UI.
4. **Orient and check confidence** — The placement is rotated so White is at the bottom using pawn direction (with no pawns, the read stays as White at the bottom). Squares below the confidence floor are marked uncertain so you can correct them. If auto-find is weak but you cropped tightly, the worker classifies the crop as the full board when it still has exactly one white and one black king.
5. **Hand off a position** — The resulting placement becomes the interactive board. Castling rights are inferred from the king and rook positions, while en passant starts empty. Check castling rights, set **side to move**, and fix any uncertain squares before analysis.

**0.3.0 on site screenshots:** 397 of 400 unseen rendered Chess.com and Lichess screenshots, with move dots, arrows, highlights and coordinates, were read exactly. The 3 misses were flagged for review (`scripts/vision/site-benchmark.mjs`).

**Historical result (v0.2.0 with Fenshot as the board finder):** on 155 labeled boards, BetterTile 0.2.0 read 145 exactly, compared with 123 for Fenshot 0.1.6, and had a 2.84× median per-image speedup on warm scans on an Apple M3. The application now uses BetterTile's own finder instead. With it, on the same 155 boards (Node, CPU, accuracy only, no timing comparison), 106 read exactly with no flagged squares, 40 more read exactly with some squares flagged for review, and 9 were wrong with at least one flagged square. None was wrong with every square above the confidence floor. None of 25 non-board images was read as a board. [Methods and reproduction commands](docs/vision#reproduce) · [BetterTile technical report](docs/vision/report.pdf) · [Timed video](https://github.com/advayc/chess-classifier/releases/download/chess-tile-cnn-v0.2.0/chess-tile-cnn-social.mp4)

Identical tile pixels usually classify the same way because the model runs on a single WASM thread. Board finding and image scaling can still differ slightly across browsers. Prefer a clear, full 2D board shot; crop close to all 64 squares if auto-find fails.

## Rating prediction

**Estimated Elo** in **Game history** predicts a rating from your results and opponent ratings in up to 50 recent games in the same rating pool. It shows a 95% model range, or a one-sided bound for an all-win or all-loss sample. Expected scores follow the usual Elo logistic in rating difference. Chess.com games add 18 points for White's first-move advantage, the constant in equation (4.1) of Jeffrey S. Rosenthal, [*An Investigation Into Probabilities of Streaks in Online Chess*](https://hdsr.mitpress.mit.edu/pub/ex6vbavk/release/2), *Harvard Data Science Review* 7(2), 2025 ([DOI](https://doi.org/10.1162/99608f92.6939122d)). Other games use a 12-point White adjustment.

### How classification works

Once a position is set (from a reviewed game, FEN, PGN, manual setup, or a confirmed screenshot), Stockfish searches up to three lines per position with a depth target of 14 and a 350 ms time budget. If the played move is outside those lines, the engine searches that move separately. The classifier compares the estimated win chance for the player who moved against the engine's best line. Opening matches can earn Book, a uniquely strong move can earn Great, and a near-best sacrifice can earn Brilliant. Accuracy combines the move labels and feeds a rough game-rating estimate.

Stockfish 19 Lite loads a roughly 2 MB engine and reuses it for subsequent searches. Game length, position complexity, and device speed affect total review time. Position analysis and live variations search up to three lines in one pass with an 850 ms budget and a depth target of 18. In **Position**, choose **Keep searching** for deeper analysis.

### Position analysis

Upload or paste a full 2D board screenshot, enter FEN, load PGN, or start from an empty board. Screenshot recognition follows [How screenshot detection works](#how-screenshot-detection-works) above. Confirm whose turn it is before searching. Expand **Historical game results** below the workspace for matching completed games from the imported PGN or the bundled Lichess opening sample. Those results are independent of Stockfish's estimates.

To rebuild the bundled opening sample, feed the decompressed October 2025 [Lichess standard rated PGN export](https://database.lichess.org/#standard_games) into `npx tsx scripts/build-opening-sample.ts > src/opening-sample.json`. Opening names and ECO codes come from the [Lichess opening dataset](https://github.com/lichess-org/chess-openings). See [open-source credits](/licenses).
