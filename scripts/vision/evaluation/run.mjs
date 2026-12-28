import { appendFile, mkdir, readdir, readFile, truncate, writeFile } from 'node:fs/promises'
import { cpus } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
import * as ort from 'onnxruntime-web/wasm'
import sharp from 'sharp'
import { checkImage, checkSource, sha256 } from './archive.mjs'
import { aggregate } from './metrics.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))

// Hash content in renderer order, independently of the machine's absolute paths.
async function fingerprint(files) {
  const digests = []
  for (const file of files) digests.push(sha256(await readFile(file)))
  return sha256(JSON.stringify(digests))
}

export async function loadEngine(baseline, model) {
  if (baseline === '') throw new Error('Expected a nonempty baseline package directory')
  const dir = baseline ? resolve(baseline) : join(root, 'packages/bettertile')
  const pkg = JSON.parse(await readFile(join(dir, 'package.json')))
  const bytes = await readFile(model ?? join(dir, pkg.exports['./model']))
  const sources = (await readdir(dir)).filter(f => f.endsWith('.js')).sort()
  const metadata = {
    version: pkg.version, bytes: bytes.length, sha256: sha256(bytes),
    sources: Object.fromEntries(await Promise.all(sources.map(async f => [f, sha256(await readFile(join(dir, f)))]))),
  }
  if (baseline && (metadata.version !== '0.3.0' ||
    metadata.sha256 !== '38ce0f8aa72ab0cc018638892e5788b4ecd568936311d217a08cf2817326732a' ||
    metadata.sources['detect.js'] !== '6acca41cc557640edea41177cf7c23a8146bcb9ca582494d5ab08b76002a2fb9' ||
    metadata.sources['board.js'] !== '0bf0a80bd2dcde513e66b335a284beb0fc547aad30dfc882a65a94122acd6411' ||
    metadata.sources['runtime.js'] !== '89fa3140347f6ff7bd2bb4d85902bf9bfe554d87d40311a6f9f0fe6b8a36383d')) {
    throw new Error('Baseline model, sampler, runtime or detector differs from commit 9378774')
  }
  const load = file => import(pathToFileURL(join(dir, file)))
  const { startClassifier } = await load('runtime.js')
  const detector = await load('detect.js')
  metadata.uncertainBelow = detector.UNCERTAIN_BELOW
  return {
    ...detector, ...await load('board.js'), metadata,
    start: () => startClassifier(ort, bytes),
  }
}

export async function runInfo(settings, engines, assets, fixtures, cases) {
  ort.env.wasm.numThreads = 1
  const classes = join(root, 'public/classes')
  const files = [
    ...[...assets.regular, ...assets.separate].flatMap(t => Object.values(t.files)), ...assets.textures,
    ...(await readdir(classes)).filter(f => f.endsWith('.webp')).map(f => join(classes, f)),
  ]
  if (fixtures) files.push(...(await readdir(fixtures)).filter(f => /[.](json|png|bin)$/.test(f)).sort().map(f => join(fixtures, f)))
  const scripts = [
    'package-lock.json', 'packages/bettertile/training/site-boards.mjs', 'scripts/vision/scenes.mjs',
    'scripts/vision/compare.mjs', 'scripts/vision/evaluation/scenes.mjs', 'scripts/vision/evaluation/metrics.mjs',
    'scripts/vision/evaluation/run.mjs', 'scripts/vision/evaluation/archive.mjs',
  ]
  return {
    schemaVersion: 3, ...settings, cases: cases.length, planSha256: sha256(JSON.stringify(cases)),
    environment: {
      node: process.version, platform: process.platform, arch: process.arch, cpu: cpus()[0].model,
      ort: ort.env.versions.web, wasmThreads: ort.env.wasm.numThreads, sharp: sharp.versions.sharp, vips: sharp.versions.vips,
    },
    baseline: engines.baseline.metadata, candidate: engines.candidate.metadata,
    scriptSha256: await fingerprint(scripts.map(s => join(root, s))), assetSha256: await fingerprint(files),
  }
}

// One line is a complete pair, written only after both models, all timing rounds and the
// optional direct classifier runs finish. A partial last line can safely be discarded.
export async function journal(out, info, cases, resume, images) {
  await mkdir(out, { recursive: true })
  const manifest = join(out, 'run.json'), file = join(out, 'rows.jsonl')
  const header = JSON.stringify(info, null, 2) + '\n'
  let rows = []
  if (resume) {
    if (await readFile(manifest, 'utf8') !== header) throw new Error('Run inputs changed. Use a new --out directory.')
    const data = await readFile(file)
    const end = data.lastIndexOf(10) + 1
    const lines = data.toString('utf8', 0, end).split('\n')
    rows = lines.slice(0, -1).map((line, i) => {
      const row = JSON.parse(line)
      if (!cases[i] || row.id !== cases[i].id || row.seed !== cases[i].seed || row.group !== cases[i].group ||
          !row.baseline || !row.candidate || !(row.baseline.ms > 0) || !(row.candidate.ms > 0)) {
        throw new Error(`Unexpected result at row ${i + 1}`)
      }
      checkSource(row, info)
      return row
    })
    if (images) for (const row of rows) await checkImage(images, row)
    if (end !== data.length) await truncate(file, end)
  } else {
    await writeFile(manifest, header, { flag: 'wx' })
    await writeFile(file, '', { flag: 'wx' })
  }
  return {
    offset: rows.length,
    async record(row) {
      checkSource(row, info)
      await appendFile(file, JSON.stringify(row) + '\n')
      rows.push(row)
    },
    async finish() {
      if (rows.length !== cases.length) throw new Error('Refusing to summarize an incomplete comparison')
      const packed = gzipSync(await readFile(file), { level: 9 })
      const summary = { run: info, rowsSha256: sha256(packed), ...aggregate(rows) }
      await writeFile(join(out, 'rows.jsonl.gz'), packed)
      await writeFile(join(out, 'summary.json'), JSON.stringify(summary, null, 2) + '\n')
      return summary
    },
  }
}
