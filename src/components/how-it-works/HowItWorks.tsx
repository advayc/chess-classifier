'use client'

import 'katex/dist/katex.min.css'
import katex from 'katex'
import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { icon } from '../../icons'
import styles from './HowItWorks.module.css'

function Math({ tex, block = false }: { tex: string; block?: boolean }) {
  const html = katex.renderToString(tex, {
    throwOnError: false,
    displayMode: block,
    strict: 'ignore',
  })
  return (
    <span
      className={block ? 'how-math how-math-block' : 'how-math'}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}

// A square is 100 pixels wide on the example 800-pixel board. The reader
// moves the sampling window by half of max(1, round(board width / 200)).
const crops = [
  ['Center', 0, 0], ['Left', -2, 0], ['Right', 2, 0], ['Up', 0, -2], ['Down', 0, 2],
] as const

function SquareViews() {
  return (
    <figure className={`how-figure ${styles.crops}`}>
      <figcaption className="visually-hidden">
        The knight stays still while a red frame marks the center crop and four shifted crops.
      </figcaption>
      {crops.map(([name, x, y]) => (
        <div key={name}>
          <svg viewBox="-12 -12 124 124" aria-hidden="true">
            <rect x="-12" y="-12" width="124" height="124" fill="var(--light-square)" />
            <rect width="100" height="100" fill="var(--dark-square)" />
            <image href="/themes/pieces/classic/wn.webp" width="100" height="100" />
            <rect x={x} y={y} width="100" height="100" stroke="#fffefa" strokeWidth="5" fill="none" />
            <rect x={x} y={y} width="100" height="100" stroke="#b92d16" strokeWidth="3" fill="none" />
          </svg>
          {name}
        </div>
      ))}
    </figure>
  )
}

function useThemeSync(image: React.RefObject<HTMLImageElement | null>) {
  useEffect(() => {
    const apply = () => {
      const theme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
      const node = image.current
      if (!node) return
      const want = theme === 'light' ? '/how-it-works/bench-light.svg' : '/how-it-works/bench.svg'
      if (!node.src.endsWith(want)) node.src = want
    }
    apply()
    const observer = new MutationObserver(apply)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [image])
}

export function HowItWorks() {
  const image = useRef<HTMLImageElement>(null)
  useThemeSync(image)

  return (
    <div className="page how-page">
      <header className="page-heading">
        <div className="brand-row">
          <h1 className="page-title">How it works</h1>
          <Link className="quiet-link" href="/">
            ← Chess Engine
          </Link>
        </div>
        <button
          className="icon-button"
          type="button"
          title="Toggle theme"
          aria-label="Toggle theme"
          onClick={() => {
            const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'
            document.documentElement.dataset.theme = next
            try { localStorage.setItem('quiet-square-theme', next) } catch { /* ignore */ }
          }}
          dangerouslySetInnerHTML={{ __html: icon('moon') }}
        />
      </header>

      <article className="how-article">
        <p className="how-lede">
          BetterTile 0.4 reads a chess screenshot in your browser. It finds the board, identifies
          the pieces and flags squares to check. Each prediction combines the pixels in one
          square with clues from the rest of the board.
        </p>

        <section className="how-section">
          <h2>The inspection bench</h2>
          <p>
            The four plates represent the layers that extract features from each tile in one network.
            The small grid beside them shows where the network combines clues from all 64
            squares. Each drawer stands for one possible label, either empty or one of the
            six piece types in White or Black.
          </p>
          <div className="how-figure">
            <img
              ref={image}
              className="how-bench"
              width={720}
              height={460}
              alt="A board feeds four convolution layers. Shared board context refines the 13 label scores, and a dial marks uncertain tiles for rechecking."
              src="/how-it-works/bench.svg"
            />
          </div>
        </section>

        <section className="how-section">
          <h2>Finding the grid</h2>
          <p>
            The finder uses a grayscale copy of the screenshot. It looks for seven evenly spaced
            lines in each direction, then checks whether adjacent squares alternate between light
            and dark. If the lines are faint, it searches a range of board sizes and positions.
          </p>
          <p>
            A background worker samples a 256 × 256 grid with bilinear interpolation. That gives
            each square a 32 × 32 tile. On large boards it averages four nearby samples per
            pixel to preserve thin outlines.
          </p>
        </section>

        <section className="how-section">
          <h2>Reading one square</h2>
          <p>
            The network keeps the red, green and blue channels. For grayscale inputs it repeats
            the same value across all three. A fourth channel emphasizes contrast within the tile.
            For each pixel, let <Math tex="u" /> be its mean RGB value on a scale from 0 to 1.
            Let <Math tex="\mu" /> and <Math tex="\sigma" /> be the mean and standard deviation
            of those values across the tile.
          </p>
          <Math block tex="C=0.22\,\frac{u-\mu}{\sqrt{\sigma^2+0.0004}}" />
          <p>
            The first network has 253,670 trainable parameters. Its first convolution uses a 5 × 5
            kernel and the next three use 3 × 3 kernels. Their output channel counts are 16, 32,
            48 and 64. Each layer applies batch normalization and ReLU. The first three use
            stride 2, halving the width and height each time. The last uses stride 1.
          </p>
          <p>
            A dense layer turns the final 64 × 4 × 4 values into 128 features per square.
            A linear layer then produces 13 scores, called logits.
          </p>
        </section>

        <section className="how-section">
          <h2>What the other 63 squares add</h2>
          <p>
            A pale piece on a light square can be hard to recognize in isolation. The other
            squares show how this particular set draws its pieces and shades the board.
          </p>
          <p>
            The network reduces each tile to 40 features. For each feature it takes the mean
            and maximum over all 64 squares. It also learns four ways to weight those squares,
            each producing a weighted average of all 40 features. The network compresses these
            240 values into a shared 128-value description of the board.
          </p>
          <p>
            Each square can also look for similar examples. The network gives each tile a
            32-value query and key. It compares the query with all 64 keys and uses the
            matching scores to weight the features of those squares.
          </p>
          <p>
            The model combines both kinds of context with each tile’s features to predict a
            correction <Math tex="\Delta" /> to its original logits <Math tex="z" />. Softmax turns the
            adjusted scores into probabilities for the 13 labels.
          </p>
          <Math block tex="p=\operatorname{softmax}(z+\Delta)" />
        </section>

        <section className="how-section">
          <h2>When a square gets another look</h2>
          <p>
            If the first network gives any square a top probability below 0.985, a second
            network reads the same board. The first network contributes 60% of the final
            logits and the second contributes 40%. Softmax turns them into probabilities.
            The second network has 254,470 trainable parameters. It halves the grid after
            the third convolution with max pooling. Two extra channels measure red–green
            and blue–green contrast within each square.
          </p>
          <p>
            For squares below 0.985, the reader shifts the crop in four directions.
            It keeps the original board as context and uses the same network or pair of
            networks. On an 800-pixel board, each shift is 2 pixels.
          </p>
          <SquareViews />
          <p>
            The reader gives the center view twice the weight of each shifted view, then
            chooses the label with the highest average probability. If a shift changes the
            leading label, the reader caps that square’s confidence at 0.50. The app marks
            any square below 0.98 for review.
          </p>
        </section>

        <section className="how-section">
          <h2>Training on complete boards</h2>
          <p>
            The trainer keeps tiles from the same rendered board together. It varies the
            lighting and adds marks such as arrows, cursors and badges. Both sets of scores
            use cross-entropy with label smoothing of 0.003.
          </p>
          <p>
            Let <Math tex="a" /> be the loss for a tile alone and <Math tex="b" /> its loss
            with board context. Training averages the following loss over all tiles.
          </p>
          <Math block tex={String.raw`\begin{aligned}w &= 1+\min(b,1)\\ \ell &= 0.36a+wb\end{aligned}`} />
          <p>
            The weight <Math tex="w" /> stays fixed during backpropagation, giving difficult
            tiles up to twice the weight on the board term. The trainer selects the checkpoint
            with the fewest whole-board errors on grayscale validation images, breaking ties by
            tile errors and then by errors where all 64 scores reached 0.70. This last
            training check happens before the app’s rechecks and review prompts.
          </p>
        </section>

        <section className="how-section">
          <h2>Orientation and review</h2>
          <p>
            If White’s pawns sit higher on average than Black’s, the reader normally rotates
            the placement 180°. A separate network looks for printed ranks and files in
            9 × 9 corner patches. These labels can decide the orientation when either side
            has two pawns or fewer or the average rows are less than 1.5 squares apart.
          </p>
          <p>
            The app asks you to confirm the viewing side if the pawns and printed labels
            disagree. Without clear labels it also asks when the pawn cue is weak or when
            the kings on opposite back ranks contradict the pawns. On crowded boards,
            the distribution of pieces can help break a tie.
          </p>
          <p>
            For a reliable read, each side must have exactly one king, at most eight pawns
            and at most 16 pieces in total. No square can be flagged. Before running Stockfish,
            check the position, whose turn it is and whether each side can still castle.
          </p>
        </section>

        <section className="how-section">
          <h2>How we measure performance</h2>
          <p>
            The benchmark compares BetterTile 0.3 and 0.4 on the same rendered grayscale images
            and reports color results separately. It times board detection, sampling and classification.
            One wrong square or a missed board counts as a whole-board error.
          </p>
          <p className="how-links">
            <a href="/docs/bettertile-report.pdf">Earlier comparison with Fenshot (PDF)</a>
            {' · '}
            <a href="https://github.com/advayc/chess-classifier/tree/main/docs/vision/v4">Benchmark results</a>
            {' · '}
            <a href="https://github.com/advayc/chess-classifier/tree/main/packages/bettertile">Model and training code</a>
          </p>
        </section>
      </article>
    </div>
  )
}
