import assert from 'node:assert/strict'
import test from 'node:test'
import { Chess, DEFAULT_POSITION } from 'chess.js'
import { positionKey, recordMove } from '../../src/game.ts'
import { checkPgnSource } from '../../src/pgn-client.ts'
import { MAX_PGN_BYTES } from '../../src/pgn-protocol.ts'
import { lineNotation, replayCandidates, replayLine } from '../../src/position.ts'
import { analyzeGame } from '../../src/review/analyze-game.ts'
import { classifyMove } from '../../src/review/classify.ts'
import { materialSacrifice } from '../../src/review/material.ts'

test('recorded games and previews agree on castling, en passant and black underpromotion', () => {
  for (const [fen, moves] of [
    [DEFAULT_POSITION, ['e4', 'a6', 'e5', 'd5', 'exd6']],
    ['4k2r/8/8/8/8/8/8/4K2R b Kk - 0 37', ['O-O']],
    ['4k3/8/8/8/8/8/p7/4K3 b - - 0 37', ['a1=N', 'Kf2']],
  ]) {
    const chess = new Chess(fen)
    const played = moves.map(san => recordMove(chess.move(san)))
    assert.equal(played[0].before, positionKey(fen))
    assert.equal(played.at(-1).fen, chess.fen())
    assert.deepEqual(replayLine(fen, played.map(move => move.uci)), played)
    if (moves[0] === 'a1=N') {
      assert.equal(played[0].uci, 'a2a1n')
      assert.equal(lineNotation(played), '37…a1=N 38.Kf2')
    }
  }
})

test('a noncanonical PGN starting position is normalized for the first search', async () => {
  const startFen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b qkQK e3 0 037'
  const chess = new Chess(startFen)
  const expected = chess.fen()
  const move = recordMove(chess.move('e5'))
  const engine = {
    evaluate({ fen, complete }) {
      assert.equal(fen, expected)
      complete({ lines: [{ pv: [move.uci], type: 'cp', score: 0 }], stopped: false })
    },
  }
  const analysis = analyzeGame(engine, { startFen, moves: [move] }, null)
  assert.equal((await analysis.next()).value.bestSan, 'e5')
})

test('reordered engine lines reuse only the legal prefix at the same root', () => {
  const fen = DEFAULT_POSITION
  const lines = replayCandidates(fen, [{ pv: ['e2e4', 'e7e5', 'g1f3'] }, { pv: ['d2d4', 'd7d5'] }])
  const next = [{ pv: ['d2d4'] }, { pv: ['e2e4', 'c7c5', 'g1f3', 'e1e8'] }]
  const updated = replayCandidates(fen, next, { fen, lines })
  assert.deepEqual(updated, replayCandidates(fen, next))
  assert.equal(updated[0].moves[0], lines[1].moves[0])
  assert.equal(lineNotation(updated[1].moves), '1.e4 c5 2.Nf3')
  assert.equal(lineNotation(lines[0].moves), '1.e4 e5 2.Nf3')
  const fresh = replayCandidates(fen.replace(/ 1$/, ' 37'), next, { fen, lines })
  assert.equal(lineNotation(fresh[0].moves), '37.d4')
})

test('only a potential brilliant move triggers sacrifice analysis', () => {
  const fen = '7k/8/8/3p4/8/3Q4/8/7K w - - 0 1'
  const moves = ['d3e4', 'd5e4', 'h1g1']
  assert.equal(materialSacrifice(fen, moves, 'w'), 9)
  assert.equal(materialSacrifice(fen, moves, 'b'), -9)
  assert.equal(materialSacrifice(fen, moves.slice(0, 2), 'w'), 0)
  const best = { playedUci: moves[0], bestUci: moves[0], bestWin: 0.6, playedWin: 0.6,
    materialSacrifice: () => assert.fail('unexpected replay') }
  assert.equal(classifyMove({ ...best, book: true }), 'book')
  assert.equal(classifyMove({ ...best, forced: true }), 'forced')
  assert.equal(classifyMove({ ...best, bestUci: 'd3d5', playedWin: 0.2 }), 'blunder')
  assert.equal(classifyMove({ ...best, materialSacrifice: () => 9 }), 'brilliant')
})

test('pasted and uploaded PGNs have the same UTF-8 byte limit', () => {
  const exact = 'é'.repeat(MAX_PGN_BYTES / 2)
  assert.equal(checkPgnSource(exact), null)
  assert.equal(checkPgnSource(exact + 'a'), checkPgnSource(new Blob([exact, 'a'])))
  assert.match(checkPgnSource(exact + 'a'), /5 MB/)
})
