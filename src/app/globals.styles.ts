import { media, rules } from '../styles/sheet'
import { centered, divider, row, themeProperties, token } from '../styles/shared'

export default [
  rules({
    ':root': {
      colorScheme: 'light',
      fontFamily: "'Instrument Sans Variable', 'Instrument Sans', system-ui, sans-serif",
      fontSynthesis: 'none',
      WebkitFontSmoothing: 'antialiased',
      ...themeProperties,
      '--selection-text': 'white',
      '--selection-background': token('button-fill'),
      color: token('ink'),
      background: token('page'),
      accentColor: token('accent'),
    },
    ':root[data-theme=dark]': { colorScheme: 'dark' },

    '*, *::before, *::after': { boxSizing: 'border-box' },
    '[hidden]': { display: 'none !important' },
    body: { margin: 0, minWidth: '18rem', minHeight: '100vh' },
    'button, input, textarea, select': { color: 'inherit', font: 'inherit' },
    'button, summary': { cursor: 'pointer' },
    'button:disabled': { opacity: '.55', cursor: 'default' },
    'button, input, summary, a': { WebkitTapHighlightColor: 'transparent' },
    ':focus-visible': { outline: '2px solid var(--accent)', outlineOffset: '3px' },
    '::selection': { color: 'var(--selection-text)', background: 'var(--selection-background)' },
    'h1, h2, p': { margin: 0 },
    h2: { fontSize: '1rem', fontWeight: 620, lineHeight: '1.25' },
    'button svg, [data-icon] svg': { display: 'block', flex: 'none' },
    a: { color: token('accent'), textUnderlineOffset: '.2em' },
    '.visually-hidden': {
      position: 'absolute',
      width: '1px',
      height: '1px',
      overflow: 'hidden',
      clipPath: 'inset(50%)',
      whiteSpace: 'nowrap',
    },
    '.theme-toggle': {
      ...centered,
      flex: 'none',
      width: '2.5rem',
      height: '2.5rem',
      background: 'none',
      border: divider,
      borderRadius: '4px',
    },
    '.theme-toggle:hover': { color: token('accent'), background: token('paper') },

    '.page': { width: 'min(46rem, 100% - 2.25rem)', marginInline: 'auto' },
    '.article-header': { ...row, gap: 'clamp(.6rem, 2.8vw, 1.5rem)', minHeight: '4.75rem', borderBottom: divider },
    '.article-header a': { color: 'inherit', textDecoration: 'none' },
    '.article-header a:hover': { color: token('accent') },
    '.article-header a:first-child': { marginRight: 'auto' },
    '.article-header a + a': { fontSize: '.94rem', fontWeight: 530 },
    '.page-title': {
      margin: '2.5rem 0 1.25rem',
      fontSize: 'clamp(2.25rem, 4vw, 3.25rem)',
      fontWeight: 555,
      lineHeight: '1.1',
      letterSpacing: '-.048em',
    },
    '.licenses-list': { margin: 0, padding: '0 0 3rem 1.25rem', lineHeight: '1.65' },
    '.licenses-list li': { marginBlock: '1rem' },
  }),

  media('(max-width: 24rem)', {
    '.article-header a + a': { fontSize: '.8rem' },
    '.article-header': { gap: '.5rem' },
  }),

  media('(max-width: 21rem)', {
    '.page': { width: 'calc(100% - 1.5rem)' },
    '.article-header a:first-child': { fontSize: '1rem', gap: '.25rem' },
    '.article-header a:first-child svg': { width: '1.4rem', height: '1.4rem' },
    '.article-header .theme-toggle': { width: '2rem', height: '2rem' },
    '.licenses-list': { overflowWrap: 'anywhere' },
  }),

  media('(prefers-reduced-motion: reduce)', {
    '*, *::before, *::after': {
      transitionDuration: '0s !important',
      animationDuration: '0s !important',
      scrollBehavior: 'auto !important',
    },
  }),
]
