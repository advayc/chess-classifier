import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkSelection } from './release.mjs'

const shards = { a: { tiles: 192 }, sprites: { tiles: 64 }, val: { tiles: 320 } }
const network = {
  corpus: ['a', 'sprites'], configuration: { epochs: 5 }, selectedEpoch: 4, tiles: 256, validation: 'val',
}
const history = [[3, 3, 0], [2, 6, 0], [2, 4, 1], [2, 4, 0], [2, 4, 0]].map(
  ([board_errors, tile_errors, unflagged_errors], i) => ({
    board_errors, tile_errors, unflagged_errors, epoch: i + 1, best_epoch: Math.min(i + 1, 4), boards: 5,
  }),
)

test('checkpoint selection ranks grayscale boards, squares and unflagged boards, keeping the first tie', () => {
  checkSelection(network, history, shards)
  assert.throws(() => checkSelection({ ...network, selectedEpoch: 5 }, history, shards))
  assert.throws(() => checkSelection(network, history.with(1, { ...history[1], best_epoch: 1 }), shards))
  assert.throws(() => checkSelection(network, history.slice(1), shards))
})

test('reject inconsistent input totals or a validation shard in the training list', () => {
  assert.throws(() => checkSelection({ ...network, tiles: 255 }, history, shards))
  assert.throws(() => checkSelection({ ...network, corpus: ['val'], tiles: 320 }, history, shards))
  assert.throws(() => checkSelection({ ...network, corpus: ['a', 'a'], tiles: 384 }, history, shards))
  assert.throws(() => checkSelection(network, history, { ...shards, val: { tiles: 256 } }))
})
