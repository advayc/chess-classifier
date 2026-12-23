import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'
import { assisted, expand, groups, hash, makeImage } from './stress/images.mjs'
import { runWorker } from './transfer/worker-chrome.mjs'
import { runtime } from './transfer/worker.mjs'

const { values } = parseArgs({ options: {
  input: { type: 'string', default: 'out/camera/evaluation' },
  runtime: { type: 'string', default: 'public/runtime' },
  output: { type: 'string' }, baseline: { type: 'boolean' }, assisted: { type: 'boolean' },
  count: { type: 'string', default: '88' }, compare: { type: 'string' }, group: { type: 'string' },
} })
if (!values.output) throw new Error('Pass --output <stress-results.json>')
const count = Number(values.count)
assert(Number.isInteger(count) && count > 0 && count <= 88)
assert(!(values.baseline && values.assisted), '0.5 lacks manual corners')
if (values.group) assert(groups.includes(values.group), 'Expected one of ' + groups.join(', '))
const archive = JSON.parse(await readFile(new URL('../../docs/vision/photo/results.json', import.meta.url)))
assert.deepEqual(archive.rows.photos.map(r => r.expected), archive.rows.crops.map(r => r.expected))
const baseline = values.compare && JSON.parse(await readFile(values.compare))
if (baseline) assert.deepEqual(baseline.assets, archive.photo)

async function historical() {
  const assets = new Map()
  for (const [file, digest] of Object.entries(archive.photo)) {
    const bytes = await readFile(join(values.runtime, file))
    assert.equal(hash(bytes), digest, 'Expected the published 0.5 runtime for ' + file)
    const type = file.endsWith('.onnx') ? 'application/octet-stream'
      : file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript'
    assets.set('/runtime/' + file, [type, bytes])
  }
  return { assets, hashes: archive.photo }
}

const rotate = board => Array.from(board, (_, i) => board[(7 - i % 8) * 8 + (i >> 3)]).join('')

function measure(image, reply) {
  const { source, sha256, expected, hidden } = image
  const result = reply.result
  const placement = result?.placement ?? null
  const unknown = result?.unknown ?? []
  const visible = 64 - hidden.length
  assert.equal(Boolean(placement), reply.type === 'result')
  let board = placement ? expand(placement) : '?'.repeat(64)
  assert.equal(board.length, 64)
  assert(unknown.every(i => Number.isInteger(i) && i >= 0 && i < 64))
  board = [...board].map((label, i) => unknown.includes(i) ? '?' : label).join('')
  const reference = expand(expected)
  const closeCalls = []
  if (!values.baseline && result) {
    result.detection.tiles.forEach(({ alternative }, i) => {
      if (!alternative) return
      const index = result.orientation === 'black' ? 63 - i : i
      assert(!unknown.includes(index))
      closeCalls.push({ index, label: alternative.piece || '.' })
    })
  }
  const rescues = closeCalls.filter(({ index, label }) => !hidden.includes(index) && label === reference[index]).length
  const scores = []
  for (let turn = 0; turn < 4; turn++) {
    scores.push([...board].filter((c, i) => !hidden.includes(i) && c === reference[i]).length)
    board = rotate(board)
  }
  return {
    source, sha256, expected, placement, hidden, unknown,
    ...(!values.baseline && { closeCalls, rescues }),
    visible, correct: scores[0], correctAnyRotation: Math.max(...scores),
    hiddenUnknown: hidden.filter(i => unknown.includes(i)).length,
    reliable: result?.reliable ?? false,
  }
}

function summarize(rows) {
  const sum = key => rows.reduce((n, row) => n + row[key], 0)
  const n = predicate => rows.filter(predicate).length
  return {
    ...(!values.baseline && { closeCalls: rows.reduce((n, r) => n + r.closeCalls.length, 0), secondChoiceCorrect: sum('rescues') }),
    images: rows.length, missed: n(r => !r.placement),
    exact: n(r => r.correct === 64), exactAnyRotation: n(r => r.correctAnyRotation === 64),
    visible: sum('visible'), correct: sum('correct'), correctAnyRotation: sum('correctAnyRotation'),
    visibleExact: n(r => r.correct === r.visible),
    visibleExactAnyRotation: n(r => r.correctAnyRotation === r.visible),
    hidden: rows.length * 64 - sum('visible'), hiddenUnknown: sum('hiddenUnknown'),
    reliable: n(r => r.reliable), reliableWrong: n(r => r.reliable && r.correct !== 64),
  }
}

sharp.concurrency(1)
const { assets, hashes } = values.baseline ? await historical() : await runtime(values.runtime, true)
const report = {
  assets: hashes, sharp: sharp.versions.sharp, vips: sharp.versions.vips,
  browser: null, summary: {}, rows: {},
}
for (const group of values.group ? [values.group] : groups) {
  const images = []
  for (let i = 0; i < count; i++) images.push(await makeImage(values.input, archive, group, i))
  if (baseline) {
    const identity = ({ source, sha256, expected, hidden }) => ({ source, sha256, expected, hidden })
    assert.deepEqual(images.map(identity), baseline.rows[group].slice(0, count).map(identity), group)
    assert.equal(report.sharp, baseline.sharp)
    assert.equal(report.vips, baseline.vips)
  }
  const modes = values.assisted && assisted.includes(group) ? ['auto', 'corners'] : ['auto']
  for (const mode of modes) {
    const name = mode === 'auto' ? group : group + 'Corners'
    const files = images.map(({ file, bytes, format, photoCorners }) =>
      ({ file, bytes, format, photoCorners: mode === 'corners' ? photoCorners : undefined }))
    const { browser, replies } = await runWorker(values.input, assets, files, { photo: true })
    if (baseline) assert.equal(browser, baseline.browser)
    if (report.browser) assert.equal(report.browser, browser)
    report.browser = browser
    assert.equal(replies.length, images.length)
    const rows = replies.map((reply, i) => {
      assert.equal(reply.id, i)
      return measure(images[i], reply)
    })
    if (values.baseline && group === 'clean') {
      rows.forEach((row, i) => assert.equal(row.placement, archive.rows.photos[i].photo.placement))
    }
    report.rows[name] = rows
    report.summary[name] = summarize(rows)
    console.log(name, JSON.stringify(report.summary[name]))
  }
}
await writeFile(values.output, JSON.stringify(report, null, 2) + '\n')
