// These checks work on a downloaded archive without installing the renderer.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'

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
  assert.equal(createHash('sha256').update(bytes).digest('hex'), row.sha256, 'Changed image for ' + row.id)
}
