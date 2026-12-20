'use client'

import { LoopButton, LoopMedia, useVideoLoop } from './VideoLoop'
import styles from './ScanLoop.module.css'

export function ScanLoop() {
  const loop = useVideoLoop('scan-small')
  return (
    <div className={styles.scan}>
      <LoopMedia loop={loop} />
      {!loop.failed && <LoopButton loop={loop} iconOnly />}
    </div>
  )
}
