import assert from 'node:assert/strict'
import test from 'node:test'
import { rectifyPhoto, rgbaToGray } from '@advayc/bettertile'
import { rankHint } from '../../packages/bettertile/ranks.js'

function paint(width, height, sample) {
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x)
      pixels.fill(sample(x + 0.5, y + 0.5), i, i + 3)
      pixels[i + 3] = 255
    }
  }
  return rgbaToGray(pixels, width, height)
}

function checker(u, v) {
  if (u < 0 || u >= 8 || v < 0 || v >= 8) return 128
  return (Math.floor(u) + Math.floor(v)) % 2 ? 118 : 138
}

test('low-contrast, slanted grids are rectified across roll angles', () => {
  for (const angle of [0, 22, 45, 76, 125]) {
    const c = Math.cos(angle * Math.PI / 180), s = Math.sin(angle * Math.PI / 180)
    const frame = paint(448, 448, (x, y) => {
      const dx = (x - 224) / 32, dy = (y - 224) / 32
      const v = (dy * c - dx * s) / 0.74
      const u = dx * c + dy * s - v * 0.12
      return checker(4 + u / (1 + v * 0.045), 4 + v / (1 + v * 0.045))
    })
    const board = rectifyPhoto(frame)
    assert(board, 'missing board at ' + angle)
    assert.equal(board.unknown, undefined)
    for (let y = 32; y < 512; y += 64) for (let x = 32; x < 512; x += 64) {
      assert.equal(board.data[y * 512 + x], checker(x / 64, y / 64))
    }
  }
})

test('single missing file or rank is transparent and reported in a1-to-h8 order', () => {
  for (const [left, top, width, height, first, stride] of [
    [32, 0, 224, 256, 0, 8], [0, 0, 224, 256, 7, 8],
    [0, 32, 256, 224, 56, 1], [0, 0, 256, 224, 0, 1],
  ]) {
    const image = paint(width, height, (x, y) => checker((x + left) / 32, (y + top) / 32))
    const board = rectifyPhoto(image)
    assert.deepEqual(board?.unknown, Array.from({ length: 8 }, (_, i) => first + i * stride))
    for (let i = 0; i < 64; i++) {
      const x = 32 + (i % 8) * 64, y = 32 + (7 - (i >> 3)) * 64
      assert.equal(board.rgba[4 * (y * 512 + x) + 3], board.unknown.includes(i) ? 0 : 255)
    }
  }
})

test('two missing files are ambiguous until corners are supplied', () => {
  const image = paint(192, 256, (x, y) => checker(2 + x / 32, y / 32))
  assert.equal(rectifyPhoto(image), null)
  const board = rectifyPhoto(image, [
    { x: -1 / 3, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: -1 / 3, y: 1 },
  ])
  assert.deepEqual(board.unknown, Array.from({ length: 16 }, (_, i) => 8 * (i >> 1) + i % 2))
  assert.deepEqual(board.project(-4, -4), [-64, 0])
  assert.equal(structuredClone(board).project, undefined)
})

test('manual corners do not fall back to guessing when the entire board is out of view', () => {
  const image = paint(256, 256, (x, y) => checker(x / 32, y / 32))
  const corners = [{ x: 1, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 1 }, { x: 1, y: 1 }]
  assert.equal(rectifyPhoto(image, corners), null)
  assert.equal(rectifyPhoto(image, corners.reverse()), null)
})

test('clipping the outer file by more than a tenth of a square marks it unknown', () => {
  const clip = cut => rectifyPhoto(paint(256 - cut, 256, (x, y) => checker((x + cut) / 32, y / 32)))
  assert.equal(clip(2).unknown, undefined)
  assert.deepEqual(clip(5).unknown, [0, 8, 16, 24, 32, 40, 48, 56])
})

test('a gray background and random high-contrast texture do not imply a board', () => {
  let seed = 256
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed >>> 24
  }
  for (const size of [192, 320, 512]) {
    assert.equal(rectifyPhoto(paint(size, size, () => 128)), null)
    assert.equal(rectifyPhoto(paint(size, size, random)), null)
  }
})

test('printed rank cues require agreement across both margins', () => {
  const project = (x, y) => [220 + 44 * x, 220 + 44 * y]
  function margin(left, right) {
    const frame = paint(440, 440, (x, y) => {
      const direction = x < 220 ? left : right
      const u = Math.abs(x - 220) - 4.2 * 44
      const v = y - 220
      const row = Math.floor(v / 44)
      const narrow = direction === 'white' ? row === 3 : row === -4
      const ink = Math.abs(u) <= (narrow ? 1 : 3) && Math.abs(v - (row + .5) * 44) < 5
      return direction && ink ? 20 : 220
    })
    return rankHint(frame, project)
  }
  assert.equal(margin('white', 'white'), 'white')
  assert.equal(margin('black', 'black'), 'black')
  assert.equal(margin('black', 'white'), null)
  assert.equal(margin('white', null), null)
})
