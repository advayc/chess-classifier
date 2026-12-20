import { container, media, rules } from '../../styles/sheet'
import { allowMotion, centered, fill, overlay, row, spacedRow, token } from '../../styles/shared'

export default [
  rules({
    '.wrapper': { containerType: 'inline-size' },

    '.replay': {
      '--pad': 'clamp(1.125rem, 3.5cqw, 3rem)',
      margin: 0,
      display: 'grid',
      gridTemplateColumns: '46% minmax(0, 1fr)',
      gridTemplateAreas: "'board heading' 'board annotation' 'board evaluation' 'board moves'",
      gridTemplateRows: 'auto 1fr auto auto',
      border: '1px solid var(--line)',
      background: 'var(--surface)',
      color: token('ink'),
    },

    '.heading': {
      gridArea: 'heading',
      display: 'grid',
      gridTemplateColumns: '1fr auto',
      gap: '.3rem .5rem',
      alignItems: 'center',
      padding: '2.35cqw var(--pad)',
      borderBottom: '1px solid var(--line)',
      lineHeight: '1.3',
    },
    '.heading strong': { fontSize: 'clamp(1.125rem, 2cqw, 1.6rem)', fontWeight: 590, letterSpacing: '-.04em' },
    '.heading span': { gridColumn: '1 / -1', color: 'var(--muted)', fontSize: 'clamp(.825rem, 1.34cqw, 1rem)' },
    '.replay .heading a': {
      ...row,
      gap: '.4em',
      color: 'var(--blue)',
      fontWeight: 540,
      fontSize: 'clamp(.825rem, 1.35cqw, 1rem)',
      textDecoration: 'none',
      paddingBlock: '.65rem',
      marginBlock: '-.65rem',
    },
    '.heading a:hover': { textDecoration: 'underline' },
    '.heading a svg': { width: '1.15em', height: '1.15em' },

    '.board': {
      gridArea: 'board',
      alignSelf: 'center',
      position: 'relative',
      display: 'grid',
      gridTemplate: 'repeat(8, 1fr) / repeat(8, 1fr)',
      aspectRatio: 1,
      width: '100%',
      containerType: 'inline-size',
      userSelect: 'none',
    },
    '.board > div': {
      position: 'relative',
      padding: '.55cqw',
      font: '550 clamp(.5rem, 2.15cqw, .8rem)/1 var(--mono)',
      background: token('dark-square'),
      color: 'var(--dark-coordinate)',
    },
    '.board [data-light=true]': { background: token('light-square'), color: 'var(--light-coordinate)' },
    '.board .highlight': { background: '#829cff', color: '#172d82' },
    '.board span': { position: 'absolute', right: '.55cqw', bottom: '.5cqw' },
    '.board img, .board svg': { ...overlay, ...fill },
    '.board svg': { fill: 'light-dark(#183aca, #1334bf)', zIndex: 1 },
    '.board img': { width: '12.5%', height: '12.5%', padding: '.35cqw' },
  }),

  media(allowMotion, {
    '.board img': { transition: 'transform .2s cubic-bezier(.25,.8,.3,1)' },
  }),

  rules({
    '.annotation': {
      gridArea: 'annotation',
      padding: '1.5cqw var(--pad)',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'center',
      gap: '.6rem',
    },
    '.annotation > div': { ...row, gap: '1rem' },
    '.annotation strong': { font: '500 clamp(1.4rem, 2.65cqw, 2.2rem)/1.15 var(--mono)', letterSpacing: '-.055em' },
    '.annotation span': { color: 'var(--blue)', fontSize: 'clamp(.94rem, 1.65cqw, 1.25rem)', fontWeight: 550 },
    '.annotation p': {
      color: 'var(--muted)',
      margin: 0,
      fontSize: 'clamp(.94rem, 1.55cqw, 1.175rem)',
      lineHeight: '1.47',
      textWrap: 'pretty',
    },

    '.evaluation': { gridArea: 'evaluation', padding: '.4rem var(--pad) 2.5cqw' },
    '.legend': {
      ...spacedRow,
      marginBottom: '.8rem',
      color: 'var(--muted)',
      fontSize: 'clamp(.8rem, 1.32cqw, 1rem)',
    },
    '.legend strong': { color: 'var(--blue)', fontWeight: 550, marginLeft: '.32em' },
    '.graph': {
      position: 'relative',
      height: 'clamp(4rem, 9.5cqw, 8rem)',
      background:
        'repeating-linear-gradient(to right, light-dark(#e8ebf1, #303846) 0 1px, transparent 1px 12.5%),\n    linear-gradient(light-dark(#f7f8fb, #222936) 50%, light-dark(#ebeff6, #131820) 50%)',
      color: 'var(--blue)',
    },
    '.graph svg': { display: 'block', ...fill },
    '.cursor': { position: 'absolute', insetBlock: 0, width: '1px', background: 'currentColor' },
    '.cursor span': {
      position: 'absolute',
      width: '.8rem',
      height: '.8rem',
      transform: 'translate(-50%, -50%)',
      borderRadius: '50%',
      border: '2px solid var(--surface)',
      background: 'currentColor',
    },
    '.graph input': { ...overlay, margin: 0, ...fill, cursor: 'ew-resize', opacity: 0, appearance: 'none' },
    '.graph input::-webkit-slider-thumb': { appearance: 'none', width: '1px' },
    '.graph input::-moz-range-thumb': { width: '1px' },
    '.graph:has(input:focus-visible)': { outline: '2px solid var(--blue)', outlineOffset: '4px' },
    '.graph:hover .cursor span': { width: '1rem', height: '1rem' },

    '.moves': {
      gridArea: 'moves',
      display: 'grid',
      gridTemplateColumns: '.9fr repeat(5, 1fr) .9fr',
      borderTop: '1px solid var(--line)',
    },
    '.moves button': {
      ...centered,
      minWidth: 0,
      minHeight: 'clamp(3rem, 5.6cqw, 4.4rem)',
      padding: 0,
      border: 'none',
      background: 'transparent',
      color: 'inherit',
      font: '500 clamp(.85rem, 1.4cqw, 1.05rem)/1 var(--mono)',
      letterSpacing: '-.035em',
    },
    '.moves button:first-child': { borderRight: '1px solid var(--line)' },
    '.moves button:first-child svg': { transform: 'rotate(180deg)' },
    '.moves button:last-child': { borderLeft: '1px solid var(--line)' },
    '.moves button:enabled:not([aria-pressed=true]):hover': {
      background: token('accent-mist'),
      color: 'var(--blue)',
    },
    '.moves button[aria-pressed=true]': { color: '#fff', background: token('button-fill') },
    '.replay .moves button:focus-visible': { outline: '2px solid currentColor', outlineOffset: '-4px' },
  }),

  container('(48rem < width < 54rem)', {
    '.heading': { paddingBlock: '1.75cqw' },
    '.graph': { height: '8.25cqw' },
    '.legend': { marginBottom: '.55rem' },
  }),

  container('(max-width: 48rem)', {
    '.replay': {
      gridTemplateColumns: '100%',
      gridTemplateRows: 'auto',
      gridTemplateAreas: "'heading' 'board' 'moves' 'annotation' 'evaluation'",
      maxWidth: '32rem',
      marginInline: 'auto',
    },
    '.heading': { padding: '1.2rem var(--pad)' },
    '.moves': { borderBottom: '1px solid var(--line)' },
    '.moves button': { fontSize: 'clamp(.7rem, 3.9cqw, .95rem)' },
    '.annotation': { paddingBlock: '1.35rem 1rem', minHeight: '9rem', justifyContent: 'start' },
    '.evaluation': { paddingBottom: '1.3rem' },
    '.graph': { height: '5rem' },
  }),

  container('(max-width: 21rem)', {
    '.replay': { '--pad': '.8rem' },
    '.heading strong': { fontSize: '1rem' },
    '.replay .heading a, .legend': { fontSize: '.77rem' },
    '.heading span': { fontSize: '.75rem' },
  }),
]
