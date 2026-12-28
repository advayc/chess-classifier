import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { LABELS } from '../../packages/bettertile/board.js'
import { boardTextures, pieceThemes, randomFromSeed, renderBoard } from '../../packages/bettertile/training/site-boards.mjs'

const render = fileURLToPath(new URL('../../packages/bettertile/training/render-site-corpus.mjs', import.meta.url))
const renderCorpus = (...args) => promisify(execFile)(process.execPath, [render, ...args])

test('site shards keep tile order, orientation labels and identical grayscale input across color modes', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'bettertile-corpus-'))
  t.after(() => rm(dir, { force: true, recursive: true }))
  const themes = join(dir, 'themes')
  const target = join(dir, 'corpus')
  await mkdir(themes)
  const options = [target, themes, '2', '--seed', '731', '--busy', '0.55']
  await renderCorpus(...options, '--rgb')
  const load = name => readFile(join(target, name))
  const meta = JSON.parse(await load('site.json'))
  const labels = await load('site-labels.u8')
  const rgb = await load('site-rgb.u8')
  const gray = await load('site-tiles.u8')
  assert.equal(meta.rgb, true)
  assert.equal(meta.boards.length, 2)
  assert.equal(labels.length, 2 * 64)
  assert.equal(rgb.length, 2 * 64 * 32 * 32 * 3)
  assert.equal(gray.length * 3, rgb.length)
  for (const [i, row] of meta.boards.entries()) {
    const random = randomFromSeed(731 + 6007 * i)
    const side = Math.round(176 + random() * 860)
    random() // Focus draw, even with no style weighting.
    const board = await renderBoard(random, {
      themes: pieceThemes(themes), textures: boardTextures(), side, busy: random() < 0.55,
    })
    assert.deepEqual(row.flip, board.flip)
    assert.deepEqual(row.coordinates, board.coordinates)
    for (let k = 0; k < 64; k++) {
      assert.equal(LABELS[labels[i * 64 + k]], board.labels[(7 - Math.floor(k / 8)) * 8 + k % 8])
    }
  }
  assert.ok(gray.every((v, i) =>
    Math.abs(v - (0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2])) <= 1,
  ))
  await renderCorpus(...options)
  assert.deepEqual(await load('site-tiles.u8'), gray)
  assert.deepEqual(await load('site-labels.u8'), labels)
  const mono = JSON.parse(await load('site.json'))
  assert.equal(mono.rgb, false)
  assert.deepEqual(mono.boards, meta.boards)
  await assert.rejects(load('site-rgb.u8'), { code: 'ENOENT' })
})

test('resizing and re-encoding training boards preserves labels, artwork and orientation', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'bettertile-small-'))
  t.after(() => rm(dir, { force: true, recursive: true }))
  const themes = join(dir, 'themes')
  await mkdir(themes)
  const load = async (...flags) => {
    const destination = join(dir, 'boards')
    await renderCorpus(destination, themes, '8', '--seed', '731', '--busy', '0.55', '--rgb', ...flags)
    const result = {
      meta: JSON.parse(await readFile(join(destination, 'site.json'))),
      pixels: await readFile(join(destination, 'site-rgb.u8')),
      gray: await readFile(join(destination, 'site-tiles.u8')),
      labels: await readFile(join(destination, 'site-labels.u8')),
    }
    assert.equal(result.meta.boards.length, 8)
    assert.equal(result.labels.length, 8 * 64)
    assert.equal(result.gray.length, 8 * 64 * 1024)
    assert.equal(result.pixels.length, 8 * 64 * 3072)
    return result
  }
  const original = await load()
  const smooth = await load('--smooth')
  assert.equal(smooth.meta.smooth, true)
  assert.deepEqual(smooth.meta.boards, original.meta.boards)
  assert.deepEqual(smooth.labels, original.labels)
  assert.ok(!smooth.pixels.equals(original.pixels))
  assert.ok(!smooth.gray.equals(original.gray))
  assert.ok(smooth.gray.every((v, i) => Math.abs(v - (
    0.299 * smooth.pixels[3 * i] + 0.587 * smooth.pixels[3 * i + 1] + 0.114 * smooth.pixels[3 * i + 2]
  )) <= 1))
  const compressed = await load('--transcode')
  const repost = await load('--transcode', '--repost')
  const shared = await load('--transcode', '--repost', '--smooth')
  assert.deepEqual(shared.meta.boards, repost.meta.boards)
  assert.deepEqual(shared.labels, repost.labels)
  assert.ok(shared.meta.boards.some(board => board.side <= 300))
  for (const [i, board] of shared.meta.boards.entries()) {
    // Boards at native resolution do not need the four-sample filter.
    if (board.side > 300) continue
    const stride = 64 * 1024
    const samples = b => b.subarray(i * stride, (i + 1) * stride)
    assert.deepEqual(samples(shared.gray), samples(repost.gray))
  }
  assert.equal(repost.meta.repost, true)
  assert.deepEqual(repost.labels, original.labels)
  assert.ok(!repost.pixels.equals(compressed.pixels))
  assert.deepEqual((await load('--transcode', '--repost')).pixels, repost.pixels)
  assert.ok(repost.meta.boards.some(b => b.fromJpeg) && repost.meta.boards.some(b => !b.fromJpeg))
  for (const [i, row] of repost.meta.boards.entries()) {
    assert.equal(row.side, compressed.meta.boards[i].side)
    assert.ok(row.left > 0 && row.left <= 16 && row.top > 0 && row.top <= 16)
  }
  assert.equal(compressed.meta.transcode, true)
  assert.deepEqual(compressed.labels, original.labels)
  assert.ok(!compressed.pixels.equals(original.pixels))
  const { boards } = compressed.meta
  assert.ok(boards.some(b => b.jpeg) && boards.some(b => !b.jpeg))
  assert.ok(boards.some(b => b.side < b.sourceSide))
  for (const [i, row] of boards.entries()) {
    const source = original.meta.boards[i]
    assert.equal(row.sourceSide, source.side)
    assert.ok(row.side >= 128 && row.side <= Math.min(530, row.sourceSide))
    for (const key of ['theme', 'busy', 'coordinates', 'flip']) assert.equal(row[key], source[key])
  }
})
