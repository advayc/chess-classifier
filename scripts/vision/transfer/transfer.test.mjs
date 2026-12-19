import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { sha256 } from '../evaluation/scenes.mjs'
import { makePlan } from './plan.mjs'
import { render } from './render.mjs'
import { options, report } from './run.mjs'

const smoke = makePlan('development')

test('only an explicit --cohort requests the 156-board run, always in full', () => {
  const args = ['--baseline', 'base', '--out', 'results']
  assert.equal(options(args).suite, 'development')
  assert.equal(options([...args, '--cohort']).suite, 'cohort')
  assert.equal(options([...args, '--original-layout'])['original-layout'], true)
  assert.throws(() => options(['--out', 'results']))
  assert.throws(() => options(['--baseline', 'base']))
  assert.throws(() => options([...args, '--cohort', '--count', '8']))
  assert.throws(() => options([...args, '--cohort', '--probe']))
})

test('exact frozen game manifests, including disjoint development cases', () => {
  // No cohort image is rendered or scored by this test.
  const cohort = makePlan('cohort')
  assert.equal(sha256(smoke.text), '2bd79bb5879b0497f10573ff6f4e10d604c98eaff20e8e0cda909fa111777dd1')
  assert.equal(sha256(cohort.text), '666c6f593319352e8bec9948cafeb7101fdfb59e1a996234b140b2c38f32788c')
  assert.equal(smoke.rows.length, 8)
  assert.equal(cohort.rows.length, 156)
  assert.equal(new Set([...smoke.rows, ...cohort.rows].map(row => row.placement)).size, 164)
  const styles = Object.groupBy(cohort.rows, row => row.pieces)
  assert.equal(Object.keys(styles).length, 39)
  for (const rows of Object.values(styles)) {
    for (const key of ['layout', 'phase', 'dpr', 'theme']) assert.equal(new Set(rows.map(row => row[key])).size, 4)
    assert.equal(new Set(rows.map(row => row.orientation + row.annotated)).size, 4)
  }
})

test('a reliable raw placement can still be oriented incorrectly', () => {
  const baseline = {
    exact: true, orientationCorrect: false, orientedExact: false, reliable: true, tilesCorrect: 64,
    direct: { exact: true, tilesCorrect: 64 },
  }
  const candidate = { ...baseline, orientationCorrect: true, orientedExact: true }
  const { all } = report([{ baseline, candidate }])
  assert.equal(all.baseline.reliableWrongRaw, 0)
  assert.equal(all.baseline.reliableWrongOriented, 1)
  assert.equal(all.changes.candidate.raw.recovered, 0)
  assert.equal(all.changes.candidate.oriented.recovered, 1)
})

test('the current and original layouts reproduce their respective development captures', {
  skip: !process.env.CHROME_BIN && 'Set CHROME_BIN to run the offline rendering test',
}, async t => {
  const parent = fileURLToPath(new URL('../../../out/transfer-portable/', import.meta.url))
  await mkdir(parent, { recursive: true })
  const current = new Map()
  for (const originalLayout of [false, true]) {
    const out = await mkdtemp(join(parent, 'smoke-'))
    t.after(() => rm(out, { recursive: true, force: true }))
    const { images, browser } = await render(smoke, out, { originalLayout })
    assert.equal(images.length, 8)
    for (const [i, image] of images.entries()) {
      assert.equal(sha256(await readFile(join(out, 'images', image.file))), image.sha256)
      if (!originalLayout) current.set(image.id, image.sha256)
      else if (!smoke.rows[i].pieces.startsWith('3d_')) assert.equal(image.sha256, current.get(image.id), image.id)
    }
    const combined = sha256(images.map(image => image.sha256).join('\n'))
    if (browser.product === 'Chrome/159.0.8154.110' && process.platform === 'darwin' && process.arch === 'arm64') {
      assert.equal(combined, originalLayout
        ? 'd28bedb12ae4a99d67614933e68d5ff77a1bc739114e62692043422015f66138'
        : 'cadea2a3c18de9cefd66c224ce12ea47353ae5babab3084b3568f75469042567')
    } else {
      t.diagnostic(`Validated DOM and files. Different rasterizer (${browser.product}). Encoded image digest ${combined}`)
    }
  }
})
