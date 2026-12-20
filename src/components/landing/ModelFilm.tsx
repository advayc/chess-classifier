'use client'

import { LoopButton, LoopMedia, useVideoLoop, type Film } from '../VideoLoop'
import { Arrow } from './Marks'
import styles from './ModelFilm.module.css'

function Preview({ film }: { film: Film }) {
  const loop = useVideoLoop(film)
  const comparison = film === 'comparison'
  return (
    <figure className={styles.film} data-film={film}>
      <div className={styles.title}>{comparison ? 'Three readers, four screenshots' : 'Screenshot to position'}</div>
      <div className={styles.stage}>
        <LoopMedia loop={loop} describedBy={`${film}-description`} />
      </div>
      <div className={styles.controls}>
        {loop.failed ? <span>Preview unavailable</span> : <LoopButton loop={loop} />}
        <a href={comparison ? '/runtime/bettertile-three-reader-comparison.mp4' : '/landing/complete-scan.mp4'} target="_blank" rel="noopener">
          Full {film} <Arrow diagonal />
        </a>
      </div>
      <figcaption id={`${film}-description`}>
        {comparison
          ? 'Fenshot 0.1.6, BetterTile 0.2 and BetterTile 0.4 read the same four screenshots, from a standard board to a small JPEG and dim boards. Timings replay separate Apple M3 runs at one-fifth speed.'
          : 'See the original screenshot, the piece labels appearing square by square, and the confirmed position with all 64 squares correct.'}
      </figcaption>
    </figure>
  )
}

export function ModelFilm() {
  return (
    <div className={styles.wrapper}>
      <div className={styles.films}>
        <Preview film="comparison" />
        <Preview film="scan" />
      </div>
    </div>
  )
}
