// Paired evaluation of the shipped and retrained screenshot readers. See evaluation/README.md.
import { mkdir, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { parseArgs } from 'node:util'
import { median, scorePlacement, scoreRead } from './evaluation/metrics.mjs'
import { journal, loadEngine, runInfo } from './evaluation/run.mjs'
import { DEV_SEED, prepare, regressionCases, renderer, siteCases, TEST_SEED } from './evaluation/scenes.mjs'

const { values: opt } = parseArgs({
  options: {
    baseline: { type: 'string' }, model: { type: 'string' }, themes: { type: 'string' }, fixtures: { type: 'string' },
    out: { type: 'string' }, suite: { type: 'string', default: 'dev' }, count: { type: 'string' },
    rounds: { type: 'string', default: '1' }, resume: { type: 'boolean' }, 'images-dir': { type: 'string' },
    'skip-known-bounds': { type: 'boolean' }, confidences: { type: 'boolean' },
  },
})
const suite = opt.suite
const regression = suite === 'all' || suite === 'regression'
const devCount = suite === 'dev' ? Number(opt.count ?? 2) : undefined
const rounds = Number(opt.rounds)
if (!opt.baseline || !opt.themes || !opt.out || (regression && !opt.fixtures) ||
    !['dev', 'site', 'regression', 'all'].includes(suite) || !Number.isSafeInteger(rounds) || rounds < 1 ||
    (suite === 'dev' ? !Number.isSafeInteger(devCount) || devCount < 1 || devCount > 4096 : opt.count !== undefined)) {
  throw new Error('Pass --baseline <0.3 package dir> --themes <dir> --out <dir> [--suite dev|site|regression|all] ' +
    '[--fixtures <dir>, required for regression/all] [--count <per group, dev only>] [--rounds <positive integer>]')
}

const assets = renderer(opt.themes, opt.fixtures)
const cases = [
  ...(suite === 'regression' ? [] : siteCases(devCount)),
  ...(regression ? await regressionCases(opt.fixtures) : []),
]
const engines = { baseline: await loadEngine(opt.baseline), candidate: await loadEngine(null, opt.model) }
const settings = {
  suite, siteSeed: suite === 'regression' ? null : devCount ? DEV_SEED : TEST_SEED, rounds,
  warmups: devCount ? 1 : 6, knownBounds: !opt['skip-known-bounds'], confidences: Boolean(opt.confidences),
  primaryInput: 'grayscale',
}
const info = await runInfo(settings, engines, assets, regression && opt.fixtures, cases)
if (opt['images-dir']) await mkdir(opt['images-dir'], { recursive: true })

const order = i => i % 2 === 0 ? ['baseline', 'candidate'] : ['candidate', 'baseline']

// Score after stopping the clock. Keep the same pair order for a given image
// even if the process resumes after a partial run.
async function measure(index, predict, score, candidateOnly = false) {
  const results = {}
  const times = { baseline: [], candidate: [] }
  for (let r = 0; r < rounds; r++) {
    for (const key of candidateOnly ? ['candidate'] : order(index + r)) {
      const engine = engines[key]
      const start = performance.now()
      const read = await predict(engine)
      times[key].push(Number((performance.now() - start).toFixed(4)))
      const result = score(read, engine)
      if (r && JSON.stringify(result) !== JSON.stringify(results[key])) throw new Error(`Unstable ${key} read at pair ${index + 1}`)
      results[key] = result
    }
  }
  for (const key of Object.keys(results)) {
    results[key].ms = median(times[key])
    if (rounds > 1) results[key].samplesMs = times[key]
  }
  return results
}

async function compare({ gray, rgba, crop, row }, index) {
  const method = row.seed === undefined ? 'readBoard' : 'readRegion'
  const score = (read, engine) => scoreRead(row, read, engine, settings.confidences, gray)
  const results = await measure(index, engine => engine[method](gray, engine.session), score)
  const decode = probabilities => {
    const { placement } = engines.baseline.decodeBoard(probabilities)
    return { ...scorePlacement(placement, row.expected.placement), exact: placement === row.expected.placement }
  }
  const direct = async (tiles, rgb = false) => {
    // The old API ignores the extra argument. Give the candidate its board-level
    // output for 64 tiles, and separately measure its independent tile head.
    const known = await measure(index, engine => engine.session.predict(tiles, { board: true, rgb }), decode, rgb)
    const independent = await measure(index, engine => engine.session.predict(tiles, { rgb }), decode, true)
    known.candidate.independent = independent.candidate
    return known
  }
  if (!row.expected) {
    for (const key of order(index)) {
      const engine = engines[key]
      const region = await engine.readRegion(gray, engine.session)
      results[key].region = scoreRead(row, region, engine)
    }
  }

  if (crop && settings.knownBounds) {
    // Freeze both the sampler and the argmax decoder to isolate the ONNX weights alone.
    const tiles = engines.baseline.extractTiles(gray, crop)
    const known = await direct(tiles)
    for (const key of order(index)) results[key].known = known[key]
  }

  // The native color path runs after both official grayscale timings. It is
  // explicitly a follow-up, never an alternative score chosen per screenshot.
  const candidate = engines.candidate
  if (rgba && candidate.session.supportsRgb) {
    const native = candidate.rgbaToGray(rgba, gray.width, gray.height)
    if (!native.rgba) throw new Error('Color-capable model did not receive the original pixels')
    const shadow = await measure(index, engine => engine[method](native, engine.session), score, true)
    results.rgbShadow = shadow.candidate
    if (!row.expected) {
      results.rgbShadow.region = scoreRead(row, await candidate.readRegion(native, candidate.session), candidate)
    }
    if (crop && settings.knownBounds) {
      const tiles = candidate.sampleTiles(native, crop, undefined, true)
      results.rgbShadow.known = (await direct(tiles, true)).candidate
    }
  }
  return { ...row, first: order(index)[0], ...results }
}

const make = async spec => {
  const raw = await assets.render(spec)
  return { ...await prepare(spec, raw, engines.baseline.rgbaToGray), image: raw.image }
}

try {
  for (const engine of Object.values(engines)) engine.session = await engine.start()
  info.rgbShadow = Boolean(engines.candidate.session.supportsRgb)
  const results = await journal(opt.out, info, cases, opt.resume)
  if (results.offset < cases.length) {
    console.error(`${suite} • ${cases.length} pairs • starting at ${results.offset + 1} • ${rounds} round(s) • RGB shadow: ${info.rgbShadow}`)
    // A separate set of development pages warms the WASM sessions and the JS finder on every restart.
    for (let i = 0; i < settings.warmups; i++) {
      const sample = await make({ id: 'warmup', group: 'seen', seed: 913 * 100003 + i * 7919 })
      await compare(sample, i)
    }
    const started = performance.now()
    for (let i = results.offset; i < cases.length; i++) {
      const sample = await make(cases[i])
      const row = await compare(sample, i)
      if (opt['images-dir']) {
        const suffix = row.id.endsWith('.png') || row.id.endsWith('.bin') ? '' : row.jpeg ? '.jpg' : '.png'
        await writeFile(join(opt['images-dir'], basename(row.id) + suffix), sample.image)
      }
      await results.record(row)
      if ((i + 1) % 32 === 0 || i + 1 === cases.length) {
        const seconds = (performance.now() - started) / 1000
        const remaining = seconds * (cases.length - i - 1) / (i + 1 - results.offset)
        console.error(`${i + 1}/${cases.length} pairs, about ${Math.ceil(remaining / 60)} min left`)
      }
    }
  }
  const { primary, separate, regression: historical, negatives, rgbShadow } = await results.finish()
  console.log(JSON.stringify({
    primary, separate, regression: historical, negatives,
    rgbShadow: rgbShadow && {
      primary: rgbShadow.primary, separate: rgbShadow.separate,
      regression: rgbShadow.regression, negatives: rgbShadow.negatives,
    },
  }, null, 2))
} finally {
  await Promise.all(Object.values(engines).map(engine => engine.session?.dispose()))
}
