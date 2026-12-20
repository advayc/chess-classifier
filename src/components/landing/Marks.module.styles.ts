import { media, rules } from '../../styles/sheet'
import { inlineRow, token } from '../../styles/shared'

export default [
  rules({
    '.wordmark': {
      ...inlineRow,
      gap: '.55rem',
      color: 'inherit',
      textDecoration: 'none',
      fontSize: '1.375rem',
      letterSpacing: '-.038em',
      lineHeight: '1.15',
      fontWeight: 650,
    },

    '.wordmark svg': { color: token('accent') },
  }),

  media('(max-width: 47rem)', {
    '.wordmark': { fontSize: '1.2rem' },
    '.wordmark svg': { width: '27px', height: '27px' },
  }),
]
