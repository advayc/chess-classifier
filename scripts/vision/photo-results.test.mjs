import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { gunzipSync } from 'node:zlib'
import { assisted, expand, groups } from './stress/images.mjs'

const archive = new URL('../../docs/vision/photo/v51/', import.meta.url)
const load = async name => JSON.parse(gunzipSync(await readFile(new URL(name + '.json.gz', archive))))

test('paired photo results use identical inputs and score hidden squares separately', async () => {
  const [base, current] = await Promise.all([load('baseline'), load('results')])
  const summary = JSON.parse(await readFile(new URL('summary.json', archive)))
  const model = await readFile(new URL(import.meta.resolve('@advayc/bettertile/photo-model')))
  assert.equal(createHash('sha256').update(model).digest('hex'), current.assets['photo-v5-1.onnx'])
  assert.deepEqual(current.summary, summary.summary)
  assert.deepEqual(base.summary, summary.baseline)
  assert.equal(current.browser, base.browser)
  for (const group of groups) {
    const trials = [base.rows[group], current.rows[group]]
    if (assisted.includes(group)) trials.push(current.rows[group + 'Corners'])
    for (const [trial, rows] of trials.entries()) {
      assert.equal(rows.length, 88)
      const totals = (trial === 0 ? base : current).summary[group + (trial === 2 ? 'Corners' : '')]
      let correct = 0, exact = 0, visibleExact = 0
      for (const [i, row] of rows.entries()) {
        const source = base.rows[group][i]
        assert.equal(row.source, i)
        assert.equal(row.sha256, source.sha256)
        assert.equal(row.expected, source.expected)
        assert.deepEqual(row.hidden, source.hidden)
        if (trial === 2) assert.deepEqual(new Set(row.unknown), new Set(row.hidden))
        const prediction = row.placement && expand(row.placement)
        const matches = [...expand(row.expected)].filter((label, index) =>
          !row.hidden.includes(index) && !row.unknown.includes(index) && prediction?.[index] === label)
        assert.equal(row.correct, matches.length)
        correct += matches.length
        if (matches.length === 64) exact++
        if (matches.length === 64 - row.hidden.length) visibleExact++
      }
      assert.deepEqual({ correct, exact, visibleExact }, {
        correct: totals.correct, exact: totals.exact, visibleExact: totals.visibleExact,
      })
    }
  }
})
