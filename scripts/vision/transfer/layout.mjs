// Post-hoc CSS check on the same positions. The original worker reports remain the reference.
// node scripts/vision/transfer/layout.mjs --input <browser archive> --out <new directory>
// node scripts/vision/transfer/layout.mjs --verify --input docs/vision/v4/browser --out docs/vision/v4/browser
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { sha256 } from '../evaluation/scenes.mjs'
import { candidateRows, checkRows } from './pages.mjs'
import { makePlan } from './plan.mjs'
import { render } from './render.mjs'
import { runtime, summarize, workerImage } from './worker.mjs'
import { runWorker } from './worker-chrome.mjs'

const { values: { input, out, verify } } = parseArgs({ options: {
  input: { type: 'string' }, out: { type: 'string' }, verify: { type: 'boolean' },
} })
if (!input || !out) throw new Error('Pass --input <browser archive> --out <layout directory> [--verify]')
const plan = makePlan('cohort')
const output = join(out, 'layout.json')
const read = name => readFile(join(input, name))
assert.equal(sha256(await read('plan.json')), plan.hash)
const original = {}, sources = {}
for (const [key, name] of [['native', 'worker.json'], ['compressed', 'worker-compressed.json']]) {
  const bytes = await read(name)
  sources[name] = sha256(bytes)
  const { protocol, rows, summary } = JSON.parse(bytes)
  assert.equal(protocol.planSha256, plan.hash)
  assert.equal(protocol.candidate.version, '0.4.0')
  assert.equal(rows.length, 156)
  assert.deepEqual(summarize(rows), summary)
  original[key] = { protocol, rows }
}
const { compression, ...reader } = original.compressed.protocol
assert.deepEqual(reader, original.native.protocol)
const flat = row => !row.pieces.startsWith('3d_')
assert.equal(plan.rows.filter(flat).length, 140)
const protocol = {
  schemaVersion: 1, suite: 'cohort-layout-recheck', planSha256: plan.hash, sources,
  workerBrowser: reader.browser, assets: reader.assets, compression, timing: false,
}

async function capture() {
  const { assets, hashes } = await runtime()
  assert.deepEqual(hashes, reader.assets, 'Changed production worker, model or WASM')
  const boardCssSha256 = sha256(await readFile(new URL('../../../src/components/board-settings.css', import.meta.url)))
  sharp.concurrency(1)
  for (const k of ['sharp', 'vips', 'mozjpeg']) assert.equal(sharp.versions[k], compression[k])
  await mkdir(out, { recursive: true })
  const { browser, images } = await render(plan, out)
  const inputs = { native: [], compressed: [] }
  for (const [i, row] of plan.rows.entries()) {
    const { id, file, width, height, sha256 } = original.native.rows[i]
    const current = images[i]
    assert.equal(current.id, id)
    assert.equal(current.file, file)
    if (flat(row)) assert.equal(current.sha256, sha256, 'Changed flat artwork ' + id)
    const bytes = await readFile(join(out, 'images', file))
    for (const key of Object.keys(inputs)) {
      inputs[key].push(await workerImage(row, { ...current, width, height }, bytes, key === 'compressed'))
    }
  }
  const rows = {}
  for (const [key, files] of Object.entries(inputs)) {
    const result = await runWorker(out, assets, files)
    assert.equal(result.browser, reader.browser)
    rows[key] = candidateRows(plan.rows, files, result.replies, reader.candidate.uncertainBelow)
  }
  return { protocol, browser, boardCssSha256, rowsSha256: sha256(JSON.stringify(rows)), rows }
}

const report = verify ? JSON.parse(await readFile(output)) : await capture()
assert.deepEqual(report.protocol, protocol)
assert.match(report.browser.product, /^Chrome\//)
assert.match(report.boardCssSha256, /^[a-f0-9]{64}$/)
assert.equal(report.rowsSha256, sha256(JSON.stringify(report.rows)))
const summary = {}
for (const key of ['native', 'compressed']) {
  const before = original[key].rows, rows = report.rows[key]
  const expected = plan.rows.map((p, i) => {
    const { file, width, height, id, sha256 } = before[i]
    assert.equal(id, p.id)
    assert.match(rows[i].sha256, /^[a-f0-9]{64}$/)
    if (flat(p)) {
      const { sourceId, ...scan } = rows[i].candidate
      assert.equal(rows[i].sha256, sha256, id)
      assert.deepEqual({ id, file, width, height, sha256, ...scan }, before[i], id)
    }
    if (key === 'compressed') {
      const { id: _, candidate, ...source } = report.rows.native[i]
      assert.deepEqual(rows[i].candidate.source, source, id)
    }
    return { ...p, file, width, height, sha256: rows[i].sha256 }
  })
  checkRows(expected, rows, true)
  const after = rows.map(row => row.candidate)
  const changed = rows.filter((row, i) => row.sha256 !== before[i].sha256).map(row => row.id)
  const delta = field => ({
    fixed: after.filter((r, i) => !before[i][field] && r[field]).length,
    regressed: after.filter((r, i) => before[i][field] && !r[field]).length,
  })
  summary[key] = { ...summarize(after), flatMatched: 140, changed, raw: delta('exact'), oriented: delta('orientedExact') }
}
if (verify) assert.deepEqual(report.summary, summary)
else await writeFile(output, JSON.stringify({ ...report, summary }) + '\n', { flag: 'wx' })
console.log(JSON.stringify(summary, null, 2))
