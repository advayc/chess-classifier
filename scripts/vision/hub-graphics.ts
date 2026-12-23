// Draw the model card from real reader outputs and the paired evaluation archive.
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import sharp, { type OverlayOptions, type Sharp } from 'sharp'
import { createTileClassifier, readPhoto, readRegion, rgbaToGray, type PhotoImage } from '@advayc/bettertile'
import { smoothTiles } from '../../packages/bettertile/board.js'
import reader from '../../packages/bettertile/package.json'
import { photoBoard } from '../landing/photo-board'
import photos from '../../docs/vision/photo/v51/summary.json'
import screenshot from '../../docs/vision/v4/measurements.json'

const blue = '#244dff', ink = '#14171d', paper = '#f7f8fa'
const svg = (w: number, h: number, body: string) => Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" font-family="Arial, sans-serif">${body}</svg>`)
const text = (x: number, y: number, label: string, size = 32, color = ink, anchor = 'middle', weight = 600) =>
  `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}">${label}</text>`
const layer = (input: Buffer, left: number, top: number) => ({ input, left, top })
const board = async (placement: string, side: number) => (await photoBoard(placement, side)).png().toBuffer()
const pixels = (image: PhotoImage) => sharp(Buffer.from(image.rgba),
  { raw: { width: image.width, height: image.height, channels: 4 } })
const tile = (samples: Float32Array, index: number, size: number) => {
  const rgb = samples.subarray(index * 3072, (index + 1) * 3072)
  return sharp(Buffer.from(rgb.map(value => Math.round(value * 255))), { raw: { width: 32, height: 32, channels: 3 } })
    .resize(size, size, { kernel: 'nearest' }).png().toBuffer()
}

async function decode(file: string) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return rgbaToGray(data, info.width, info.height)
}

async function triptych(file: string, labels: string[], images: Buffer[], reference = false) {
  const background = svg(1200, 450, `<rect width="1200" height="450" fill="${paper}"/>
    ${labels.map((label, i) => text(192 + i * 408, 418, label)).join('')}
    <path d="M375 192h42l-15 -15m15 15l-15 15${reference ? '' : 'M783 192h42l-15 -15m15 15l-15 15'}"
      fill="none" stroke="${blue}" stroke-width="5" stroke-linejoin="round"/>
    ${reference ? '<path d="M804 24V427" stroke="#aab7ce" stroke-width="3" stroke-dasharray="8 8"/>' : ''}`)
  await sharp(background).composite(images.map((image, i) => layer(image, 24 + i * 408, 24)))
    .png({ palette: true, colours: 256, dither: 0 }).toFile(file)
}

async function recheck(file: string, batches: Float32Array[], score: number) {
  const [views, shifts] = batches
  assert.equal(views.length, 4 * 64 * 3072)
  assert.equal(shifts.length, 25 * 3072)
  const rotations: OverlayOptions[] = [], crops: OverlayOptions[] = []
  for (let i = 0; i < 4; i++) rotations.push(layer(await tile(views, i * 64 + 58, 160), i % 2 * 168 + 4, (i >> 1) * 168 + 4))
  for (let i = 0; i < 25; i++) crops.push(layer(await tile(shifts, i, 64), i % 5 * 68, Math.floor(i / 5) * 68))
  const grid = (items: OverlayOptions[]) => sharp(svg(336, 336, '')).composite(items).png().toBuffer()
  const bishop = await sharp('public/themes/pieces/classic/bb.webp').resize(190).png().toBuffer()
  const result = await sharp(svg(336, 336, text(168, 291, score.toFixed(3), 60, blue)))
    .composite([layer(bishop, 73, 26)]).png().toBuffer()
  await triptych(file, ['4 rotations', '25 shifted crops', 'Black bishop on c8'], [await grid(rotations), await grid(crops), result])
}

async function chart(file: string) {
  const baseline = JSON.parse(gunzipSync(await readFile('docs/vision/photo/v51/baseline.json.gz')).toString()).summary
  const rows = { clean: 'Original', light: 'Light compression', mild: 'Moderate blur + JPEG', severe: 'Severe blur + JPEG',
    rotation: 'Rotated', combined: 'Rotated + degraded', perspective: 'Simulated tilt' } as const
  const total = photos.summary.clean.images
  const point = (n: number) => 400 + 516 * n / total
  const height = 160 + Object.keys(rows).length * 65
  const body = Object.keys(rows).map((key, i) => {
    const group = key as keyof typeof rows
    const prior = baseline[group], current = photos.summary[group]
    assert.equal(prior.images, total)
    assert.equal(current.images, total)
    const y = 142 + i * 65
    return text(40, y + 10, rows[group], 30, ink, 'start', 500) + `
      <path d="M400 ${y}H916" stroke="#dbe2ee" stroke-width="3"/>
      <path d="M${point(prior.exact)} ${y}H${point(current.exact)}" stroke="#8ea6fb" stroke-width="8"/>
      <circle cx="${point(prior.exact)}" cy="${y}" r="10" fill="#64748b"/>
      <circle cx="${point(current.exact)}" cy="${y}" r="12" fill="${blue}"/>` +
      text(1000, y + 11, String(prior.exact), 33, '#53617c') + text(1112, y + 11, String(current.exact), 33, blue)
  }).join('')
  const graphic = svg(1200, height, `<rect width="1200" height="100%" fill="${paper}"/>` +
    text(40, 66, 'Exact positions out of ' + total, 40, ink, 'start', 700) +
    text(1000, 65, '0.5', 32, '#53617c') + text(1112, 65, '0.5.1', 32, blue) +
    '<path d="M40 92H1160" stroke="#c8d3e7" stroke-width="2"/>' + body)
  await sharp(graphic).png().toFile(file)
}

export async function drawHubGraphics(root: string, placement: string) {
  const media = (name: string) => join(root, 'media', name)
  const example = (name: string) => join(root, 'examples', name)
  await mkdir(join(root, 'media'), { recursive: true })
  const photo = await createTileClassifier(await readFile(join(root, reader.exports['./photo-model'])))
  const shot = await createTileClassifier(await readFile(join(root, reader.exports['./model'])))
  try {
    const batches: Float32Array[] = []
    const clean = await readPhoto(await decode(example('board-photo.jpg')), {
      ...photo, predict(tiles, options) { batches.push(tiles); return photo.predict(tiles, options) },
    })
    assert(clean && clean.placement === placement && !clean.unknown.length)
    assert.ok(clean.placement.startsWith('r1b'), 'Expect a black bishop on c8')
    assert.equal(clean.confidences.indexOf(clean.minConfidence), 58)
    assert.equal(clean.confidences[58].toFixed(3), '0.742', 'Check the c8 worked example in the model card')
    await recheck(media('recheck.png'), batches, clean.confidences[58])
    const diagram = await board(placement, 336)
    const tilted = await readPhoto(await decode(example('tilted.png')), photo)
    assert(tilted && tilted.orientedPlacement === placement && !tilted.unknown.length)
    await triptych(media('perspective.png'), ['Simulated tilt', 'Aligned grid', 'Reader output'], [
      await sharp(example('tilted.png')).resize(336).png().toBuffer(),
      await pixels(tilted.rectified).resize(336).png().toBuffer(), diagram,
    ])
    const cropped = await readPhoto(await decode(example('cropped.png')), photo)
    assert(cropped && cropped.orientation === 'white')
    assert.deepEqual(cropped.unknown, [0, 8, 16, 24, 32, 40, 48, 56])
    const missing = cropped.unknown.map(i => text(21, (7 - (i >> 3)) * 42 + 32, '?', 31, '#ffd37c')).join('')
    const partial = await sharp(await board(cropped.orientedPlacement, 336))
      .composite([layer(svg(336, 336, `<rect width="42" height="336" fill="${ink}"/>${missing}`), 0, 0)]).png().toBuffer()
    const outline = svg(336, 336, '<rect x="2" y="2" width="38" height="332" fill="none" stroke="#ffad00" stroke-width="4"/>')
    const reference = await sharp(diagram).composite([layer(outline, 0, 0)]).png().toBuffer()
    await triptych(media('crop.png'), ['Cropped photo', 'Reader output', 'Full reference'], [
      await sharp(example('cropped.png')).resize(336, 336, { fit: 'contain', position: 'right', background: paper }).png().toBuffer(),
      partial, reference,
    ], true)
    const image = await decode(example('screenshot.jpg'))
    const read = await readRegion(image, shot)
    assert(read && read.placement === screenshot.example.expected.placement)
    const { x0, x1, y0, y1 } = read.corners
    const mark = svg(336, 336, '<rect x="84" y="210" width="42" height="42" fill="none" stroke="#ffad00" stroke-width="5"/>')
    const highlight = (input: Sharp) => input.composite([layer(mark, 0, 0)]).png().toBuffer()
    const c3 = await tile(smoothTiles(image, read.corners, [18], true), 0, 224)
    await triptych(media('screenshot.png'), ['Detected board', 'c3 at 32 × 32', 'Reader output'], [
      await highlight(pixels(image).extract({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 }).resize(336)),
      await sharp(c3).extend({ top: 56, right: 56, bottom: 56, left: 56, background: paper }).png().toBuffer(),
      await highlight(sharp(await board(read.placement, 336))),
    ])
    await chart(media('photo-results.png'))
  } finally {
    await Promise.all([shot.dispose(), photo.dispose()])
  }
}
