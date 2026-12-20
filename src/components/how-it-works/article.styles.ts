import { rules } from '../../styles/sheet'
import { divider, token } from '../../styles/shared'

export default [
  rules({
    '.how-page': { paddingBottom: '4rem' },
    '.how-article': { maxWidth: '46rem' },
    '.how-lede': {
      margin: '0 0 2rem',
      color: token('secondary'),
      fontSize: '1.12rem',
      lineHeight: '1.65',
      letterSpacing: '-.01em',
    },
    '.how-section': { marginTop: '2.4rem' },
    '.how-section h2': { margin: '0 0 .85rem', fontSize: '1.35rem', fontWeight: 650, letterSpacing: '-.02em' },
    '.how-section p': { margin: '0 0 1rem', color: token('secondary'), fontSize: '1.02rem', lineHeight: '1.75' },
    '.how-figure': {
      margin: '1.25rem 0 0.5rem',
      border: divider,
      borderRadius: '4px',
      overflow: 'hidden',
      background: token('paper'),
    },
    '.how-bench': { display: 'block', width: '100%', height: 'auto' },
    '.how-math': { color: token('ink') },
    '.how-math-block': {
      display: 'block',
      overflowX: 'auto',
      margin: '1.1rem 0 1.35rem',
      padding: '1rem 1.1rem',
      border: divider,
      borderRadius: '4px',
      background: token('paper'),
      textAlign: 'center',
    },
    '.how-links': { marginTop: '1.5rem !important', fontSize: '.95rem !important' },
  }),
]
