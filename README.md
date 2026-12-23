# BetterTile

Review a game with Stockfish 19 or open **Position** to analyze a screenshot, board photo, FEN, PGN, or manual setup. Images and analysis stay on your device.

[![BetterTile 0.4 correctly reads a square obscured by a cursor](docs/vision/films/comparison.gif)](docs/vision/films/comparison.mp4)

## Scan a physical board

In **Position**, select **Physical board photo** and choose, paste, or drop an image. BetterTile 0.5.1 can scan rotated, angled and partially cropped boards. If the grid is off, use **Align corners**. Match the four labels to the board, extending the grid past the photo where necessary. Fill in **?** squares before copying FEN or starting analysis. You can edit composed positions even when they are illegal for play. Check every piece and the orientation.

Leave photo mode off for 2D screenshots. Both readers need you to confirm whose turn it is, castling rights and en passant.

[Models on Hugging Face](https://huggingface.co/advaycc/bettertile-chess-classifier) · [Reader API](packages/bettertile/) · [Photo benchmark](docs/vision/photo/v51/) · [Screenshot results](docs/vision/v4/) · [Technical report](public/docs/bettertile-report.pdf)

## Run locally

Use Node.js 22.12 or newer for this checkout.

```sh
npm ci
npm run dev
```

Open the local URL Next.js prints. Try the Opera Game at `/review?example=opera`, a board photo at `/position?example=photo` or a screenshot at `/position?example=bishop`. The [published CLI](https://www.npmjs.com/package/@advayc/chess-engine) is released separately.

Edit styles in `*.styles.ts`. The dev server regenerates CSS. Run `npm test` for type checking and reader tests. Build before running the browser suite.

```sh
npm run build
npx playwright install --only-shell chromium webkit
npm run test:landing
```

Use `npm start` to serve the production build. The [reader guide](docs/vision/) covers testing the two models, rebuilding the report and preparing a Hugging Face release.

## Game review

Import a Chess.com or Lichess username, game link or PGN. If a site blocks import, paste the exported PGN. Play a move to explore a variation and choose **Back to game** to return.

### Rating prediction

**Estimated Elo** uses up to 50 games from the same rating pool. The estimate includes a 95% model range or a one-sided bound for all wins or losses. The logistic model adds 18 points for White on Chess.com following [Rosenthal, equation 4.1](https://doi.org/10.1162/99608f92.6939122d) and 12 elsewhere.

Opening names come from [Lichess chess openings](https://github.com/lichess-org/chess-openings). Rebuild the bundled game sample by piping the decompressed October 2025 [standard rated PGN](https://database.lichess.org/#standard_games) into `npx tsx scripts/build-opening-sample.ts > src/opening-sample.json`.
