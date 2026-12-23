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

    '.corner-pad': {
      marginTop: '.75rem',
      padding: '1.625rem',
      borderRadius: '4px',
      background: '#1c2433',
    },
    '.corner-stage': {
      position: 'relative',
      marginInline: 'auto',
      userSelect: 'none',
      WebkitUserSelect: 'none',
      WebkitTouchCallout: 'none',
    },
    '.corner-stage #crop-image': { position: 'absolute', pointerEvents: 'none', maxHeight: 'none' },
    '.corner-stage svg': { position: 'absolute', inset: 0, width: '100%', height: '100%', fill: 'none', pointerEvents: 'none' },
    '.corner-stage svg > *': { vectorEffect: 'non-scaling-stroke', filter: 'drop-shadow(0 0 1px #111b30)' },
    '.corner-handle': {
      display: 'grid',
      placeItems: 'center',
      position: 'absolute',
      width: '2.75rem',
      height: '2.75rem',
      transform: 'translate(-50%, -50%)',
      padding: 0,
      border: 0,
      borderRadius: '50%',
      background: 'transparent',
      color: 'white',
      cursor: 'grab',
      touchAction: 'none',
    },
    '.corner-handle::before': {
      content: "''",
      width: '.85rem',
      height: '.85rem',
      background: '#244dff88',
      border: '2px solid white',
      boxShadow: '0 0 0 2px #244dff',
      borderRadius: '50%',
    },
    '.corner-handle:active': { cursor: 'grabbing' },
    '.corner-handle:focus-visible': { outline: '2px solid white' },
    '.corner-handle span': {
      position: 'absolute',
      fontSize: '.75rem',
      fontWeight: 650,
      lineHeight: '1rem',
      paddingInline: '.2rem',
      background: '#17243d',
      borderRadius: '2px',
      pointerEvents: 'none',
    },
    '.corner-tools, .corner-tools label': { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '.25rem .75rem' },
    '.corner-tools': { marginTop: '.5rem', fontSize: '.875rem' },
    '.corner-tools label': { flex: '1 1 10rem' },
    '.corner-tools input': { minWidth: '4rem', width: '4rem', flex: 1, height: '2rem', margin: 0, accentColor: token('accent') },
    '.corner-tools button': { fontSize: 'inherit' },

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
