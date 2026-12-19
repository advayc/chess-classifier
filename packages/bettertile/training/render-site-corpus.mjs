// Writes grouped CNN training tiles cut from site-style boards (see site-boards.mjs).
// Usage: node packages/bettertile/training/render-site-corpus.mjs <out dir> <lichess themes dir> [boards]
import { mkdir, open, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { extractTiles, LABELS, smoothTiles } from '../board.js'
import { rgbaToGray } from '../detect.js'
import { boardTextures, pieceThemes, randomFromSeed, renderBoard } from './site-boards.mjs'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    seed: { type: 'string', default: '77031' },
    busy: { type: 'string', default: '0.3' },
    focus: { type: 'string', default: '0' },
    rgb: { type: 'boolean', default: false },
    raised: { type: 'boolean', default: false },
    transcode: { type: 'boolean', default: false },
    repost: { type: 'boolean', default: false },
    smooth: { type: 'boolean', default: false },
    'focus-themes': {
      type: 'string',
      default: 'xkcd,celtic,kiwen-suwi,shapes,horsey,firi,shahi-ivory-brown',
    },
  },
})
const [destination, lichessRoot, count = '6000'] = positionals
if (!destination || !lichessRoot) throw new Error('Usage: render-site-corpus.mjs <out dir> <lichess themes dir> [boards]')
if (values.repost && !values.transcode) throw new Error('--repost requires --transcode')
const total = Number(count), seed = Number(values.seed)
const busyRate = Number(values.busy), focusRate = Number(values.focus)
if (!Number.isSafeInteger(total) || total < 1 || !Number.isSafeInteger(seed) ||
    ![busyRate, focusRate].every(n => n >= 0 && n <= 1)) throw new Error('Invalid count, seed or sampling rate')
const themes = pieceThemes(lichessRoot, { raised: values.raised })
if (!themes.length) throw new Error('No complete piece themes in this pool')
const textures = boardTextures()
// Preserve the original Lichess shorthand, but allow local sets such as 8_bit.
const focusNames = values['focus-themes'].split(',').map(name =>
  themes.some(theme => theme.name === 'lichess-' + name) ? 'lichess-' + name : name)
const focus = themes.filter(({ name }) => focusNames.includes(name))
if (focusRate && focus.length !== focusNames.length) throw new Error('Missing focus themes. Run fetch-themes.mjs first.')

async function sample(index) {
  const random = randomFromSeed(seed + index * 6007)
  const sourceSide = Math.round(176 + random() * 860)
  const board = await renderBoard(random, {
    themes: random() < focusRate ? focus : themes, textures, side: sourceSide, busy: random() < busyRate,
  })
  // Shrinking an already drawn board changes its outlines differently from
  // rendering a small board directly. Simulate shared, compressed screenshots.
  let side = sourceSide, buffer = board.image
  let left = 0, top = 0, fromJpeg = false
  const jpeg = random() < (values.transcode ? 0.7 : 0.35)
  if (values.transcode) {
    const cap = random() < 0.58 ? 128 + random() * 133 : 260 + random() * 270
    side = Math.min(sourceSide, Math.round(cap))
    if (values.repost && random() < 0.5) {
      fromJpeg = true
      buffer = await sharp(buffer).jpeg({ quality: 58 + Math.floor(random() * 37) }).toBuffer()
    }
    const scaled = sharp(buffer).resize(side, side)
    if (random() < 0.25) scaled.blur(0.35 + 0.4 * random())
    if (random() < 0.22) scaled.linear(0.55 + random() * 0.38, Math.round(10 + 40 * random()))
    if (values.repost) {
      // A page's board rarely starts on a codec block boundary. Move it
      // before the lossy pass and restore the exact origin when sampling.
      left = 1 + Math.floor(random() * 16)
      top = 1 + Math.floor(random() * 16)
      const shade = Math.floor(random() * 256)
      scaled.extend({ left, top, right: 17 - left, bottom: 17 - top, background: { r: shade, g: shade, b: shade } })
    }
    const quality = 43 + Math.floor(random() * 44)
    buffer = jpeg ? await scaled.jpeg({ quality }).toBuffer()
      : await scaled.webp({ quality, effort: 1 }).toBuffer()
  } else if (jpeg) {
    buffer = await sharp(buffer).jpeg({ quality: 42 + Math.floor(random() * 53) }).toBuffer()
  }
  const shade = Math.floor(random() * 255)
  const pad = Math.ceil(side / 80) + 2
  const { data, info } = await sharp(buffer)
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: { r: shade, g: shade, b: shade } })
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const gray = rgbaToGray(data, info.width, info.height)
  // The board finder lands within a few pixels; train on that error, mostly small.
  const square = side / 8
  const err = random() < 0.6 ? 0.01 : 0.07
  const jitter = () => (random() - 0.5) * 2 * square * err
  const bounds = {
    x0: pad + left + jitter(), y0: pad + top + jitter(),
    x1: pad + left + side + jitter(), y1: pad + top + side + jitter(),
  }
  // Match the app's antialiasing on selected streams while keeping the
  // original single-sample inputs for direct crops and earlier runs.
  const tiles = values.smooth ? smoothTiles(gray, bounds) : extractTiles(gray, bounds)
  const pixels = Buffer.alloc(tiles.length)
  for (let i = 0; i < tiles.length; i++) pixels[i] = Math.max(0, Math.min(255, Math.round(tiles[i] * 255)))
  let rgb
  if (values.rgb && values.smooth) {
    const colors = smoothTiles(gray, bounds, undefined, true)
    rgb = Buffer.alloc(colors.length)
    for (let i = 0; i < colors.length; i++) rgb[i] = Math.round(colors[i] * 255)
  } else if (values.rgb) {
    rgb = Buffer.alloc(3 * tiles.length)
    const channel = new Uint8Array(info.width * info.height)
    for (let c = 0; c < 3; c++) {
      for (let i = 0; i < channel.length; i++) channel[i] = data[i * 4 + c]
      const plane = extractTiles({ data: channel, width: info.width, height: info.height }, bounds)
      for (let i = 0; i < plane.length; i++) rgb[i * 3 + c] = Math.round(plane[i] * 255)
    }
  }
  // extractTiles writes tile t from screen row 7 - floor(t / 8).
  const labels = Buffer.alloc(64)
  for (let t = 0; t < 64; t++) labels[t] = LABELS.indexOf(board.labels[(7 - Math.floor(t / 8)) * 8 + t % 8])
  return {
    pixels, labels, rgb, theme: board.theme, busy: board.busy, flip: board.flip,
    coordinates: board.coordinates, side, jpeg, ...(values.transcode ? { sourceSide } : {}),
    ...(values.repost ? { left, top, fromJpeg } : {}),
  }
}

// Write bounded batches in seed order, independently of libvips completion order.
await mkdir(destination, { recursive: true })
// A manifest certifies a complete shard. Never leave one attached to a
// partially rewritten dataset, or retain colors from an earlier run.
await rm(join(destination, 'site.json'), { force: true })
if (!values.rgb) await rm(join(destination, 'site-rgb.u8'), { force: true })
const pixels = await open(join(destination, 'site-tiles.u8'), 'w')
const labels = await open(join(destination, 'site-labels.u8'), 'w')
const colors = values.rgb && await open(join(destination, 'site-rgb.u8'), 'w')
const boards = []
try {
  for (let start = 0; start < total; start += 8) {
    const batch = await Promise.all(Array.from({ length: Math.min(8, total - start) }, (_, i) => sample(start + i)))
    await pixels.writeFile(Buffer.concat(batch.map(board => board.pixels)))
    await labels.writeFile(Buffer.concat(batch.map(board => board.labels)))
    if (colors) await colors.writeFile(Buffer.concat(batch.map(board => board.rgb)))
    for (const { pixels, labels, rgb, ...metadata } of batch) boards.push(metadata)
    if (boards.length % 256 === 0) console.error(`${boards.length}/${total}`)
  }
} finally {
  await Promise.all([pixels.close(), labels.close(), colors && colors.close()])
}
await writeFile(join(destination, 'site.json'), JSON.stringify({
  seed, busyRate, focusRate, focusNames, rgb: values.rgb, raised: values.raised, transcode: values.transcode,
  ...(values.repost ? { repost: true } : {}), ...(values.smooth ? { smooth: true } : {}), boards,
}) + '\n')
console.error(`Wrote ${total} boards to ${destination}`)
