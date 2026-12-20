# BetterTile

[![npm](https://img.shields.io/npm/v/@advayc/chess-engine.svg)](https://www.npmjs.com/package/@advayc/chess-engine)

Review a full game with Stockfish 19, or open **Position** to analyze a screenshot, FEN, PGN position, or manually arranged board. Game review, screenshot recognition, and PGN parsing run in browser workers.

[![BetterTile 0.3 mistakes a cursor on d5 for a pawn. BetterTile 0.4 reads the empty square correctly.](docs/vision/films/comparison.gif)](docs/vision/films/comparison.mp4)

[Watch the 24-second comparison](docs/vision/films/comparison.mp4) · [Watch the 20-second vertical demo](docs/vision/films/scan.mp4)

**BetterTile 0.4** read 6,136 of 6,144 rendered screenshots exactly in a paired grayscale test. Whole-board placement errors fell from 1,439 to 8. The median paired scan was 70.7× faster on an Apple M3, excluding image decoding and orientation.

In a separate test on 156 Chrome-rendered positions, the warmed browser worker was **25.6× faster** by the median of paired times. This includes decoding, resizing and orientation. The worker read 152 placements exactly, up from 129. Fitting tall piece images inside their squares fixed the other four on replay. Five viewing directions still needed correction.

[Results and limitations](docs/vision/v4/) · [Technical report (PDF)](public/docs/bettertile-report.pdf) · [Reader API](packages/bettertile/) · [Training recipe](packages/bettertile/training/colab.md)

This checkout contains the BetterTile 0.4 reader and the redesigned web app. The [app CLI](https://www.npmjs.com/package/@advayc/chess-engine) keeps its existing package name for compatibility. It and the [earlier classifier](https://www.npmjs.com/package/@advayc/chess-tile-cnn) have separate releases. Run the checkout locally to try these changes.

## Run from npm

With Node.js 20.19+ or 22.12+, run `npx @advayc/chess-engine` and open the local URL shown. Pass `-p 3001` to choose a port.

## Run locally

Use Node.js 22.12 or newer for the workspace and its vision tools.

```sh
npm ci
npm run dev
```

Open the URL Next.js prints. From the home page you can replay the Opera Game, inspect an example scan, watch the model comparison, or drop, paste or choose a screenshot to scan locally. The examples at `/review?example=opera` and `/position?example=bishop` open the full tools with the game score and a classic-board Italian Game position.

Use the **Review** and **Position** tabs to switch tools without losing the current game or position. The sun or moon button changes the entire site's color scheme. **Board settings** controls the piece set, board, coordinates and sounds. The browser remembers both sets of preferences.

The short, silent previews play inline when visible. With reduced motion or data saving enabled, use the play button to start them. The full recordings are linked below each preview. When the source films change, run `npm run build:previews` with FFmpeg and libx264 to regenerate the clips and posters in `public/landing`.

Use `npm run build` and `npm start` for a production build. To check the landing page and both tools against that build, install browsers once with `npx playwright install --only-shell chromium webkit` and run `npm run test:landing`. The tests serve the build on port 3217.

### Editing the app

The app, CLI and website build scripts use TypeScript. Edit each component’s `*.styles.ts` file for layout and appearance. Use `*.module.styles.ts` for scoped classes. The shared palette, breakpoints and layout helpers live in [shared.ts](src/styles/shared.ts).

`npm ci` generates static CSS and typed CSS Module exports alongside the sources. `npm run dev` refreshes them on edits. Run `npm run styles` to regenerate them directly, or `npm run typecheck` to regenerate and check the project. Next.js bundles the CSS, and the browser loads no styling library. The CLI also compiles ahead of time so the published `chess-engine` command runs with Node alone.

## Game review

Import a Chess.com or Lichess username or game link, paste PGN, or choose a PGN file. When a site blocks a link import, paste its exported PGN. The board shows the players and their ratings when available. **Engine lines** lists the leading move and alternatives. Open **Review summary** for the evaluation graph, move classifications and estimated game ratings. **Game history** also shows a [rating prediction](#rating-prediction) from recent results.

Play or drag a legal move to branch from the current position. **Back to game** restores the original line. In **Position**, turn on **Edit board** to drag freely, including moves that would be illegal in a game.

### How screenshot detection works

In **Position**, choose a PNG, JPEG or WebP screenshot that shows all 64 squares. You can crop it if the image contains several boards. A browser worker reads the image locally before Stockfish starts.

1. The worker caps the longest side at 1,600 pixels. The finder looks for seven evenly spaced lines in each direction and checks that light and dark squares alternate.
2. BetterTile samples each square at 32 × 32 pixels. Its neural network combines the square’s shape and color with information from the full board. That helps when two sets draw the same piece differently.
3. The reader rechecks low-confidence squares from four slightly shifted crops. The app marks uncertain squares and estimates which side is at the bottom from pawns and printed coordinates.

Confirm the pieces and board orientation before analyzing. The screenshot alone cannot tell you whose turn it is, whether a king or rook has moved, or the en passant target. Check those fields as well.

[How the reader is evaluated](docs/vision/) · [Earlier comparison with Fenshot](docs/vision/v2.md)

## Rating prediction

**Estimated Elo** in **Game history** predicts a rating from your results and opponent ratings in up to 50 recent games in the same rating pool. It shows a 95% model range, or a one-sided bound for an all-win or all-loss sample. Expected scores follow the usual Elo logistic in rating difference. Chess.com games add 18 points for White's first-move advantage, the constant in equation (4.1) of Jeffrey S. Rosenthal, [*An Investigation Into Probabilities of Streaks in Online Chess*](https://hdsr.mitpress.mit.edu/pub/ex6vbavk/release/2), *Harvard Data Science Review* 7(2), 2025 ([DOI](https://doi.org/10.1162/99608f92.6939122d)). Other games use a 12-point White adjustment.

### How classification works

Once a position is set (from a reviewed game, FEN, PGN, manual setup, or a confirmed screenshot), Stockfish searches up to three lines per position with a depth target of 14 and a 350 ms time budget. If the played move is outside those lines, the engine searches that move separately. The classifier compares the estimated win chance for the player who moved against the engine's best line. Opening matches can earn Book, a uniquely strong move can earn Great, and a near-best sacrifice can earn Brilliant. Accuracy combines the move labels and feeds a rough game-rating estimate.

Stockfish 19 Lite loads a roughly 2 MB engine and reuses it for subsequent searches. Game length, position complexity, and device speed affect total review time. Position analysis and live variations search up to three lines in one pass with an 850 ms budget and a depth target of 18. In **Position**, choose **Keep searching** for deeper analysis.

### Position analysis

Upload or paste a full 2D board screenshot, enter FEN, load PGN, or start from an empty board. You can also choose **Scan an example** to try the reader. Confirm whose turn it is and check **Position details** before searching. Select an engine line and step through it on the board. **Analyze from this move** starts a new search from the displayed position. **Back to setup** restores the input controls. Expand **Historical game results** for matching completed games from the imported PGN or the bundled Lichess opening sample. Those results are independent of Stockfish's estimates.

To rebuild the bundled opening sample, feed the decompressed October 2025 [Lichess standard rated PGN export](https://database.lichess.org/#standard_games) into `npx tsx scripts/build-opening-sample.ts > src/opening-sample.json`. Opening names and ECO codes come from the [Lichess opening dataset](https://github.com/lichess-org/chess-openings). See [open-source credits](/licenses).
