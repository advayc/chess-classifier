// These checks work on a downloaded archive without installing the renderer.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'

export const sha256 = data => createHash('sha256').update(data).digest('hex')

export function sourceName({ id, jpeg }) {
  const suffix = id.endsWith('.png') || id.endsWith('.bin') ? '' : jpeg ? '.jpg' : '.png'
  return basename(id) + suffix
}

export function checkSource(row, run) {
  assert.match(row.sha256, /^[a-f0-9]{64}$/, 'Invalid source digest for ' + row.id)
  if (!row.expected) return
  if (run.schemaVersion >= 3 || 'orientationUncertain' in row.baseline) {
    assert.equal(row.baseline.orientationUncertain, false, 'Unexpected 0.3 orientation warning on ' + row.id)
    for (const scan of [row.candidate, row.rgbShadow].filter(Boolean)) {
      assert.equal(typeof scan.orientationUncertain, 'boolean', 'Missing orientation status on ' + row.id)
      if (!scan.placement) assert.equal(scan.orientationUncertain, false, row.id)
    }
  }
}

export async function checkImage(directory, row) {
  const bytes = await readFile(join(directory, sourceName(row)))
  assert.equal(sha256(bytes), row.sha256, 'Changed image for ' + row.id)
}

export const rotate = (placement, side) => side === 'black' ? [...placement].reverse().join('') : placement

export function checkPlacement(placement, id) {
  const ranks = placement.split('/')
  assert.equal(ranks.length, 8, id)
  for (const rank of ranks) {
    assert.match(rank, /^[1-8prnbqk]+$/i, id)
    assert.doesNotMatch(rank, /\d\d/, id)
    assert.equal(rank.replace(/\d/g, digit => '.'.repeat(Number(digit))).length, 8, id)
  }
}

// Recompute the unassisted orientation so a stale value cannot look like
// a correction by the coordinate reader.
function pawnSide(placement) {
  const ranks = placement.split('/')
  const average = piece => {
    const rows = ranks.flatMap((rank, i) => [...rank].filter(p => p === piece).map(() => i))
    return rows.length ? rows.reduce((a, b) => a + b) / rows.length : null
  }
  const white = average('P'), black = average('p')
  return white !== null && black !== null && white < black ? 'black' : 'white'
}

export function checkRead({ id, seed }, scan, cutoff, confidences) {
  assert.equal(scan.missed, seed === undefined ? !scan.plausible : !scan.placement, id)
  assert.equal(typeof scan.plausible, 'boolean', id)
  if (scan.placement === null) {
    assert.equal(scan.reliable, false, id)
    assert.equal(scan.plausible, false, id)
    for (const key of ['orientation', 'pawnOrientation', 'orientedPlacement', 'corners', 'minConfidence', 'uncertain']) {
      assert.equal(scan[key], null, id)
    }
    if (confidences) assert.equal(scan.confidences, null, id)
    return
  }
  checkPlacement(scan.placement, id)
  assert.ok(['white', 'black'].includes(scan.orientation), id)
  assert.equal(scan.pawnOrientation, pawnSide(scan.placement), id)
  assert.equal(rotate(scan.placement, scan.orientation), scan.orientedPlacement, id)
  assert.ok(Number.isFinite(scan.minConfidence) && scan.minConfidence >= 0 && scan.minConfidence <= 1, id)
  assert.ok(Array.isArray(scan.uncertain), id)
  let last = -1
  for (const i of scan.uncertain) {
    assert.ok(Number.isInteger(i) && i > last && i < 64, id)
    last = i
  }
  assert.equal(scan.reliable, scan.plausible && scan.uncertain.length === 0, id)
  // A rounded score at the cutoff can come from either side of the full-precision threshold.
  const threshold = cutoff === undefined ? undefined : Number(cutoff.toFixed(4))
  if (threshold !== undefined && scan.minConfidence !== threshold) {
    assert.equal(scan.uncertain.length > 0, scan.minConfidence < threshold, id)
  }
  if (confidences) {
    assert.equal(scan.confidences.length, 64, id)
    assert.equal(Math.min(...scan.confidences), scan.minConfidence, id)
    for (const [i, p] of scan.confidences.entries()) {
      assert.ok(Number.isFinite(p) && p >= 0 && p <= 1, id)
      if (p !== threshold) assert.equal(scan.uncertain.includes(i), p < threshold, id)
    }
  }
}
