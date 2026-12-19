// Keep the two established evaluation protocols distinct. Site pages use the worker's
// resize limit and their screen-order labels. Regression images stay at native size.
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { boardTextures, pieceThemes, placementOf, randomFromSeed, renderPage } from '../../../packages/bettertile/training/site-boards.mjs'
import { makeNegativeScene, makeScene, makeStressScene, STRESS_THEMES } from '../scenes.mjs'

export const sha256 = data => createHash('sha256').update(data).digest('hex')
export const TEST_SEED = 17839
export const DEV_SEED = 9621
// First seed and board count. Each stream advances in steps of 6007, as in render-site-corpus.
const training = [
  [77031, 23000], [12000377, 8192], [240003113, 16384], [528539471, 16384],
  [810033377, 2048], // Four shaded sets in the app, outside the 70-theme primary pool.
  [1193450347, 8192], // Additional difficult-style training stream for the refinement experiment.
  [1389031183, 4096], // More examples of the app's shaded sprites.
  [2416203181, 12288], // Screenshots downscaled and re-encoded for the small-board experiment.
  [3031117609, 4096], // Compressed examples of the app's four shaded styles.
  [3537476369, 8192], // Smaller reposts, with extra coverage for low-contrast 8-bit pieces.
  [3278802594, 1024], // Independent 8-bit development diagnostic.
  [3732291229, 6144], [3966111983, 4096], // Thin outlines sampled like the app, original and compressed.
  [916273111, 2048], [88751003, 160], // Validation and additional development boards.
]

export function siteCases(devCount) {
  const base = devCount ? DEV_SEED : TEST_SEED
  const used = new Set()
  for (const [seed, n] of training) {
    for (let i = 0; i < n; i++) used.add((seed + i * 6007) >>> 0)
  }
  const cases = []
  for (const [group, offset, count] of [['seen', 0, 4096], ['busy', 2, 2048], ['separate', 1, 1536]]) {
    for (let index = 0; index < (devCount ?? count); index++) {
      const seed = (base * 100003 + index * 7919 + offset) >>> 0
      if (used.has(seed)) throw new Error(`Overlapping screenshot seed ${seed}`)
      used.add(seed)
      cases.push({ id: `${group}-${index}`, group, index, seed })
    }
  }
  return cases
}

export async function regressionCases(fixtures) {
  const truth = JSON.parse(await readFile(join(fixtures, 'testset-manifest.json')))
  const cases = Object.keys(truth).map(id => ({ id, group: 'reference' }))
  if (cases.length !== 10) throw new Error('Expected 10 reference PNGs from Fenshot c7c2255')
  cases.push({ id: 'example-gray.u8.bin', group: 'reference' })
  for (const [group, count] of [['familiar', 48], ['prior-hard', 24]]) {
    for (let index = 0; index < count; index++) cases.push({ id: `${group}-${index}`, group, index })
  }
  for (const theme of STRESS_THEMES) {
    const group = theme === 'lichess-chessboart' ? 'unseen' : 'style-regression'
    for (let index = 0; index < 24; index++) cases.push({ id: `${theme}-${index}`, group, theme, index })
  }
  cases.push({ id: 'reddit-chrome-no-board.png', group: 'no-board' })
  for (let index = 0; index < 24; index++) cases.push({ id: `negative-${index + 1}.png`, group: 'no-board', index })
  return cases
}

export function renderer(themes, fixtures) {
  const regular = pieceThemes(themes)
  const separate = pieceThemes(themes, { heldOut: true })
  const textures = boardTextures()
  if (regular.length !== 70 || separate.map(t => t.name).sort().join() !== 'lichess-chessboart,lichess-minimal-warmth,lichess-monarchy') {
    throw new Error('Expected 70 regular and three separate themes. Run fetch-themes.mjs into an empty directory.')
  }
  const render = async ({ group, seed, id, index, theme }) => {
    if (seed !== undefined) {
      const page = await renderPage(randomFromSeed(seed), {
        themes: group === 'separate' ? separate : regular, textures, busy: group === 'busy' ? true : undefined,
      })
      const orientation = page.flip ? 'black' : 'white'
      const placement = placementOf(page.labels)
      const fen = page.flip ? placementOf(page.labels.toReversed()) : placement
      return { ...page, placement, orientation, fen }
    }
    if (group === 'no-board' && index !== undefined) return makeNegativeScene(index)
    if (group === 'familiar' || group === 'prior-hard') return makeScene(index, themes, group === 'prior-hard')
    if (group === 'unseen' || group === 'style-regression') return makeStressScene(theme, index, themes)
    if (id === 'example-gray.u8.bin') {
      const meta = JSON.parse(await readFile(join(fixtures, 'example-meta.json')))
      const [x0, y0, x1, y1] = meta.corners
      const image = await readFile(join(fixtures, id))
      if (image.length !== meta.width * meta.height) throw new Error('Wrong size for grayscale fixture')
      return {
        image, bounds: { x0, y0, x1, y1 }, fen: meta.expectedFen, orientation: 'white',
        gray: { width: meta.width, height: meta.height, data: Float32Array.from(image) },
      }
    }
    const manifest = JSON.parse(await readFile(join(fixtures, 'testset-manifest.json')))
    if (!Object.hasOwn(manifest, id) && id !== 'reddit-chrome-no-board.png') throw new Error(`Unknown fixture ${id}`)
    return { ...manifest[id], image: await readFile(join(fixtures, id)) }
  }
  return { regular, separate, textures, render }
}

// Re-create the exact bytes for a replay. Never silently swap in a differently rendered image.
export async function replayImage(row, themes, fixtures) {
  const { image } = await renderer(themes, fixtures).render(row)
  if (sha256(image) !== row.sha256) throw new Error(`Source pixels changed for ${row.id}. Use the original image archive.`)
  return image
}

export async function prepare(spec, raw, rgbaToGray) {
  const { image, fen, orientation, bounds, theme, busy, jpeg, name } = raw
  const placement = orientation === 'black' ? [...fen].reverse().join('') : fen
  if (raw.placement && raw.placement !== placement) throw new Error('Inconsistent reference labels')
  const expected = fen ? { placement, orientation, fen, bounds: bounds ?? null } : null
  let gray = raw.gray
  let rgba
  let { width: sourceWidth, height: sourceHeight } = gray ?? {}
  let scale = 1
  if (!gray) {
    const decoded = sharp(image).flatten({ background: '#fff' }).toColourspace('srgb')
    const meta = await decoded.metadata()
    sourceWidth = meta.width
    sourceHeight = meta.height
    if (spec.seed !== undefined) scale = Math.min(1, 1600 / Math.max(sourceWidth, sourceHeight))
    if (scale < 1) decoded.resize(Math.round(sourceWidth * scale), Math.round(sourceHeight * scale))
    const { data, info } = await decoded.ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    // Keep the registered grayscale comparison independent of any color side
    // channel the current converter retains for the native worker.
    rgba = data
    const luminance = rgbaToGray(data, info.width, info.height)
    gray = { data: luminance.data, width: info.width, height: info.height }
  }
  const { width, height } = gray
  const crop = bounds && {
    x0: bounds.x0 * width / sourceWidth, x1: bounds.x1 * width / sourceWidth,
    y0: bounds.y0 * height / sourceHeight, y1: bounds.y1 * height / sourceHeight,
  }
  const row = {
    ...spec, name, theme, busy, jpeg, sha256: sha256(image), sourceWidth, sourceHeight, width, height, scale, expected,
  }
  return { gray, rgba, crop, row }
}
