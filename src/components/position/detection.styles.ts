import { container, rules } from '../../styles/sheet'
import { divider, row, token } from '../../styles/shared'

export default [
  rules({
    '.detection': {
      width: '100%',
      containerType: 'inline-size',
      borderTop: divider,
      marginTop: '.75rem',
      scrollMarginTop: '1rem',
    },

    '.detection summary, .detection-toolbar': { ...row, gap: '.5rem .75rem' },

    '.detection summary': {
      minHeight: '3rem',
      paddingBlock: '.5rem',
      listStyle: 'none',
      fontSize: '.95rem',
      fontWeight: 600,
      letterSpacing: '-.02em',
    },

    '.detection summary::-webkit-details-marker': { display: 'none' },
    '.detection summary svg': { flex: 'none', color: token('secondary') },
    '.detection[open] summary svg': { transform: 'rotate(180deg)' },
    '.detection-count': {
      marginLeft: 'auto',
      color: token('secondary'),
      fontSize: '.825rem',
      fontWeight: 500,
      textAlign: 'right',
    },

    '.detection-toolbar': { justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: '.875rem' },

    '.detection-toolbar p, .detection-readout': {
      color: token('secondary'),
      fontSize: '.875rem',
      lineHeight: '1.45',
      letterSpacing: '-.01em',
    },

    '.detection-toolbar p': { flex: '1 1 14rem' },
    '.detection-readout': { marginTop: '.75rem', fontVariantNumeric: 'tabular-nums' },

    '.detection-image': {
      display: 'block',
      width: '100%',
      height: 'auto',
      maxHeight: 'max(100cqw, 70svh)',
      background: token('paper'),
      border: divider,
      userSelect: 'none',
    },
    // The scan sits on the user's original pixels in either theme.
    '.detection-outline, .detection-square': { stroke: '#c52628', vectorEffect: 'non-scaling-stroke' },

    '.detection-outline': { fill: 'none', strokeWidth: 2 },
    '.detection-box': { cursor: 'pointer' },
    '.detection-halo': { fill: 'none', stroke: 'white', strokeWidth: 5, vectorEffect: 'non-scaling-stroke' },
    '.detection-square': { fill: '#c5262817', strokeWidth: '1.5' },
    '.uncertain-box .detection-square': { strokeDasharray: '4 2' },
    '.detection-tag': { fill: '#ae1721' },
    '.detection-label': { fill: 'white', fontWeight: 680 },
    '.detection-box:hover .detection-square': { fill: '#c5262838', strokeWidth: 2 },
    '.detection-box[aria-selected=true] .detection-square': { stroke: '#244dff', strokeWidth: 3, fill: '#244dff24' },
    '.detection-box[aria-selected=true] .detection-tag': { fill: '#244dff' },
  }),

  container('(width < 22rem)', {
    '.detection summary': { display: 'grid', gridTemplateColumns: '1fr auto', rowGap: '.2rem' },
    '.detection summary svg': { gridArea: '1 / 2' },
    '.detection-count': { gridColumn: '1 / -1', marginLeft: 0, textAlign: 'left' },
  }),
]
