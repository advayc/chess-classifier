'use client'

import 'katex/dist/katex.min.css'
import katex from 'katex'
import Link from 'next/link'
import { useEffect, useRef } from 'react'
import { icon } from '../../icons'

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

function useThemeSync(frame: React.RefObject<HTMLIFrameElement | null>) {
  useEffect(() => {
    const apply = () => {
      const theme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
      const node = frame.current
      if (!node) return
      const want = theme === 'light' ? '/how-it-works/bench-light.html' : '/how-it-works/bench.html'
      if (!node.src.endsWith(want)) node.src = want
    }
    apply()
    const observer = new MutationObserver(apply)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  }, [frame])
}

export function HowItWorks() {
  const frame = useRef<HTMLIFrameElement>(null)
  useThemeSync(frame)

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
          BetterTile turns a chess screenshot into a 64-square placement. Fenshot finds the board.
          The worker samples each square into a grayscale tile, runs one convolutional network on the
          whole batch, then draws a translucent red box on every occupied square.
        </p>

        <section className="how-section">
          <h2>The inspection bench</h2>
          <p>
            The figure below is the same pipeline as a physical machine: a board stage, a gantry that
            visits each well, a stack of etched filter plates for the convolutions, a dial for the
            running score, and thirteen drawers for the softmax classes.
          </p>
          <div className="how-figure">
            <iframe
              ref={frame}
              className="how-bench"
              title="BetterTile inspection bench"
              src="/how-it-works/bench.html"
            />
          </div>
        </section>

        <section className="how-section">
          <h2>From pixels to tiles</h2>
          <p>
            After Fenshot proposes axis-aligned bounds
            {' '}
            <Math tex="(x_0,y_0,x_1,y_1)" />
            , the worker bilinearly samples a
            {' '}
            <Math tex="256\times 256" />
            {' '}
            luminance grid and cuts it into 64 tiles of
            {' '}
            <Math tex="32\times 32" />
            {' '}
            with values in
            {' '}
            <Math tex="[0,1]" />
            . Tile
            {' '}
            <Math tex="(r,c)" />
            {' '}
            occupies the block
          </p>
          <Math
            block
            tex="T_{r,c}(i,j)=L\!\left(x_0+\frac{(32c+i+\tfrac12)(x_1-x_0)}{256},\; y_0+\frac{(32r+j+\tfrac12)(y_1-y_0)}{256}\right)."
          />
        </section>

        <section className="how-section">
          <h2>The convolutional stack</h2>
          <p>
            One forward pass scores every tile. A stride-2 convolution with a
            {' '}
            <Math tex="5\times 5" />
            {' '}
            kernel produces 16 maps at
            {' '}
            <Math tex="16\times 16" />
            . Three
            {' '}
            <Math tex="3\times 3" />
            {' '}
            convolutions then widen the channels to 24, 40, and 56. Batch normalization and a ReLU
            follow each convolution. Max pooling after the second and third convolutions shrinks the
            grid to
            {' '}
            <Math tex="8\times 8" />
            {' '}
            and then
            {' '}
            <Math tex="4\times 4" />
            :
          </p>
          <Math
            block
            tex="h_{\ell+1}=\operatorname{ReLU}\!\big(\operatorname{BN}(W_\ell * h_\ell + b_\ell)\big),\qquad h_{\ell+1}\leftarrow \operatorname{MaxPool}_{2\times 2}(h_{\ell+1})."
          />
          <p>
            The final
            {' '}
            <Math tex="56\times 4\times 4 = 896" />
            {' '}
            activations feed a dense layer of 48 units, then 13 logits. Softmax turns those logits into
            class probabilities over empty and the twelve piece symbols
            {' '}
            <Math tex="\{K,Q,R,B,N,P,k,q,r,b,n,p\}" />
            :
          </p>
          <Math
            block
            tex="p_k=\frac{e^{z_k}}{\sum_{j=1}^{13} e^{z_j}},\qquad \hat y=\arg\max_k p_k."
          />
        </section>

        <section className="how-section">
          <h2>Training objective</h2>
          <p>
            Training uses cross-entropy with label smoothing
            {' '}
            <Math tex="\varepsilon=0.02" />
            {' '}
            on rendered sprites. For a one-hot target
            {' '}
            <Math tex="y" />
            {' '}
            the smoothed distribution is
          </p>
          <Math
            block
            tex="y'_k=(1-\varepsilon)\,y_k+\frac{\varepsilon}{13},"
          />
          <p>
            and the loss on a batch of tiles is
            {' '}
            <Math tex="-\sum_k y'_k\log p_k" />
            . Themes, crops, lighting, and facing are randomized so the filters learn piece shape
            rather than a single sprite sheet.
          </p>
        </section>

        <section className="how-section">
          <h2>Orientation and review</h2>
          <p>
            Softmax scores are not a guarantee. Squares with
            {' '}
            <Math tex={"\\max_k p_k < 0.7"} />
            {' '}
            are marked uncertain. The worker flips the placement when the kings make Black-at-bottom
            more plausible, then hands the board to you before Stockfish runs. On 155 labeled boards,
            BetterTile 0.2.0 matched 145 exactly and was 2.84× faster than Fenshot on the median paired
            warm scan.
          </p>
          <p className="how-links">
            <a href="/docs/bettertile-report.pdf">LaTeX report (PDF)</a>
            {' · '}
            <a href="https://github.com/advayc/chess-classifier/tree/feat/chess-tile-cnn/docs/vision">Benchmark notes</a>
            {' · '}
            <a href="https://github.com/advayc/chess-classifier/releases/download/chess-tile-cnn-v0.2.0/advayc-bettertile-0.2.0.tgz">@advayc/bettertile</a>
          </p>
        </section>
      </article>
    </div>
  )
}
