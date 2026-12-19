// Audit saved reports without loading either model or starting a browser.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { scorePlacement } from '../evaluation/metrics.mjs'
import { sha256 } from '../evaluation/scenes.mjs'
import { pairedSummary } from './pair-worker.mjs'
import { makePlan } from './plan.mjs'
import { report } from './run.mjs'
import { summarize, workerImage } from './worker.mjs'

const digest = /^[a-f0-9]{64}$/
const rotate = (raw, side) => side === 'black' ? [...raw].reverse().join('') : raw
function check(actual, fields, id) {
  for (const [key, expected] of Object.entries(fields)) assert.deepEqual(actual[key], expected, id + ' ' + key)
}

function placement(row, read) {
  if (read.placement !== null) {
    const ranks = read.placement.split('/')
    assert.equal(ranks.length, 8, row.id)
    for (const rank of ranks) {
      assert.match(rank, /^[KQRBNPkqrbnp1-8]+$/, row.id)
      assert.equal(rank.replace(/[1-8]/g, n => '.'.repeat(Number(n))).length, 8, row.id)
    }
  }
  check(read, { ...scorePlacement(read.placement, row.raw), exact: read.placement === row.raw }, row.id)
}

function scan(row, read, node = false) {
  placement(row, read)
  const missed = read.placement === null
  const orientationCorrect = read.orientation === row.orientation
  const orientedPlacement = rotate(read.placement, read.orientation)
  check(read, {
    missed, orientationCorrect, orientedPlacement, orientedExact: orientationCorrect && orientedPlacement === row.placement,
  }, row.id)
  assert.equal(typeof read.orientationUncertain, 'boolean', row.id)
  assert.equal(typeof read.reliable, 'boolean', row.id)
  if (missed) {
    check(read, { orientation: null, orientationUncertain: false, uncertain: null, reliable: false }, row.id)
    if (!node) assert.match(read.error, /find a complete board/, row.id)
  } else {
    assert.ok(['white', 'black'].includes(read.orientation), row.id)
    assert.ok(Array.isArray(read.uncertain) && read.uncertain.every(i => Number.isInteger(i) && i >= 0 && i < 64), row.id)
    assert.equal(new Set(read.uncertain).size, read.uncertain.length, row.id)
    assert.ok(!read.reliable || !read.uncertain.length, row.id)
    if (!node) assert.equal(read.error, null, row.id)
  }
  if (node) {
    assert.equal(typeof read.plausible, 'boolean', row.id)
    assert.equal(read.reliable, !missed && read.plausible && !read.uncertain.length, row.id)
    assert.ok(read.direct.placement, row.id)
    placement(row, read.direct)
  }
}

function assets(files, reader) {
  const models = Object.keys(files).filter(name => name.endsWith('.onnx'))
  assert.equal(models.length, 1)
  assert.equal(files[models[0]], reader.sha256)
  for (const file of [models[0], 'position-vision.js', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
    assert.match(files[file], digest, file)
  }
}

export async function verifyReports({ plan, source, full, small, pair }, images) {
  const { protocol, rows, summary } = JSON.parse(source)
  const { suite, baseline, candidate } = protocol
  check(protocol, { planSha256: plan.hash, threads: 1 }, 'capture')
  check(baseline, { version: '0.3.0', sha256: '38ce0f8aa72ab0cc018638892e5788b4ecd568936311d217a08cf2817326732a' }, 'baseline')
  if (suite === 'cohort') {
    assert.match(candidate.version, /^0\.4\./)
    assert.notEqual(candidate.sha256, baseline.sha256)
  }
  assert.equal(rows.length, plan.rows.length)
  assert.equal(new Set(rows.map(row => row.sha256)).size, rows.length, 'Duplicate capture')
  for (const worker of [full, small, pair]) {
    assert.equal(worker.rows.length, rows.length)
    check(worker.protocol, { suite, planSha256: plan.hash, sourceSummarySha256: sha256(source), crop: false }, 'worker')
  }
  const files = full.protocol.assets
  assets(files, candidate)
  for (const worker of [full, small]) {
    check(worker.protocol, { candidate, assets: files, entry: 'position-vision.js', timing: false }, 'replay')
  }
  assert.equal(full.protocol.compression, undefined)
  check(small.protocol.compression, {
    maxBoardSide: 192, resize: { fit: 'fill', kernel: 'lanczos3' }, jpeg: { quality: 62, chromaSubsampling: '4:2:0' },
  }, 'compression')
  const timed = pair.protocol
  check(timed, { warmupPairs: 4, rounds: 1, threadsPerWorker: 1 }, 'paired')
  assert.match(timed.timing, /performance\.now\(\) from scan postMessage through the terminal reply/)
  check(timed.candidate, { ...candidate, assets: files }, 'paired candidate')
  assert.match(timed.candidate.workerSourceSha256, digest)
  check(timed.baseline, {
    ...baseline, revision: '93787747445eec7cad204208460a4be42f3c1848',
    workerSourceSha256: '0ad51e607ea2d002ac9ed4fc8047768705a0cce682fea0720c693aa2e0c42248',
  }, 'paired baseline')
  assets(timed.baseline.assets, baseline)
  for (const name of ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
    assert.equal(timed.baseline.assets[name], files[name], name)
  }

  const readers = rows[0].rgb ? ['baseline', 'candidate', 'rgb'] : ['baseline', 'candidate']
  for (const [i, row] of plan.rows.entries()) {
    const capture = rows[i], app = full.rows[i], jpeg = small.rows[i], both = pair.rows[i]
    const { id, dpr, format, geometry: g, orientation, phase, layout } = row
    const file = basename(id) + (format === 'png' ? '.png' : '.jpg')
    const { width, height, sha256: hash } = capture
    assert.match(hash, digest, id)
    assert.ok(Number.isInteger(width) && Number.isInteger(height), id)
    assert.ok(Math.abs(width - g.width * dpr) <= 1 && Math.abs(height - g.height * dpr) <= 1, id)
    assert.equal(rotate(row.placement, orientation), row.raw, id)
    check(capture, {
      id, file, dpr, format, orientation, phase, layout, annotation: row.annotated ? 'annotated' : 'ordinary',
      artwork: row.pieces.startsWith('3d_') ? '3D' : '2D', labeled: row.coordinates ? 'coordinates' : 'unlabeled',
      bounds: { x0: g.x * dpr, y0: g.y * dpr, x1: (g.x + g.side) * dpr, y1: (g.y + g.side) * dpr },
    }, id)
    assert.equal(Boolean(capture.rgb), Boolean(rows[0].rgb), id)
    for (const key of readers) scan(row, capture[key], true)
    assert.equal(capture.baseline.orientationUncertain, false, id)
    const original = { file, width, height, sha256: hash }
    for (const read of [app, both]) check(read, { id, ...original }, id)
    const scale = Math.min(1, 192 / (g.side * dpr))
    check(jpeg, {
      id, source: original, file: basename(id) + '-small.jpg', width: Math.round(width * scale), height: Math.round(height * scale),
    }, id)
    assert.match(jpeg.sha256, digest, id)
    if (images) {
      const image = await workerImage(row, capture, await readFile(join(images, file)), true)
      assert.equal(image.sha256, jpeg.sha256, jpeg.file)
    }
    scan(row, app)
    scan(row, jpeg)
    assert.equal(both.first, i % 2 ? 'candidate' : 'baseline', id)
    for (const key of ['baseline', 'candidate']) {
      const { ms, sourceId, ...read } = both[key]
      assert.equal(sourceId, 2 * (i + timed.warmupPairs) + Number(key !== both.first), id)
      assert.ok(Number.isFinite(ms) && ms > 0 && Number(ms.toFixed(4)) === ms, id)
      if (key === 'baseline') {
        scan(row, read)
        assert.equal(read.orientationUncertain, false, id)
      } else {
        // The untimed replay of this same worker and file must agree on every field.
        assert.deepEqual({ id, ...original, ...read }, app, id)
      }
    }
  }
  assert.deepEqual(summary, report(rows), 'Capture totals or subgroups')
  for (const worker of [full, small]) assert.deepEqual(worker.summary, summarize(worker.rows), 'Worker totals')
  assert.deepEqual(pair.summary, pairedSummary(pair.rows), 'Paired totals or timings')
  const mean = key => Number((pair.rows.reduce((sum, r) => sum + r[key].ms, 0) / rows.length).toFixed(4))
  return { suite, boards: rows.length, meanMs: { baseline: mean('baseline'), candidate: mean('candidate') }, ...pair.summary.paired }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [directory, images] = process.argv.slice(2)
  if (!directory) throw new Error('Pass the transfer directory and optionally the original images directory')
  const read = name => readFile(join(directory, name + '.json'))
  const source = await read('summary')
  const plan = makePlan(JSON.parse(source).protocol.suite)
  assert.equal(sha256(await read('plan')), plan.hash, 'Changed transfer plan')
  const worker = async name => JSON.parse(await read(name))
  const result = await verifyReports({
    plan, source, full: await worker('worker'), small: await worker('worker-compressed'), pair: await worker('worker-paired'),
  }, images)
  console.log('Verified transfer reports', result)
}
