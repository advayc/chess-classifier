import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test } from 'node:test'
import { checkPublished } from './films/published.mjs'

test('published films bind exact timings and hardware while allowing supplementary rows', () => {
  const rows = Buffer.from('{"ms":4}\n{"ms":5}\n')
  const primary = { boards: 2 }, environment = { cpu: 'fixture' }
  const published = { primary, environment, primaryRowsSha256: createHash('sha256').update(rows).digest('hex') }
  const summary = { primary, run: { environment } }
  checkPublished(Buffer.concat([rows, Buffer.from('{"extra":1}\n')]), summary, published)
  assert.throws(() => checkPublished(rows.subarray(0, -1), summary, published), /Incomplete/)
  assert.throws(() => checkPublished(Buffer.from('{"ms":5}\n{"ms":4}\n'), summary, published), /differ/)
  assert.throws(() => checkPublished(rows, { ...summary, run: { environment: {} } }, published), /environment/)
  assert.throws(() => checkPublished(rows, { ...summary, primary: { boards: 1 } }, published), /results/)
})
