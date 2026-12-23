import type { Metadata } from 'next'
import { AsciiKnight } from '../components/landing/AsciiKnight'
import { BetterTile } from '../components/landing/BetterTile'
import { GameReview } from '../components/landing/GameReview'
import { Arrow, ScanIcon, Wordmark } from '../components/landing/Marks'
import { ModelFilm } from '../components/landing/ModelFilm'
import { Navigation } from '../components/landing/Navigation'
import { PhotoDemo } from '../components/landing/PhotoDemo'
import { ScreenDrop } from '../components/landing/ScreenDrop'
import { modelReport, modelSource, photoTraining, repository, screenshotTraining } from '../project-links'
import styles from '../components/landing/Landing.module.css'

export const metadata: Metadata = { alternates: { canonical: '/' } }

function Questions() {
  return (
    <section className={styles.questions} id="questions" aria-labelledby="question-title">
      <h2 id="question-title">Questions</h2>
      <div>
        <details>
          <summary>How many games can I review?</summary>
          <p>As many as you like. Reviews are free and you don’t need an account. Stockfish runs on your device, so longer games and slower devices can take more time.</p>
        </details>
        <details>
          <summary>What can I import?</summary>
          <p>In <a href="/review">game review</a>, enter a Chess.com or Lichess username or game link, paste PGN, or open a PGN file. To <a href="/position">analyze a single position</a>, use a screenshot or overhead board photo, paste FEN, load PGN, or set up the board by hand.</p>
        </details>
        <details>
          <summary>Does my screenshot leave my device?</summary>
          <p>No. BetterTile reads your screenshot locally. Stockfish also runs in your browser. When you import by username or link, the app contacts Chess.com or Lichess to fetch public games.</p>
        </details>
        <details>
          <summary>Which screenshots work best?</summary>
          <p>Use a 2D board with all four corners visible. Crop out extra boards. For an overhead photo, select Physical board photo in Position. Unfamiliar piece sets can be harder to read. Check the pieces, orientation, side to move, castling rights and en passant before analysis.</p>
        </details>
        <details>
          <summary>How accurate is BetterTile?</summary>
          <p>On 6,144 computer-generated grayscale screenshots, BetterTile 0.4 missed one board and misplaced pieces on seven others. The test used familiar artwork and scored orientation separately. <a href={modelReport}>Read the results and limitations</a>.</p>
        </details>
        <details>
          <summary>Can I use the model in my own project?</summary>
          <p>The <a href={modelSource}>BetterTile 0.5 reader and weights</a> run in a browser or in Node.js. Train the <a href={photoTraining}>photo model on GitHub Actions</a> or follow the <a href={screenshotTraining}>screenshot training guide</a>. The classifier on <a href="https://www.npmjs.com/package/@advayc/chess-tile-cnn">npm</a> and the model on <a href="https://huggingface.co/advaycc/bettertile-chess-classifier">Hugging Face</a> are earlier releases.</p>
        </details>
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer className={styles.footer}>
      <div className={styles.sitemap}>
        <div>
          <Wordmark />
          <p>Built by <a href="https://www.advay.ca/">Advay Chandorkar</a></p>
        </div>
        <nav aria-label="BetterTile app">
          <a href="/review">Review a game</a>
          <a href="/position">Analyze a position</a>
          <a href="/how-it-works">How it works</a>
          <a href="/licenses">Open-source credits</a>
        </nav>
        <nav aria-label="BetterTile resources">
          <a href={modelSource}>BetterTile source <Arrow diagonal /></a>
          <a href={photoTraining}>Photo training <Arrow diagonal /></a>
          <a href={screenshotTraining}>Screenshot training <Arrow diagonal /></a>
          <a href={modelReport}>Screenshot results <Arrow diagonal /></a>
          <a href="/runtime/photo-v5.onnx" download>Photo weights <Arrow /></a>
          <a href="/runtime/chess-tile-cnn-v4.onnx" download>Screenshot weights <Arrow /></a>
        </nav>
        <nav aria-label="Project resources">
          <a href={repository}>GitHub <Arrow diagonal /></a>
          <a href="https://www.advay.ca/projects/chess-tile-cnn">Project case study <Arrow diagonal /></a>
          <a href="https://www.npmjs.com/package/@advayc/chess-engine">App on npm <Arrow diagonal /></a>
          <a href="https://stockfishchess.org/">Stockfish <Arrow diagonal /></a>
        </nav>
      </div>
    </footer>
  )
}

export default function HomePage() {
  return (
    <div className={styles.landing}>
      <a className={styles.skip} href="#main">Skip to content</a>
      <Navigation />
      <main id="main">
        <div className={styles.hero}>
          <div className={styles.intro}>
            <h1>Chess analysis<br />in your browser<span>.</span></h1>
            <p>Review games from Chess.com or Lichess with Stockfish 19. Turn a screenshot or a photo of your chessboard into an editable position.</p>
            <div className={styles.actions}>
              <a className={styles.primary} href="/review">Review a game <Arrow /></a>
              <a className={styles.secondary} href="/position"><ScanIcon /> Analyze a position</a>
            </div>
          </div>
          <ScreenDrop><AsciiKnight className={styles.figure} /></ScreenDrop>
        </div>
        <section className={styles.demo} id="game-review" aria-labelledby="review-title">
          <div className={styles.sectionIntro}>
            <h2 id="review-title">Game review</h2>
            <p>Import a game or paste a PGN for a free move-by-move review. Drag the graph to explore Morphy’s queen sacrifice.</p>
          </div>
          <GameReview />
        </section>
        <section className={styles.demo} id="photos" aria-labelledby="photo-title">
          <div className={styles.photo}>
            <div className={styles.photoCopy}>
              <span>BetterTile 0.5</span>
              <h2 id="photo-title">Scan a real board</h2>
              <p>Take a photo from above, with all four corners in view. BetterTile straightens the board and reads the pieces on your device. Check the position, then explore moves with Stockfish.</p>
              <div className={styles.actions}>
                <a className={styles.primary} href="/position?mode=photo">Scan your board <Arrow /></a>
                <a className={styles.secondary} href="/position?example=photo">Try this photo</a>
              </div>
              <p className={styles.photoResult}>The model found all 88 boards in our photo test and read <strong>66 positions exactly</strong>, including orientation. Other chess sets may be harder to read. <a href={`${repository}/tree/main/docs/vision/photo`}>See the benchmark</a> · <a href="/docs/bettertile-report.pdf">Read the report (PDF)</a></p>
            </div>
            <PhotoDemo />
          </div>
        </section>
        <section className={styles.demo} id="bettertile" aria-labelledby="model-title">
          <div className={styles.sectionIntro}>
            <h2 id="model-title">Screenshot recognition</h2>
            <p>BetterTile reads chessboards from screenshots. Select a square to see the pixels the neural network uses to identify a piece.</p>
          </div>
          <BetterTile />
          <div className={styles.explainer}>
            <p>BetterTile 0.4 compares each square with the rest of the board. If a piece is hard to read, a second network checks the contrast and the reader tries slightly different crops. Confirm the position and whose turn it is, then ask Stockfish for the best move.</p>
            <div>
              <a href="/how-it-works">How the model works <Arrow /></a>
              <a href="/docs/bettertile-report.pdf">Technical report (PDF) <Arrow /></a>
            </div>
          </div>
          <ModelFilm />
        </section>
        <Questions />
      </main>
      <Footer />
    </div>
  )
}
