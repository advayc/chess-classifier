'use client'

import { useDarkMode } from '../ThemeToggle'

export function Bench() {
  const dark = useDarkMode()
  return (
    <img
      className="how-bench"
      width={720}
      height={460}
      loading="lazy"
      alt="A board feeds four convolution layers. Shared board context refines the 13 label scores, and a dial marks uncertain tiles for rechecking."
      src={dark ? '/how-it-works/bench.svg' : '/how-it-works/bench-light.svg'}
    />
  )
}
