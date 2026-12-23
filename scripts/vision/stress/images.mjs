import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'

export const hash = bytes => createHash('sha256').update(bytes).digest('hex')
export const expand = fen => fen.replaceAll('/', '').replace(/[1-8]/g, n => '.'.repeat(Number(n)))
const corners = [[0, 0], [1, 0], [1, 1], [0, 1]]
const raw = { width: 256, height: 256, channels: 3 }
const background = { r: 144, g: 136, b: 122 }

// Project a flat square at a known pitch and roll. This simulates foreshortening,
// but cannot reproduce occlusion, reflections or changes in a piece's silhouette.
function project(pixels, pitch, roll) {
  const angle = roll * Math.PI / 180
  const c = Math.cos(angle), s = Math.sin(angle)
  const h = Math.cos(pitch * Math.PI / 180), k = Math.sin(pitch * Math.PI / 180) * 0.7
  const size = 448
  const image = Buffer.alloc(size * size * 3, Buffer.from(Object.values(background)))
  const photoCorners = corners.map(([u, v]) => {
    const z = 256 / size / (1 - k * (v - 0.5))
    const x = 0.5 + z * ((u - 0.5) * c - (v - 0.5) * h * s)
    const y = 0.5 + z * ((u - 0.5) * s + (v - 0.5) * h * c)
    assert(x > 0 && x < 1 && y > 0 && y < 1)
    return { x, y }
  })
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const a = x + 0.5 - size / 2, b = y + 0.5 - size / 2
      const t = b * c - a * s
      const z = 1 / (h + k * t / 256)
      const u = (a * c + b * s) * h * z + 127.5, v = t * z + 127.5
      if (u < -0.5 || u >= 255.5 || v < -0.5 || v >= 255.5) continue
      const i = Math.max(0, Math.min(254, Math.floor(u)))
      const j = Math.max(0, Math.min(254, Math.floor(v)))
      const dx = Math.min(1, Math.max(0, u - i)), dy = Math.min(1, Math.max(0, v - j))
      for (let channel = 0; channel < 3; channel++) {
        const p = (j * 256 + i) * 3 + channel
        const top = pixels[p] * (1 - dx) + pixels[p + 3] * dx
        const bottom = pixels[p + 768] * (1 - dx) + pixels[p + 771] * dx
        image[(y * size + x) * 3 + channel] = Math.round(top * (1 - dy) + bottom * dy)
      }
    }
  }
  return { photoCorners, image: sharp(image, { raw: { width: size, height: size, channels: 3 } }) }
}

// Shuffle photographed tiles within each square color and remove the black king.
// No chess legality or starting position prior can recover these labels.
function artificial(pixels, expected, seed) {
  const board = expand(expected)
  const parity = i => (i + (i >> 3)) % 2
  const source = Array.from(board, (_, i) => i)
  for (const color of [0, 1]) {
    const positions = source.filter(i => parity(i) === color)
    const order = [...positions].sort((a, b) => {
      const left = hash(seed + '/' + a), right = hash(seed + '/' + b)
      return left < right ? -1 : left > right ? 1 : 0
    })
    const empty = positions.find(i => board[i] === '.')
    assert(empty !== undefined)
    positions.forEach((i, j) => { source[i] = board[order[j]] === 'k' ? empty : order[j] })
  }
  const shuffled = Buffer.alloc(pixels.length)
  const offset = (tile, y) => ((tile >> 3) * 32 + y) * 768 + (tile % 8) * 96
  source.forEach((tile, i) => {
    for (let y = 0; y < 32; y++) {
      const start = offset(tile, y)
      pixels.copy(shuffled, offset(i, y), start, start + 96)
    }
  })
  const labels = source.map(i => board[i]).join('').match(/.{8}/g).join('/').replace(/\.+/g, run => run.length)
  assert(!labels.includes('k'))
  return { image: sharp(shuffled, { raw }), expected: labels, photoCorners: corners.map(([x, y]) => ({ x, y })) }
}

function incomplete(crop, i) {
  const edge = i % 4, cut = (1 + ((i >> 2) % 2)) * 32
  const left = edge === 0 ? cut : 0, top = edge === 1 ? cut : 0
  const width = edge % 2 ? 256 : 256 - cut, height = edge % 2 ? 256 - cut : 256
  const hidden = []
  for (let j = 0; j < 64; j++) {
    const x = (j % 8) * 32, y = (j >> 3) * 32
    if (x < left || x >= left + width || y < top || y >= top + height) hidden.push(j)
  }
  assert.equal(hidden.length, cut / 4)
  return {
    image: sharp(crop).extract({ left, top, width, height }), hidden,
    photoCorners: corners.map(([x, y]) => ({ x: (256 * x - left) / width, y: (256 * y - top) / height })),
  }
}

const degradation = {
  light: [800, 0, 75],
  mild: [600, 0.6, 60],
  severe: [320, 1, 25],
}

export const groups = ['clean', ...Object.keys(degradation), 'rotation', 'combined', 'perspective', 'incomplete', 'artificial']
export const assisted = ['perspective', 'incomplete', 'artificial']

export async function makeImage(root, archive, group, index) {
  const folder = assisted.includes(group) ? 'crops' : 'photos'
  const row = archive.rows[folder][index]
  let input = await readFile(join(root, folder, row.file))
  assert.equal(hash(input), row.sha256, row.file)
  // This prepared crop was saved a quarter-turn counterclockwise from its
  // original photo. Align the pixels with the unchanged labels before editing.
  if (row.sha256 === 'f1a3c1fcdc24f139e9919df51ae2b9ff4d77a12715de47e44473f5e4d85140e8') {
    input = await sharp(input).rotate(90).png().toBuffer()
  }
  let expected = row.expected, hidden = [], bytes = input, photoCorners
  if (degradation[group]) {
    const [width, sigma, quality] = degradation[group]
    const resized = sharp(input).resize(width)
    if (sigma) resized.blur(sigma)
    bytes = await resized.jpeg({ quality }).toBuffer()
  } else if (group === 'rotation' || group === 'combined') {
    const angle = [15, -30, 45, -60, 75, -90, 135, 180][index % 8]
    const rotated = sharp(input).rotate(angle, { background })
    bytes = group === 'rotation' ? await rotated.jpeg({ quality: 90 }).toBuffer() :
      await rotated.resize(600).blur(0.6).linear(0.7, 38).jpeg({ quality: 45 }).toBuffer()
  } else if (assisted.includes(group)) {
    let result
    if (group === 'incomplete') {
      result = incomplete(input, index)
      hidden = result.hidden
    } else {
      const pixels = await sharp(input).toColourspace('srgb').removeAlpha().raw().toBuffer()
      assert.equal(pixels.length, 256 * 256 * 3)
      if (group === 'artificial') {
        result = artificial(pixels, expected, row.sha256)
        expected = result.expected
      } else {
        const pitch = [24, 36, 48, 56][index % 4]
        const roll = [-25, 0, 35, 105][(index >> 2) % 4]
        result = project(pixels, pitch, roll)
      }
    }
    bytes = await result.image.png().toBuffer()
    photoCorners = result.photoCorners
  }
  const format = photoCorners ? 'png' : 'jpeg'
  return { source: index, file: index + '.' + format, format, bytes, expected, hidden, photoCorners, sha256: hash(bytes) }
}
