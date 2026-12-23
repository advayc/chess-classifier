'use client'

import { useEffect, useRef, useState } from 'react'

export type Film = 'comparison' | 'scan'

export function useVideoLoop(asset: Film | 'scan-small' | 'photo') {
  const video = useRef<HTMLVideoElement>(null)
  const choice = useRef<'auto' | 'play' | 'pause'>('auto')
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)
  const [nearby, setNearby] = useState(false)
  const filename = asset === 'comparison' ? 'three-reader-comparison' : asset === 'scan' ? 'complete-scan' : asset
  const source = `/landing/${filename}.mp4`

  function play(player: HTMLVideoElement) {
    if (player.getAttribute('src') !== source) player.src = source
    player.play().catch(error => {
      // Some mobile browsers require a tap even for muted video.
      if (error.name === 'NotAllowedError') choice.current = 'pause'
    })
  }

  useEffect(() => {
    if (!('IntersectionObserver' in window)) {
      setNearby(true)
      return
    }
    const player = video.current!
    const motion = matchMedia('(prefers-reduced-motion: reduce)')
    const network = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
    let near = false
    let visible = false
    function sync() {
      const auto = choice.current === 'auto' && !motion.matches && !network?.saveData
      if (document.hidden || !(auto || choice.current === 'play')) {
        player.pause()
        return
      }
      if (near && player.getAttribute('src') !== source) {
        player.preload = 'auto'
        player.src = source
      }
      if (!visible) player.pause()
      else if (player.paused) play(player)
    }
    function preferenceChanged() {
      if (choice.current === 'play') choice.current = 'auto'
      sync()
    }
    const preload = new IntersectionObserver(([entry]) => {
      near = entry.isIntersecting
      if (near) setNearby(true)
      sync()
    }, { rootMargin: '180px 0px' })
    const viewport = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      sync()
    })
    preload.observe(player)
    viewport.observe(player)
    motion.addEventListener('change', preferenceChanged)
    document.addEventListener('visibilitychange', sync)
    return () => {
      preload.disconnect()
      viewport.disconnect()
      motion.removeEventListener('change', preferenceChanged)
      document.removeEventListener('visibilitychange', sync)
      player.pause()
    }
  }, [source])

  function toggle() {
    const player = video.current!
    choice.current = player.paused ? 'play' : 'pause'
    if (player.paused) {
      // On a phone the controls can still be visible after the clip has scrolled away.
      player.scrollIntoView({ block: 'nearest' })
      play(player)
    } else player.pause()
  }

  return {
    film: asset === 'scan-small' ? 'scan' : asset,
    poster: nearby ? `/landing/${filename}.webp` : null,
    video, playing, failed, toggle,
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    onError: () => setFailed(true),
  }
}

type Loop = ReturnType<typeof useVideoLoop>

export function LoopMedia({ loop, describedBy }: { loop: Loop; describedBy?: string }) {
  const comparison = loop.film === 'comparison'
  return (
    <>
      {loop.poster && <img src={loop.poster} alt="" width={comparison ? 1280 : 560} height={comparison ? 720 : 560} />}
      <video ref={loop.video} playsInline loop muted hidden={loop.failed} preload="none" aria-describedby={describedBy}
        aria-label={comparison ? 'BetterTile scan time comparison' :
          loop.film === 'photo' ? 'Overhead photo becoming a digital chessboard' : 'BetterTile board scan'}
        onPlay={loop.onPlay} onPause={loop.onPause} onError={loop.onError} />
    </>
  )
}

export function LoopButton({ loop, iconOnly = false }: { loop: Loop; iconOnly?: boolean }) {
  const action = loop.playing ? 'Pause' : 'Play'
  return (
    <button type="button" aria-label={`${action} ${loop.film === 'photo' ? 'photo demo' : loop.film}`} onClick={loop.toggle}>
      <svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor" aria-hidden="true">
        <path d={loop.playing ? 'M4 3h4v14H4zM12 3h4v14h-4z' : 'M5 3l12 7-12 7z'} />
      </svg>
      {!iconOnly && action}
    </button>
  )
}
