import { rules } from '../styles/sheet'
import { centered, fill, overlay, token } from '../styles/shared'

export default [
  rules({
    '.scan': {
      position: 'relative',
      zIndex: 1,
      width: '100%',
      aspectRatio: 1,
      pointerEvents: 'none',
      background: token('paper'),
    },

    '.scan img, .scan video': { ...overlay, display: 'block', ...fill, userSelect: 'none' },

    '.scan video[hidden]': { display: 'none' },

    '.scan button': {
      position: 'absolute',
      bottom: '.25rem',
      right: '.25rem',
      ...centered,
      width: '1.75rem',
      height: '1.75rem',
      padding: 0,
      color: 'white',
      border: '1px solid #ffffffa6',
      borderRadius: 0,
      background: '#101319eb',
      pointerEvents: 'auto',
    },

    '.scan button:hover': { background: token('button-fill') },
    '.scan button:focus-visible': { outlineColor: 'white', outlineOffset: '-4px' },
    '.scan svg': { width: '1rem', height: '1rem' },
  }),
]
