import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import sharp from 'sharp'
import { createTileClassifier, readPhoto, rectifyPhoto, rgbaToGray } from '@advayc/bettertile'

const fixture = new URL('../../docs/vision/photo/fixture.jpg', import.meta.url)
const croppedCorners = () => [{ x: -1 / 7, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: -1 / 7, y: 1 }]

async function image(angle) {
  const { data, info } = await sharp(await readFile(fixture)).rotate(angle).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return rgbaToGray(data, info.width, info.height)
}

test('photo mode rejects a flat frame and missing colour data', async () => {
  const blank = rgbaToGray(new Uint8Array(256 * 256 * 4), 256, 256)
  assert.equal(rectifyPhoto(blank), null)
  assert.throws(() => rectifyPhoto({ ...blank, rgba: undefined }), /RGBA/)
  assert.equal(await readPhoto(blank, { predict: assert.fail }), null)
})

test('photo grid restores a light top left from four camera rotations', async () => {
  for (const angle of [0, 90, 180, 270]) {
    const board = rectifyPhoto(await image(angle))
    assert.equal(board.width, 512)
    assert.equal(board.height, 512)
    for (let i = 0; i < 64; i++) {
      const x = (i % 8) * 64 + 7
      const y = Math.floor(i / 8) * 64 + 7
      assert.equal(board.data[y * 512 + x] > 110, (i % 8 + Math.floor(i / 8)) % 2 === 0)
    }
  }
})

test('packaged photo weights read the integration fixture through ONNX', async t => {
  const bytes = await readFile(new URL(import.meta.resolve('@advayc/bettertile/photo-model')))
  const model = await createTileClassifier(bytes)
  t.after(() => model.dispose())
  const result = await readPhoto(await image(0), model)
  assert.equal(result.confidences.length, 64)
  assert.equal(result.placement, '1B2k3/P7/1K6/8/8/1P6/8/7q')
})

test('a tightly cropped grid can be checked even with its central intersection obscured', () => {
  const pixels = new Uint8ClampedArray(256 * 256 * 4)
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const i = 4 * (256 * y + x)
      const obscured = Math.abs(x - 128) < 7 && Math.abs(y - 128) < 7
      const dark = (Math.floor(x / 32) + Math.floor(y / 32)) % 2
      pixels.fill(obscured ? 128 : dark ? 40 : 220, i, i + 3)
      pixels[i + 3] = 255
    }
  }
  const board = rectifyPhoto(rgbaToGray(pixels, 256, 256))
  assert.equal(board.width, 512)
  assert.equal(board.data[0], 220)
})

test('manual orientation preserves a composed board and masks off-image predictions', async () => {
  const classifier = {
    async predict(tiles) {
      const scores = new Float32Array(tiles.length / 3072 * 13)
      for (let i = 0; i < scores.length / 13; i++) scores[i * 13 + (i % 64 < 32 ? 12 : 6)] = 1
      return scores
    },
  }
  const scan = await readPhoto(await image(0), classifier, { photoCorners: croppedCorners() })
  assert.equal(scan.orientation, 'white')
  assert.equal(scan.orientedPlacement, '1PPPPPPP/1PPPPPPP/1PPPPPPP/1PPPPPPP/1ppppppp/1ppppppp/1ppppppp/1ppppppp')
  assert.deepEqual(scan.unknown, [0, 8, 16, 24, 32, 40, 48, 56])
  assert(scan.unknown.every(i => scan.confidences[i] === 0))
  assert.equal(scan.reliable, false)
})

test('photo review preserves a close second choice and omits guesses on hidden squares', async () => {
  const classifier = {
    async predict(tiles) {
      const scores = new Float32Array(tiles.length / 3072 * 13)
      for (let i = 0; i < scores.length; i += 13) {
        scores[i + 10] = .55
        scores[i + 11] = .45
      }
      return scores
    },
  }
  const scan = await readPhoto(await image(0), classifier, { photoCorners: croppedCorners() })
  for (let i = 0; i < 64; i += 8) assert.equal(scan.alternatives[i], null)
  assert.equal(scan.alternatives[1].piece, 'n')
  assert.ok(Math.abs(scan.alternatives[1].confidence - .45) < 1e-5)
})

test('the projected square size controls the low-resolution path, including retries', async () => {
  const source = await image(0)
  for (const size of [160, 256]) {
    const calls = []
    const classifier = {
      async predict(tiles, options) {
        calls.push(options.lowResolution)
        const scores = new Float32Array(tiles.length / 3072 * 13)
        for (let i = 0; i < scores.length; i += 13) scores[i] = i ? 1 : .5
        return scores
      },
    }
    const x = size / source.width, y = size / source.height
    const photoCorners = [{ x: 0, y: 0 }, { x, y: 0 }, { x, y }, { x: 0, y }]
    await readPhoto(source, classifier, { photoCorners })
    assert.deepEqual(calls, [size === 160, size === 160])
  }
})

test('photo batches must return one prediction per tile, including shifted retries', async () => {
  const source = await image(0)
  for (const badCall of [1, 2]) for (const delta of [-1, 1]) {
    let calls = 0
    const predict = tiles => new Float32Array(tiles.length / 3072 * 13 + (++calls === badCall ? delta : 0))
    await assert.rejects(readPhoto(source, { predict }), /prediction/)
    assert.equal(calls, badCall)
  }
})
