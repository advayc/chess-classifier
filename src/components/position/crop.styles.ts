import { rules } from '../../styles/sheet'
import { token } from '../../styles/shared'

export default [
  rules({
    '.crop-editor': { minWidth: 0, marginTop: '.5rem' },

    '.crop-editor .crop-image-wrap': {
      position: 'relative',
      width: 'fit-content',
      maxWidth: '100%',
      marginInline: 'auto',
      overflow: 'hidden',
      cursor: 'crosshair',
      touchAction: 'none',
      userSelect: 'none',
      WebkitUserSelect: 'none',
      WebkitTouchCallout: 'none',
    },

    '.crop-editor #crop-image': { display: 'block', maxWidth: '100%', maxHeight: 'min(30rem, 58svh)' },

    '.crop-editor .crop-rect': {
      position: 'absolute',
      border: '2px solid white',
      outline: '1px solid #13161c',
      boxShadow: '0 0 0 100vmax rgb(5 10 20 / 66%)',
      pointerEvents: 'none',
    },

    '.crop-editor .crop-sliders': {
      display: 'grid',
      gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
      gap: 'clamp(.5rem, 2vw, 1.25rem)',
      marginTop: '1rem',
    },

    '.crop-editor .crop-sliders label': {
      display: 'grid',
      gridTemplateColumns: 'minmax(0, 1fr)',
      gap: '.35rem',
      color: token('secondary'),
      fontSize: '.875rem',
      fontWeight: 510,
    },

    '.crop-editor .crop-sliders input': {
      width: '100%',
      minWidth: 0,
      height: '2rem',
      margin: 0,
      accentColor: token('accent'),
      cursor: 'pointer',
    },

    '.crop-editor .crop-sliders input:disabled': { cursor: 'default' },

    '.crop-editor .crop-actions': {
      display: 'flex',
      justifyContent: 'flex-end',
      alignItems: 'center',
      gap: '.65rem',
      marginTop: '.875rem',
    },
  }),
]
