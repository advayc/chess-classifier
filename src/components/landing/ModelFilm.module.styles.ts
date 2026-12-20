import { container, rules } from '../../styles/sheet'
import { fill, inlineRow, row, token } from '../../styles/shared'

export default [
  rules({
    '.wrapper': { containerType: 'inline-size', marginTop: 'clamp(2rem, 4vw, 3rem)' },

    '.films': {
      display: 'grid',
      gridTemplateColumns: 'minmax(0, 57fr) minmax(0, 28fr)',
      gap: 'clamp(2rem, 4.5cqw, 3rem)',
      paddingTop: 'clamp(1.25rem, 2.8cqw, 2rem)',
      borderTop: '1px solid var(--line)',
    },

    '.film': { margin: 0, color: token('ink') },

    '.clocks, .title': {
      marginBottom: '1.3cqw',
      fontSize: 'clamp(1rem, 1.7cqw, 1.25rem)',
      fontWeight: 560,
      lineHeight: '1.35',
      letterSpacing: '-.035em',
    },

    '.clocks': { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'calc(100% / 57)' },

    '.clocks > div, .controls': { ...row, gap: '.8rem' },

    '.clocks span': { color: 'var(--muted)', font: '500 .85em/1 var(--mono, monospace)', letterSpacing: '-.05em' },

    '.clocks div:last-child span': { color: 'var(--blue)' },

    '.stage': { position: 'relative', overflow: 'hidden', background: 'var(--surface, #fff)', aspectRatio: 1 },

    '.film[data-film=comparison] .stage': {
      aspectRatio: '57 / 28',
      // The preview keeps a 20px gap between its two 560px boards.
      maskImage:
        'linear-gradient(to right,\n    #000 calc(100% * 28 / 57), transparent 0,\n    transparent calc(100% * 29 / 57), #000 0)',
    },

    '.stage img, .stage video': { position: 'absolute', display: 'block', inset: 0, ...fill },

    '.controls': {
      justifyContent: 'space-between',
      minHeight: 'max(3rem, 4.8cqw)',
      fontSize: 'clamp(.9rem, 1.36cqw, 1rem)',
      letterSpacing: '-.018em',
      fontWeight: 530,
    },

    '.controls a, .controls button': { ...inlineRow, minHeight: '2.75rem', gap: '.4rem' },

    '.controls button': {
      background: 'transparent',
      color: token('ink'),
      border: 0,
      padding: 0,
      letterSpacing: 'inherit',
    },

    '.controls button:hover, .film .controls a': { color: 'var(--blue)' },
    '.controls > span': { color: 'var(--muted)' },
    '.stage video[hidden]': { display: 'none' },
    '.controls a:hover': { textDecoration: 'underline' },
    '.controls svg': { width: '1.12em', height: '1.12em' },

    '.film figcaption': {
      color: 'var(--muted)',
      fontSize: 'clamp(.9rem, 1.4cqw, 1.0625rem)',
      lineHeight: '1.5',
      letterSpacing: '-.012em',
      textWrap: 'pretty',
    },
  }),

  container('(max-width: 45rem)', {
    '.films': { gridTemplateColumns: '100%', gap: '2.25rem', maxWidth: '32rem', marginInline: 'auto' },
    '.clocks, .title': { marginBottom: '.875rem' },
    '.clocks > div': { alignItems: 'flex-start', flexDirection: 'column', gap: '.35rem' },
    '.film figcaption': { fontSize: '.975rem' },
  }),

  container('(max-width: 19rem)', {
    '.controls': { gap: '.25rem', fontSize: '.85rem' },
  }),
]
