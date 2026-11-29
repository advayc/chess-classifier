# Chess Engine

Review games with Stockfish 19 or turn a chessboard screenshot into an analyzable position. Game review accepts Chess.com and Lichess imports or PGN. The position editor also accepts FEN and manual setups.

[![Chess Tile CNN labels each piece on a Chess.com board](docs/vision/chess-scan.gif)](docs/vision)

## Screenshot recognition

Open **Position → Screenshot** and drop a 2D board image. Fenshot locates the board. Chess Tile CNN reads 64 tiles, predicts one of 13 labels per square, and draws a box with a piece tag on every occupied square. Confirm the position and side to move before running Stockfish.

On 155 labeled boards, Tile CNN 0.2.0 read **145 exactly**, compared with **123** for Fenshot 0.1.6. The median paired warm scan was **2.84× faster** on one Apple M3. [Methods and results](docs/vision) · [LaTeX report](docs/vision/report.pdf) · [Timed video](https://github.com/advayc/chess-classifier/releases/download/chess-tile-cnn-v0.2.0/chess-tile-cnn-social.mp4) · [npm package](https://www.npmjs.com/package/@advayc/chess-tile-cnn)

## Run locally

```sh
npm ci
npm run dev
```

Use Node.js 22.12+ or 24. Run `npm run build` and `npm start` for a production build. [Open-source credits](public/licenses.html)
