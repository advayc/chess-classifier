import { container, keyframes, media, rules } from '../../styles/sheet'
import { allowMotion } from '../../styles/shared'

export default [
  rules({
    '.knight': {
      containerType: 'inline-size',
      aspectRatio: 1,
      userSelect: 'none',
      color: 'var(--knight-ink, #13234a)',
    },

    '.knight pre': {
      margin: 0,
      paddingLeft: '2.5%',
      fontFamily: "Menlo, Consolas, 'Liberation Mono', monospace",
      fontWeight: 700,
      fontVariantLigatures: 'none',
      letterSpacing: 'normal',
      wordSpacing: 'normal',
      whiteSpace: 'pre',
      textAlign: 'left',
      textSizeAdjust: 'none',
      WebkitTextSizeAdjust: 'none',
    },
    // The glyphs are 0.6 em wide. Size the grid to the illustration's own column.
    '.full': { fontSize: 'calc(100cqw / 54)', lineHeight: 'calc(100cqw / 52)' },
    '.small': { display: 'none', fontSize: 'calc(100cqw / 43.2)', lineHeight: 'calc(100cqw / 42)' },
  }),

  container('(width < 340px)', {
    '.full': { display: 'none' },
    '.small': { display: 'block' },
  }),

  rules({
    '.knight pre > span': { display: 'block' },
    '.knight pre > span > span': { color: 'var(--knight-accent, #1f55ee)' },
  }),

  media(allowMotion, {
    ':where(div, button):focus-within > .knight pre > span': { animation: 'scan 240ms ease-out' },
  }),

  media('(hover: hover) and (prefers-reduced-motion: no-preference)', {
    ':where(div, button):hover > .knight pre > span, .knight:hover pre > span': { animation: 'scan 240ms ease-out' },
  }),

  keyframes('scan', {
    '25%': { color: 'var(--knight-accent, #1f55ee)' },
  }),
]
