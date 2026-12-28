// GitHub can switch between the two layouts with <picture>. Both use the same paired reads.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { gunzipSync } from 'node:zlib'
import { checkRelease } from './published.mjs'

const { positionals, values: { draft } } = parseArgs({
  allowPositionals: true, options: { draft: { type: 'boolean' } },
})
const [source, destination] = positionals
if (!destination) throw new Error('Pass a paired evaluation directory and an output directory')
const verifier = fileURLToPath(new URL('../evaluation/verify.mjs', import.meta.url))
execFileSync(process.execPath, [verifier, source], { stdio: 'inherit' })
const summary = JSON.parse(await readFile(join(source, 'summary.json')))
const { run, primary, groups, separate } = summary
if (draft) assert.ok(run.warmups, 'Expected warmed scans')
else {
  await checkRelease(gunzipSync(await readFile(join(source, 'rows.jsonl.gz'))), summary)
  const published = JSON.parse(await readFile(new URL('../../../docs/vision/v4/summary.json', import.meta.url)))
  assert.equal(separate.boards, published.separate.boards)
  for (const key of ['baseline', 'candidate']) assert.equal(separate[key].failures, published.separate[key].failures)
}

const ink = '#1b1b19', muted = '#5d5e59', rule = '#d9d9d4'
const readers = [
  ['baseline', draft ? 'Baseline' : run.baseline.version, '#474843'],
  ['candidate', draft ? 'Candidate' : run.candidate.version, '#b62515'],
]
const cohorts = [['Ordinary', groups.seen], ['Forced busy', groups.busy], ['Separate themes', separate]]
const rate = (group, key) => group[key].failures / group.boards * 100
const maxRate = Math.max(...cohorts.flatMap(([, group]) => readers.map(([key]) => rate(group, key))))
const limit = [1, 2, 4, 6, 8, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100].find(n => n >= maxRate)
const maxTime = Math.max(primary.baseline.p50Ms, primary.candidate.p50Ms)
const speedup = primary.paired.medianSpeedup.toFixed(1) + '×'
const ms = key => primary[key].p50Ms.toFixed(1) + ' ms'
const count = n => n.toLocaleString('en-US')
const quantity = (n, noun) => `${count(n)} ${noun}${n === 1 ? '' : 's'}`
const title = draft ? 'BetterTile · DRAFT' : 'BetterTile on rendered boards'
const subtitle = 'Both versions saw the same grayscale images.'
const { cpu, wasmThreads } = run.environment
const hardware = `${cpu} · ${wasmThreads} WASM thread${wasmThreads === 1 ? '' : 's'}`
const desc = [
  subtitle,
  ...cohorts.map(([name, g]) =>
    `${name}, ${quantity(g.boards, 'board')}. ` + readers.map(([k, v]) => `${v} had ${quantity(g[k].failures, 'error')}.`).join(' ')),
  `Median warm scan time across ${count(primary.boards)} ordinary and forced busy boards on ${hardware}.`,
  ...readers.map(([k, v]) => `${v} took ${ms(k)}.`),
  `Median paired speedup was ${speedup}.`,
].join(' ')
const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

function figure(narrow) {
  const w = narrow ? 420 : 1080, h = narrow ? 866 : 504
  const pad = narrow ? 22 : 34
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="title desc" font-family="Arial, Helvetica, sans-serif">`,
    `<title id="title">${escape(title)}</title><desc id="desc">${escape(desc)}</desc>`,
    `<rect width="${w}" height="${h}" fill="#f7f7f5"/>`,
  ]
  function text(x, y, value, size = 16, color = muted, weight = 400, anchor = 'start') {
    svg.push(`<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${weight}" text-anchor="${anchor}">${escape(value)}</text>`)
  }
  function rect(x, y, width, height, color = rule) {
    svg.push(`<rect x="${x}" y="${y}" width="${width.toFixed(3)}" height="${height}" fill="${color}"/>`)
  }
  text(pad, narrow ? 40 : 48, title, narrow ? 23 : 29, ink, 700)
  text(pad, narrow ? 67 : 76, subtitle, narrow ? 15 : 17)
  readers.forEach(([, version, color], i) => {
    const x = narrow ? pad + i * 155 : w - 320 + i * 147, y = narrow ? 103 : 59
    rect(x, y - 11, 30, 9, color)
    text(x + 40, y, version, 18, color, 700)
  })
  svg.push(`<g transform="translate(0 ${narrow ? 30 : 20})">`)
  rect(pad, narrow ? 95 : 80, w - 2 * pad, 1)

  const right = narrow ? w - pad : 610, start = narrow ? pad : 200
  const top = narrow ? 216 : 205, span = right - start - (narrow ? 140 : 166)
  text(pad, narrow ? 133 : 126, 'Whole-board errors', 24, ink, 700)
  text(pad, narrow ? 161 : 154, 'Any wrong square or missed board counts.')
  for (const f of [0, 0.5, 1]) {
    const x = start + span * f
    const anchor = narrow && !f ? 'start' : narrow && f === 1 ? 'end' : 'middle'
    text(x, top - 12, `${limit * f}%`, 15, muted, 400, anchor)
    if (!narrow) rect(x, top, 1, 238)
  }
  const errors = right - (narrow ? 80 : 92)
  text(errors, top - 12, 'Errors', 15, muted, 400, 'end')
  text(right, top - 12, 'Rate', 15, muted, 400, 'end')
  cohorts.forEach(([name, group], i) => {
    const y = top + (narrow ? 41 + 92 * i : 25 + 92 * i)
    const n = quantity(group.boards, 'board')
    text(pad, narrow ? y - 26 : y, name, 18, ink, 700)
    text(narrow ? right : pad, narrow ? y - 26 : y + 26, n, 16, muted, 400, narrow ? 'end' : 'start')
    if (narrow) for (const f of [0, 0.5, 1]) rect(start + span * f, y - 15, 1, 45)
    readers.forEach(([key, , color], j) => {
      const pct = rate(group, key), yy = y + j * 26
      rect(start, yy - 12, span * pct / limit, 12, color)
      text(errors, yy, count(group[key].failures), 17, color, 700, 'end')
      text(right, yy, pct.toFixed(2) + '%', 17, color, 700, 'end')
    })
  })
  if (narrow) rect(pad, 493, w - 2 * pad, 1)
  else rect(650, 108, 1, 338)

  const left = narrow ? pad : 690, y = narrow ? 531 : 126
  text(left, y, 'Median warm scan time', 24, ink, 700)
  text(left, y + 28, `${count(primary.boards)} ordinary and busy boards`)
  readers.forEach(([key, version, color], i) => {
    const yy = y + 78 + 64 * i
    text(left, yy, version, 18, color, 700)
    text(w - pad, yy, ms(key), 18, color, 700, 'end')
    rect(left, yy + 10, (w - pad - left) * primary[key].p50Ms / maxTime, 14, color)
  })
  text(left, y + 228, speedup, 44, ink, 700)
  text(left, y + 254, 'Median speedup per image', 18, ink, 700)
  text(left, y + 281, hardware, 16)
  return [...svg, '</g>', '</svg>', ''].join('\n')
}

await mkdir(destination, { recursive: true })
await writeFile(join(destination, 'results.svg'), figure(false))
await writeFile(join(destination, 'results-mobile.svg'), figure(true))
