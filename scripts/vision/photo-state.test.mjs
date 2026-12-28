import assert from 'node:assert/strict'
import test from 'node:test'
import { fromFenInput } from '../../src/position.ts'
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

test('a matching rescan preserves the undo of a board correction, a new file does not', () => {
  const scan = { placement: 'r3k2r/8/8/3pP3/8/8/8/R3K2R', orientation: 'white', orientationUncertain: true, uncertain: [] }
  const start = editPosition(readBoard(initialBoard(), scan), { castling: 'Kq', ep: 'd6' })
  const turned = correctOrientation(start)
  const rescan = readBoard(turned, scan, turned.orientation)
  assert.deepEqual(correctOrientation(rescan).position, start.position)
  assert.equal(readBoard(turned, scan).undoRotation, undefined)
})

test('FEN input rejects zero-length gaps and ambiguous castling fields', () => {
  assert.ok(fromFenInput('7k/8/8/8/8/8/8/7K0 w - - 0 1').error)
  const fen = rights => fromFenInput(`r3k2r/8/8/8/8/8/8/R3K2R w ${rights} - 0 01`)
  for (const rights of ['KK', 'K-K', '--']) assert.ok(fen(rights).error)
  for (const rights of ['qkQK', '-']) assert.ok(fen(rights).chess)
})
