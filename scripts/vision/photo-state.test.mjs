import assert from 'node:assert/strict'
import test from 'node:test'
import { correctOrientation, editPosition, editSquares, initialBoard, readBoard } from '../../src/components/position/position-state.ts'

test('unseen squares survive metadata edits, rotate with the pieces and require explicit correction', () => {
  const scan = {
    placement: 'r3k3/8/8/8/8/8/8/4K3', orientation: 'white',
    uncertain: [0, 1, 60], unknown: [0, 1],
  }
  const state = readBoard(initialBoard(), scan)
  assert.equal(state.position.squares[0], '')
  assert.deepEqual([...state.unknown], [0, 1])
  const next = correctOrientation(editPosition(state, { turn: 'b' }))
  assert.deepEqual([...next.unknown], [63, 62])
  const fixed = editSquares(next, { h1: 'R' })
  assert.deepEqual([...fixed.unknown], [62])
  assert.equal(fixed.position.squares[63], 'R')
  const done = editSquares(fixed, { g1: '' })
  assert.equal(done.unknown, undefined)
  assert.deepEqual([...done.uncertain], [3])
  assert.deepEqual([...state.unknown], [0, 1])
})

test('a non-game position remains available to edit', () => {
  const scan = { placement: '8/8/8/8/8/8/8/8', orientation: 'white', uncertain: [] }
  const state = readBoard(initialBoard(), scan)
  assert.equal(state.position.squares.filter(Boolean).length, 0)
  const edited = editSquares(state, { a8: 'K', b8: 'K' })
  assert.deepEqual(edited.position.squares.slice(0, 2), ['K', 'K'])
})
