// Link the evaluated reader to this checkout and to both training histories.
// Run after verify.mjs. No model inference or training data download is needed.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { checkManifest } from './positions.mjs'

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

export function checkSelection(network, history, shards) {
  const { corpus, configuration, selectedEpoch, tiles, validation } = network
  assert.equal(validation, 'val')
  assert.ok(corpus.length > 0 && !corpus.includes(validation))
  assert.equal(new Set(corpus).size, corpus.length)
  assert.equal(corpus.reduce((n, name) => n + shards[name].tiles, 0), tiles)
  assert.equal(history.length, configuration.epochs)
  let best
  for (const [i, row] of history.entries()) {
    assert.equal(row.epoch, i + 1)
    assert.equal(row.boards * 64, shards.val.tiles)
    for (const count of [row.board_errors, row.tile_errors, row.unflagged_errors]) {
      assert.ok(Number.isInteger(count) && count >= 0)
    }
    assert.ok(row.unflagged_errors <= row.board_errors && row.board_errors <= row.boards)
    assert.ok(row.board_errors <= row.tile_errors && row.tile_errors <= 64 * row.board_errors)
    // Same lexicographic choice as train_board.py. Keep the first exact tie.
    if (!best || (row.board_errors - best.board_errors || row.tile_errors - best.tile_errors ||
      row.unflagged_errors - best.unflagged_errors) < 0) best = row
    assert.equal(row.best_epoch, best.epoch)
  }
  assert.equal(best.epoch, selectedEpoch)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2] ?? 'docs/vision/v4'
  const pkg = fileURLToPath(new URL('../../../packages/bettertile/', import.meta.url))
  const read = name => readFile(join(folder, name))
  const summary = JSON.parse(await read('summary.json'))
  const { run: { candidate }, rowsSha256 } = summary
  const training = JSON.parse(await read('training.json'))
  const manifest = await read('training-tensors.json')
  const metadata = JSON.parse(await readFile(join(pkg, 'package.json')))
  const model = await readFile(join(pkg, metadata.exports['./model']))
  assert.equal(metadata.version, candidate.version)
  assert.equal(model.length, candidate.bytes)
  checkManifest(model, candidate.sha256, manifest)
  assert.equal(training.modelSha256, candidate.sha256)
  assert.equal(training.manifestSha256, sha256(manifest))
  const sources = (await readdir(pkg)).filter(f => f.endsWith('.js')).sort()
  assert.deepEqual(sources, Object.keys(candidate.sources).sort())
  for (const file of sources) assert.equal(sha256(await readFile(join(pkg, file))), candidate.sources[file], file)
  assert.equal(training.coordinateWeightsSha256, candidate.sources['coordinate-weights.js'])
  assert.deepEqual(training.networks.map(n => n.role), ['primary', 'auxiliary'])
  for (const network of training.networks) {
    assert.equal(network.history, network.role + '.json')
    const history = await read(network.history)
    assert.equal(sha256(history), network.historySha256)
    checkSelection(network, JSON.parse(history), JSON.parse(manifest))
  }
  const positions = JSON.parse(await read('positions.json'))
  assert.equal(positions.modelSha256, candidate.sha256)
  assert.equal(positions.manifestSha256, sha256(manifest))
  assert.equal(positions.rowsSha256, rowsSha256)
  const { rowsSha256: intervalHash, ...intervals } = JSON.parse(await read('intervals.json'))
  assert.equal(intervalHash, rowsSha256)

  // The README, app replay and films use the compact primary report. Check it
  // against the completed archive, including the exact bytes of the example.
  const packed = await read('rows.jsonl.gz')
  assert.equal(sha256(packed), rowsSha256)
  const lines = gunzipSync(packed).toString('utf8').split('\n').slice(0, summary.primary.boards)
  const measurements = JSON.parse(await read('measurements.json'))
  const example = JSON.parse(lines.find(line => JSON.parse(line).id === measurements.example.id))
  assert.equal(sha256(await read('example.jpg')), example.sha256)
  assert.deepEqual(measurements, {
    primaryRowsSha256: sha256(lines.join('\n') + '\n'),
    environment: summary.run.environment,
    primary: summary.primary,
    groups: { seen: summary.groups.seen, busy: summary.groups.busy },
    color: summary.rgbShadow.primary,
    positions: positions.primary, intervals, example,
  })
  console.log('Verified reader, model, manifest, checkpoint selections, published measurements and example.')
}
