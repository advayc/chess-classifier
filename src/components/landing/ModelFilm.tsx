'use client'

import { useEffect, useState, type RefObject } from 'react'
import { LoopButton, LoopMedia, useVideoLoop, type Film } from '../VideoLoop'
import { Arrow } from './Marks'
import styles from './ModelFilm.module.css'

type Video = RefObject<HTMLVideoElement | null>

// Final clock readings in docs/vision/films/comparison.mp4, in shot order.
// Each six-second shot starts both clocks at 0.5 s and runs at quarter speed.
const timings = [
  [561.5, 8.8],  // busy-884
  [793.8, 9.2],  // seen-3219
  [723.1, 10.0], // seen-3567
]

function Clocks({ video }: { video: Video }) {
  const [times, setTimes] = useState(timings[0])
  useEffect(() => {
    const player = video.current!
    function update(time: number) {
      const end = timings[Math.floor(time / 6) % timings.length]
      const elapsed = Math.max(0, time % 6 - .5) * 250
      setTimes(elapsed >= end[0] ? end : [elapsed, Math.min(elapsed, end[1])])
    }
    // Use the displayed frame, including if the browser skips frames.
    if (player.requestVideoFrameCallback) {
      const paint: VideoFrameRequestCallback = (_, frame) => {
        if (player.played.length || !player.paused) update(frame.mediaTime)
        handle = player.requestVideoFrameCallback(paint)
      }
      let handle = player.requestVideoFrameCallback(paint)
      return () => player.cancelVideoFrameCallback(handle)
    }
    const tick = () => update(player.currentTime)
    player.addEventListener('timeupdate', tick)
    return () => player.removeEventListener('timeupdate', tick)
  }, [video])

  return (
    <div className={styles.clocks}>
      {['BetterTile 0.3', 'BetterTile 0.4'].map((version, i) => (
        <div key={version}>{version} <span>{times[i].toFixed(1)} ms</span></div>
      ))}
    </div>
  )
}

function Preview({ film }: { film: Film }) {
  const loop = useVideoLoop(film)
  const comparison = film === 'comparison'
  return (
    <figure className={styles.film} data-film={film}>
      {comparison ? <Clocks video={loop.video} /> : <div className={styles.title}>Screenshot to position</div>}
      <div className={styles.stage}>
        <LoopMedia loop={loop} describedBy={`${film}-description`} />
      </div>
      <div className={styles.controls}>
        {loop.failed ? <span>Preview unavailable</span> : <LoopButton loop={loop} />}
        <a href={`/runtime/bettertile-${film}.mp4`} target="_blank" rel="noopener">
          Full {film} <Arrow diagonal />
        </a>
      </div>
      <figcaption id={`${film}-description`}>
        {comparison
          ? 'The clocks replay board detection and recognition at quarter speed. With both models loaded on an Apple M3, median scan time fell from 766 ms to 9.8 ms across 6,144 grayscale screenshots.'
          : 'BetterTile marks each piece, then rebuilds the position without the arrows or cursor.'}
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
