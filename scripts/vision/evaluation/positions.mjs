// New screenshots can still show a familiar opening. Check placement overlap with
// every rendered training and validation board, including the reverse viewpoint.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { LABELS } from '../../../packages/bettertile/board.js'

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

// ONNX stores metadata strings as UTF-8. Check the digest written by the
// trainer before accepting a list of shards for the overlap calculation.
export function checkManifest(model, modelSha256, manifest) {
  assert.equal(sha256(model), modelSha256, 'Different model from the evaluated reader')
  assert.ok(model.includes('training-tensors.json sha256:' + sha256(manifest)),
    'Training manifest does not match the evaluated model')
}

const canonical = labels => {
  const reversed = [...labels].reverse().join('')
  return labels < reversed ? labels : reversed
}

export function trainingPositions(bytes) {
  assert.ok(bytes.length && bytes.length % 64 === 0, 'Incomplete board labels')
  const seen = new Set()
  for (let i = 0; i < bytes.length; i += 64) {
    // Training tensors run from bottom to top. FEN runs from top to bottom.
    let labels = ''
    for (let row = 7; row >= 0; row--) {
      for (let col = 0; col < 8; col++) labels += LABELS[bytes[i + 8 * row + col]]
    }
    assert.equal(labels.length, 64, 'Invalid label')
    seen.add(canonical(labels))
  }
  return seen
}

export function audit(rows, seen) {
  const novel = []
  const distinct = new Set()
  for (const row of rows) {
    const labels = row.expected.placement.replaceAll('/', '').replace(/[1-8]/g, n => '1'.repeat(Number(n)))
    assert.equal(labels.length, 64)
    const key = canonical(labels)
    if (!seen.has(key)) novel.push(row)
    distinct.add(key)
  }
  const failures = (key, direct) => novel.filter(r => !(direct ? r[key].known : r[key]).exact).length
  return {
    images: rows.length, distinctPlacements: distinct.size, repeatedFromCorpus: rows.length - novel.length,
    novelImages: novel.length, distinctNovelPlacements: [...distinct].filter(key => !seen.has(key)).length,
    novelFailures: { baseline: failures('baseline'), candidate: failures('candidate') },
    novelKnownCropFailures: { baseline: failures('baseline', true), candidate: failures('candidate', true) },
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [directory, corpus, model] = process.argv.slice(2)
  if (!directory || !corpus) throw new Error('Pass the results directory and training corpus directory')
  const manifest = await readFile(join(directory, 'training-tensors.json'))
  const summary = JSON.parse(await readFile(join(directory, 'summary.json')))
  const modelSha256 = summary.run.candidate.sha256
  const bytes = await readFile(model ?? fileURLToPath(import.meta.resolve('@advayc/bettertile/model')))
  checkManifest(bytes, modelSha256, manifest)
  const known = new Set()
  const shards = []
  for (const [name, info] of Object.entries(JSON.parse(manifest))) {
    if (name === 'sprites' || name === 'raised') continue
    assert.match(name, /^(val|train-[a-z-]+)$/)
    const bytes = await readFile(join(corpus, name, 'site-labels.u8'))
    assert.equal(sha256(bytes), info.sha256['site-labels.u8'], `Mismatched labels for ${name}`)
    for (const key of trainingPositions(bytes)) known.add(key)
    shards.push(name)
  }
  assert.ok(shards.includes('val') && shards.includes('train-a'))
  const archive = await readFile(join(directory, 'rows.jsonl.gz'))
  assert.equal(sha256(archive), summary.rowsSha256)
  const rows = gunzipSync(archive).toString('utf8').trim().split('\n').map(line => JSON.parse(line))
  const primary = rows.filter(row => row.group === 'seen' || row.group === 'busy')
  assert.equal(primary.length, summary.primary.boards)
  console.log(JSON.stringify({
    rowsSha256: summary.rowsSha256, modelSha256, manifestSha256: sha256(manifest), shards,
    corpusDistinctPlacements: known.size, primary: audit(primary, known),
  }, null, 2))
}
