import assert from 'node:assert/strict'
import { test } from 'node:test'
import { coordinateOrientation } from '../../packages/bettertile/coordinates.js'
import { orientPlacement } from '@advayc/bettertile'

// Four-bit coverage of 4 × 6 glyphs rendered independently of the corpus.
// Files are read from the bottom-right corner inward.
const masks = [
  '0000005106e1019200a20020', '00000471047800a40ac10342', '0000036104a5007606970240',
  '0000004201e408b506b70011', '0000037309a1037705870240', '0000026209a30a8607970140',
  '0000057401a5019005700120', '0000036108b507a508970140', '000007950aa5089200200000',
  '00000795496818a700660000', '00000692025906a401100000', '0000188329592b9529100000',
  '0000038307a907b400100000', '000000540066009800a50010', '07931b9429491a9501100000',
  '00001645295708a600660000',
]

function board({ ranks = '12345678', files = 'abcdefgh', offset = 0, right = false, pieces = false } = {}) {
  const tiles = new Float32Array(64 * 1024)
  for (let t = 0; t < 64; t++) {
    const background = (Math.floor(t / 8) + t) % 2 ? 0.74 : 0.33
    tiles.fill(background, t * 1024, (t + 1) * 1024)
    // Sparse piece edges reaching into the measured corner.
    if (pieces && [8, 40, 56, 1, 5].includes(t)) {
      for (let y = 4; y < 30; y++) {
        const width = y % 5 === 0 ? 7 : 4
        const x = t < 8 ? 25 : 3
        tiles.fill(t % 2 ? 0.94 : 0.08, t * 1024 + y * 32 + x, t * 1024 + y * 32 + x + width)
      }
    }
  }
  for (let i = 0; i < 16; i++) {
    const glyph = i < 8 ? ranks[i] : files[i - 8]
    if (glyph === undefined || glyph === '.') continue
    const mask = masks['12345678abcdefgh'.indexOf(glyph)] ?? '0ff0f00f000f00f0000000f0'
    const tile = i < 8 ? i * 8 + (right ? 7 : 0) : i - 8
    const start = tile * 1024
    for (let j = 0; j < 24; j++) {
      const y = Math.floor(j / 4) + offset
      const x = j % 4 + offset
      const k = start + (i >= 8 ? 1023 - y * 32 - x : y * 32 + (right ? 31 - x : x))
      tiles[k] += (tiles[start] > 0.5 ? -0.6 : 0.6) * Number.parseInt(mask[j], 16) / 15
    }
  }
  return tiles
}

test('coordinate labels agree on the bottom side in both orders', () => {
  assert.equal(coordinateOrientation(board()), 'white')
  const black = board({ ranks: '87654321', files: 'hgfedcba' })
  assert.equal(coordinateOrientation(black), 'black')
  const rgb = Float32Array.from({ length: black.length * 3 }, (_, i) => black[Math.floor(i / 3)])
  assert.equal(coordinateOrientation(rgb), 'black')
  assert.throws(() => coordinateOrientation(black.subarray(1024)), RangeError)
})

test('an endgame can use the screenshot, while clear pawn direction stays authoritative', () => {
  const tiles = board({ ranks: '87654321', files: 'hgfedcba' })
  const data = Float32Array.from({ length: 256 * 256 }, (_, i) => {
    const x = i % 256, y = Math.floor(i / 256)
    const tile = (7 - Math.floor(y / 32)) * 8 + Math.floor(x / 32)
    return 255 * tiles[1024 * tile + 32 * (y % 32) + x % 32]
  })
  const image = { data, width: 256, height: 256 }
  const bounds = { x0: 0, x1: 256, y0: 0, y1: 256 }
  const endgame = 'K7/8/8/8/4R3/8/8/1k6'
  assert.equal(orientPlacement(endgame).orientation, 'white')
  assert.deepEqual(orientPlacement(endgame, { image, bounds }), {
    placement: '6k1/8/8/3R4/8/8/8/7K', orientation: 'black',
  })
  const pawns = 'K7/2pp4/8/8/4R3/8/4PP2/1k6'
  assert.equal(orientPlacement(pawns, { image, bounds }).orientation, 'white')
})

test('sparse pieces, isolated marks and displaced or contradictory axes cannot force a rotation', () => {
  for (const options of [
    { ranks: '', files: '', pieces: true },
    { ranks: '8......1', files: 'h......a', pieces: true },
    { ranks: '!?@#$%^&', files: '???????' },
    { ranks: '72635184', files: 'beahcfdg' },
    { files: 'hgfedcba' },
    { ranks: '87654321', files: '' },
    { ranks: '87654321', files: 'hgfedcba', right: true },
    { offset: 7 },
  ]) assert.equal(coordinateOrientation(board(options)), null, JSON.stringify(options))
})
