import { rules } from '../../styles/sheet'
import { token } from '../../styles/shared'

export default [
  rules({
    '.crops': {
      display: 'grid',
      gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
      gap: 'clamp(.25rem, 1.75vw, 1rem)',
      padding: 'clamp(.5rem, 3vw, 1.5rem)',
      marginBottom: '1.25rem',
      color: token('secondary'),
      fontSize: 'clamp(.75rem, 3.5vw, .95rem)',
      textAlign: 'center',
    },

    '.crops svg': { display: 'block', width: '100%', marginBottom: '.45rem' },
  }),
]
