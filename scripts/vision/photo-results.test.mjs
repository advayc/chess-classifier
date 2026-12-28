import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { gunzipSync } from 'node:zlib'
import { assisted, expand, groups } from './stress/images.mjs'

const archive = new URL('../../docs/vision/photo/v51/', import.meta.url)
const load = async name => JSON.parse(gunzipSync(await readFile(new URL(name + '.json.gz', archive))))
const squares = Array.from({ length: 64 }, (_, i) => i)

// Crops cycle through left, top, right and bottom, first one square deep, then two.
function croppedSquares(source) {
  const depth = source % 8 < 4 ? 1 : 2
  return squares.filter(i => {
    const x = i % 8, y = Math.floor(i / 8)
    return [x, y, 7 - x, 7 - y][source % 4] < depth
  })
}

function checkScores(row, hidden, baseline) {
  const unknown = new Set(row.unknown)
  assert.equal(unknown.size, row.unknown.length)
  assert.ok(row.unknown.every(i => squares.includes(i)))
  assert.deepEqual(row.hidden, hidden)
  const visible = squares.filter(i => !hidden.includes(i))
  assert.equal(row.visible, visible.length)
  assert.equal(row.hiddenUnknown, hidden.filter(i => unknown.has(i)).length)

  const expected = expand(row.expected)
  const prediction = row.placement && expand(row.placement)
  let board = squares.map(i => unknown.has(i) ? null : prediction?.[i])
  const scores = []
  for (let turn = 0; turn < 4; turn++) {
    scores.push(visible.filter(i => board[i] === expected[i]).length)
    board = squares.map(i => board[8 * (i % 8) + 7 - Math.floor(i / 8)])
  }
  assert.equal(row.correct, scores[0])
  assert.equal(row.correctAnyRotation, Math.max(...scores))
  if (!baseline) {
    assert.ok(row.closeCalls.every(({ index }) => squares.includes(index) && !unknown.has(index)))
    assert.equal(row.rescues, row.closeCalls.filter(({ index, label }) =>
      visible.includes(index) && expected[index] === label).length)
  }
}

test('paired photo results use identical inputs and score hidden squares separately', async () => {
  const [base, current] = await Promise.all([load('baseline'), load('results')])
  const original = JSON.parse(await readFile(new URL('../results.json', archive)))
  const summary = JSON.parse(await readFile(new URL('summary.json', archive)))
  const model = await readFile(new URL(import.meta.resolve('@advayc/bettertile/photo-model')))
  assert.equal(createHash('sha256').update(model).digest('hex'), current.assets['photo-v5-1.onnx'])
  assert.deepEqual(base.assets, original.photo)
  assert.deepEqual(current.assets, summary.assets)
  assert.deepEqual(current.summary, summary.summary)
  assert.deepEqual(base.summary, summary.baseline)
  for (const key of ['browser', 'sharp', 'vips']) {
    assert.equal(current[key], base[key])
    assert.equal(current[key], summary[key])
  }
  for (const group of groups) {
    const trials = [[base, group], [current, group]]
    if (assisted.includes(group)) trials.push([current, group + 'Corners'])
    for (const [run, name] of trials) {
      const rows = run.rows[name]
      assert.equal(rows.length, 88)
      for (const [i, row] of rows.entries()) {
        assert.equal(row.source, i)
        if (run === current || group === 'clean') {
          const source = run === current ? base.rows[group][i] : original.rows.photos[i]
          assert.equal(row.sha256, source.sha256)
          assert.equal(row.expected, source.expected)
          if (run === base) assert.equal(row.placement, source.photo.placement)
        }
        if (name !== group) assert.deepEqual(new Set(row.unknown), new Set(row.hidden))
        checkScores(row, group === 'incomplete' ? croppedSquares(i) : [], run === base)
      }
      const count = predicate => rows.filter(predicate).length
      const sum = value => rows.reduce((total, row) => total + value(row), 0)
      assert.deepEqual(run.summary[name], {
        images: rows.length, missed: count(r => !r.placement),
        visible: sum(r => r.visible), hidden: sum(r => r.hidden.length), hiddenUnknown: sum(r => r.hiddenUnknown),
        correct: sum(r => r.correct), correctAnyRotation: sum(r => r.correctAnyRotation),
        exact: count(r => r.correct === 64), exactAnyRotation: count(r => r.correctAnyRotation === 64),
        visibleExact: count(r => r.correct === r.visible),
        visibleExactAnyRotation: count(r => r.correctAnyRotation === r.visible),
        reliable: count(r => r.reliable), reliableWrong: count(r => r.reliable && r.correct !== 64),
        ...(run === current && { closeCalls: sum(r => r.closeCalls.length), secondChoiceCorrect: sum(r => r.rescues) }),
      }, name)
    }
  }
})
