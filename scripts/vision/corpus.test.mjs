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
  assert.equal(JSON.parse(await load('site.json')).rgb, false)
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
    return {
      meta: JSON.parse(await readFile(join(destination, 'site.json'))),
      pixels: await readFile(join(destination, 'site-rgb.u8')),
      labels: await readFile(join(destination, 'site-labels.u8')),
    }
  }
  const original = await load()
  const compressed = await load('--transcode')
  assert.equal(compressed.meta.transcode, true)
  assert.deepEqual(compressed.labels, original.labels)
  assert.equal(compressed.pixels.length, original.pixels.length)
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
