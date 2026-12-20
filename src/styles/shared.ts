import type { Declarations } from './sheet'
import { pageColor } from './theme'

export const palette = {
  page: `light-dark(${pageColor.light}, ${pageColor.dark})`,
  paper: 'light-dark(#fff, #181c24)',
  ink: 'light-dark(#13161c, #f2f5fc)',
  secondary: 'light-dark(#505969, #adb8cc)',
  border: 'light-dark(#d7dce5, #343c49)',
  accent: 'light-dark(#244dff, #92adff)',
  'accent-mist': 'light-dark(#ebefff, #202d50)',
  'button-fill': 'light-dark(#244dff, #355bfa)',
  'button-hover': 'light-dark(#123cdb, #234bea)',
  'light-square': 'light-dark(#edf1f9, #bccae0)',
  'dark-square': 'light-dark(#acbddd, #8197bb)',
  error: 'light-dark(#b12d36, #ffa3a6)',
}

export const themeProperties = Object.fromEntries(Object.entries(palette).map(([name, value]) => [`--${name}`, value]))
export const token = (name: keyof typeof palette) => `var(--${name})`
export const divider = `1px solid ${token('border')}`

export const row = { display: 'flex', alignItems: 'center' } satisfies Declarations
export const spacedRow = { ...row, justifyContent: 'space-between' } satisfies Declarations
export const inlineRow = { display: 'inline-flex', alignItems: 'center' } satisfies Declarations
export const centered = { display: 'grid', placeItems: 'center' } satisfies Declarations
export const overlay = { position: 'absolute', inset: 0 } satisfies Declarations
export const fill = { width: '100%', height: '100%' } satisfies Declarations

export const singleColumn = '(max-width: 56rem)'
export const phone = '(max-width: 42rem)'
export const narrowPhone = '(max-width: 23rem)'
export const allowMotion = '(prefers-reduced-motion: no-preference)'
