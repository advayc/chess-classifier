import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import sharp, { type OverlayOptions } from 'sharp'
import { createTileClassifier, readPhoto, rgbaToGray } from '@advayc/bettertile'

const size = 720, cell = size / 8, fps = 30
const asset = (name: string) => fileURLToPath(new URL('../../public/landing/' + name, import.meta.url))
const source = await sharp(asset('board-photo.jpg')).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
const model = await createTileClassifier(await readFile(new URL(import.meta.resolve('@advayc/bettertile/photo-model'))))
const read = await readPhoto(rgbaToGray(source.data, source.info.width, source.info.height), model)
await model.dispose()
if (!read || read.placement !== 'r1b1kb1r/ppqp1ppp/2n1pn2/8/3NP3/2N3P1/PPP2P1P/R1BQKB1R') {
  throw new Error('The demo photo must scan exactly before rendering')
}

const layers: OverlayOptions[] = []
for (const [i, piece] of [...read.placement.replaceAll('/', '').replace(/\d/g, n => '.'.repeat(Number(n)))].entries()) {
  const left = i % 8 * cell, top = Math.floor(i / 8) * cell
  const background = (i % 8 + Math.floor(i / 8)) % 2 ? '#acbddd' : '#edf1f9'
  layers.push({ input: { create: { width: cell, height: cell, channels: 3, background } }, left, top })
  if (piece === '.') continue
  const code = (piece === piece.toUpperCase() ? 'w' : 'b') + piece.toLowerCase()
  const input = await sharp(asset('../themes/pieces/classic/' + code + '.webp')).resize(cell, cell).png().toBuffer()
  layers.push({ input, top, left })
}
const board = await sharp({ create: { width: size, height: size, channels: 3, background: 'white' } })
  .composite(layers).removeAlpha().raw().toBuffer()
const corrected = await sharp(Buffer.from(read.rectified.rgba), { raw: { width: 512, height: 512, channels: 4 } })
  .resize(size).removeAlpha().raw().toBuffer()
const photo = await sharp(asset('board-photo.jpg')).resize(size).removeAlpha().raw().toBuffer()
const raw = { width: size, height: size, channels: 3 as const }
const output = Buffer.alloc(size * size * 3)

function ramp(time: number, start: number, end: number) {
  const x = Math.max(0, Math.min(1, (time - start) / (end - start)))
  return x * x * (3 - 2 * x)
}

function frame(t: number) {
  const zoom = ramp(t, 0.75, 2.1) - ramp(t, 7, 7.95)
  const align = ramp(zoom, .76, 1)
  const focus = ramp(t, .3, .7) - ramp(t, 1.65, 2)
  const grid = ramp(t, 1.75, 2.3) - ramp(t, 4.9, 5.4)
  const scan = ramp(t, 2.25, 5.55) - ramp(t, 6.45, 7.3)
  const edge = scan * (size + 120) - 60
  const side = 510 + (size - 510) * zoom
  const mx = 360, my = 360 - (1 - zoom) * 2
  const gap = (size - side) / 2
  for (let y = 0; y < size; y++) {
    const py = y + zoom * (360 - y) * .292
    const fy = py - Math.floor(py)
    const iy = Math.floor(py) * size
    for (let x = 0; x < size; x++) {
      const px = x + zoom * (360 - x) * .292
      const fx = px - Math.floor(px)
      const i = 3 * (iy + Math.floor(px))
      const j = Math.min(photo.length - 6, i + 3 * size)
      const k = 3 * (y * size + x)
      const dx = Math.abs(x - mx) - side / 2, dy = Math.abs(y - my) - side / 2
      const bracket = dx <= 0 && dy <= 0 && dx > -40 && dy > -40 && (dx > -5 || dy > -5)
      const distance = x - edge
      const line = Math.max(0, 1 - Math.abs(distance) / 34)
      const guide = x % cell < 2 || y % cell < 2 ? .48 * grid : 0
      const glow = Math.abs(distance) < 2 ? 1 : .52 * line ** 2
      for (let c = 0; c < 3; c++) {
        const a = photo[i+c] + fx * ((photo[i+c+3] ?? 0) - photo[i+c])
        const b = photo[j+c] + fx * (photo[j+c+3] - photo[j+c])
        const pixel = (a + (b - a) * fy) * (1 - align) + corrected[k+c] * align
        const marked = bracket ? pixel + (255 - pixel) * focus : pixel * (1 - (Math.min(x, y, size-x, size-y) < gap ? .28 * focus : 0))
        const value = distance < 0 ? board[k+c] : marked + (255 - marked) * guide
        output[k+c] = Math.round(value + ((c === 0 ? 85 : c === 1 ? 211 : 255) - value) * glow)
      }
    }
  }
  return output
}

await sharp(frame(3.9), { raw }).webp({ quality: 90 }).toFile(asset('photo.webp'))
const encoder = spawn('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
  '-s', size + 'x' + size, '-r', String(fps), '-i', '-', '-an', '-c:v', 'libx264', '-threads', '3',
  '-pix_fmt', 'yuv420p', '-crf', '19', '-movflags', '+faststart', asset('photo.mp4')], { stdio: ['pipe', 'inherit', 'inherit'] })
const done = once(encoder, 'close')
for (let n = 0; n < 8 * fps; n++) {
  if (!encoder.stdin.write(Buffer.from(frame(n / fps)))) await once(encoder.stdin, 'drain')
}
encoder.stdin.end()
if ((await done)[0] !== 0) throw new Error('Photo film export failed')
