'use client'

import { LoopButton, LoopMedia, useVideoLoop } from '../VideoLoop'
import styles from './Landing.module.css'

export function PhotoDemo() {
  const loop = useVideoLoop('photo')
  return (
    <figure>
      <div className={styles.photoStage}>
        <LoopMedia loop={loop} describedBy="photo-caption" />
      </div>
      <figcaption id="photo-caption">
        <span>Overhead photo to editable position</span>
        {loop.failed ? <a href="/landing/photo.mp4">Open clip</a> : <LoopButton loop={loop} />}
      </figcaption>
    </figure>
  )
}
