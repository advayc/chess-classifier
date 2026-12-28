import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createTileClassifier, LABELS, readPhoto, rgbaToGray } from '@advayc/bettertile'
import sharp from 'sharp'
import { photoBoard } from '../landing/photo-board'
import results from '../../docs/vision/photo/results.json'
import training from '../../docs/vision/photo/training.json'

const out = 'out/report'
await mkdir(out, { recursive: true })
await copyFile('docs/vision/photo/report.tex', out + '/report.tex')
await sharp('public/mark.svg', { density: 1152 }).png().toFile(out + '/mark.png')
const photo = 'public/landing/board-photo.jpg'
await copyFile(photo, out + '/photo.jpg')
const { data, info } = await sharp(photo).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
await sharp(photo).extract({ left: 252, top: 252, width: 10, height: 10 }).grayscale()
  .resize(300, 300, { kernel: 'nearest' }).png().toFile(out + '/crossing.png')
const weights = await readFile('packages/bettertile/training/photo-v5.onnx')
assert.equal(createHash('sha256').update(weights).digest('hex'), results.photo['photo-v5.onnx'])
const model = await createTileClassifier(weights)
const passes: { tiles: Float32Array, scores: Float32Array }[] = []
const scan = await readPhoto(rgbaToGray(data, info.width, info.height), {
  ...model,
  async predict(tiles, options) {
    const scores = await model.predict(tiles, options)
    passes.push({ tiles, scores })
    return scores
  },
}).finally(() => model.dispose())
assert(scan)
assert.equal(scan.placement, 'r1b1kb1r/ppqp1ppp/2n1pn2/8/3NP3/2N3P1/PPP2P1P/R1BQKB1R')
const board = await photoBoard(scan.placement, 512)
await board.toColourspace('b-w').png().toFile(out + '/placement.png')
const flat = sharp(Buffer.from(scan.rectified.rgba), { raw: { width: 512, height: 512, channels: 4 } })
await flat.removeAlpha().png().toFile(out + '/flat.png')

const c8 = 7 * 8 + 2
const [views, shifts] = passes
assert.equal(passes.length, 2)
assert.equal(shifts.scores.length, 25 * LABELS.length, 'The example should retry only c8')
const bishop = LABELS.indexOf('b')
const rotations = []
for (let turn = 0; turn < 4; turn++) {
  const index = turn * 64 + c8
  rotations.push(views.scores[index * LABELS.length + bishop])
  const rgb = views.tiles.subarray(index * 3072, (index + 1) * 3072)
  await sharp(Buffer.from(rgb.map(v => Math.round(v * 255))), { raw: { width: 32, height: 32, channels: 3 } })
    .resize(256, 256, { kernel: 'nearest' }).grayscale().png().toFile(out + '/tile' + turn + '.png')
}
const average = (values: number[]) => values.reduce((a, b) => a + b) / values.length
const retry = average([...shifts.scores].filter((_, i) => i % LABELS.length === bishop))
const final = (average(rotations) + 2 * retry) / 3
assert(Math.abs(scan.confidences[c8] - final) < 1e-5)
const numbers = { north: rotations[0], east: rotations[1], south: rotations[2], west: rotations[3],
  initial: average(rotations), retry, final }
const macros = Object.entries(numbers).map(([key, value]) =>
  '\\newcommand{\\score' + key + '}{' + value.toFixed(4) + '}')
macros.push('\\newcommand{\\examplefen}{' + scan.placement + '}')
const stress = 'docs/vision/photo/v51/'
const current = JSON.parse(await readFile(stress + 'summary.json', 'utf8'))
const model51 = await readFile(new URL(import.meta.resolve('@advayc/bettertile/photo-model')))
assert.equal(createHash('sha256').update(model51).digest('hex'), current.assets['photo-v5-1.onnx'])
const inputs = {
  clean: 'Original photograph', light: 'Light compression', mild: 'Moderate degradation',
  severe: 'Severe degradation', rotation: 'Rotation', combined: 'Combined degradation',
  perspective: 'Simulated tilt', artificial: 'Composed position', incomplete: 'Cropped, automatic',
  incompleteCorners: 'Cropped, known corners',
}
const comparisons = Object.entries(inputs).map(([group, label]) => {
  const row = current.summary[group]
  assert.equal(row.images, 88)
  const baseline = current.baseline[group]?.visibleExact ?? '--'
  return [label, baseline, row.visibleExact, row.correct + '/' + row.visible].join(' & ') + ' \\\\'
})
assert.equal(current.summary.incompleteCorners.hiddenUnknown, 1056)
macros.push('\\newcommand{\\comparisonrows}{%\n' + comparisons.join('\n') + '}')
for (const [file, macro] of [['training', 'bestepoch'], ['optical', 'opticalepoch']]) {
  const history = JSON.parse(await readFile(stress + file + '.json', 'utf8')).history as { epoch: number, score: number }[]
  assert.equal(history.length, 48)
  const winner = history.reduce((a, b) => a.score >= b.score ? a : b)
  macros.push('\\newcommand{\\' + macro + '}{' + winner.epoch + '}')
}
await writeFile(out + '/example.tex', macros.join('\n'))

const points = training.history.map(({ epoch, correct }) =>
  [16 + (epoch - 1) * 31, 12 + (2560 - correct) * 0.65].join(','))
const best = training.history.reduce((a, b) => a.correct >= b.correct ? a : b)
assert.equal(best.epoch, 30)
const curve = `<svg xmlns="http://www.w3.org/2000/svg" width="993" height="198">
  <path stroke="#bbbbbb" stroke-width="2" d="M16 12H977M16 95.2H977M16 178.4H977"/>
  <polyline points="${points.join(' ')}" fill="none" stroke="#222222" stroke-width="5" stroke-linejoin="round"/>
  ${points.map((p, i) => {
    const [x, y] = p.split(',')
    return `<circle cx="${x}" cy="${y}" r="${i + 1 === best.epoch ? 10 : 4}" fill="#111111"/>`
  }).join('')}
</svg>`
await sharp(Buffer.from(curve), { density: 144 }).png().toFile(out + '/training.png')
await rm(out + '/report.log', { force: true })
await rm(out + '/report.pdf', { force: true })
execFileSync('tectonic', [...process.argv.slice(2), '--keep-logs', 'report.tex'], { cwd: out, stdio: 'inherit' })
const log = await readFile(out + '/report.log', 'utf8')
assert.doesNotMatch(log, /Overfull|Missing character:|undefined references|undefined citations/i)
assert.match(log, /Output written on report.xdv \(8 pages,/)
assert((await stat(out + '/report.pdf')).size > 0, 'Tectonic produced an empty report')
await copyFile(out + '/report.pdf', 'public/docs/bettertile-report.pdf')
