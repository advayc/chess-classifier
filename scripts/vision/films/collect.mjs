// Recreate just the selected source images and compute the end card from the whole primary split.
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { gunzipSync } from 'node:zlib'
import sharp from 'sharp'
import { aggregate } from '../evaluation/metrics.mjs'
import { replayImage, sha256 } from '../evaluation/scenes.mjs'
import { checkRelease } from './published.mjs'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { edit: { type: 'string' }, images: { type: 'string' }, draft: { type: 'boolean' } },
})
const [records, themes, destination] = positionals
if (!destination) throw new Error('Pass the paired .jsonl.gz file, theme directory and output folder')
const edit = JSON.parse(await readFile(values.edit ?? new URL('./edit.json', import.meta.url)))
if (!values.draft) {
  const verifier = fileURLToPath(new URL('../evaluation/verify.mjs', import.meta.url))
  execFileSync(process.execPath, [verifier, dirname(records)], { stdio: 'inherit' })
}
const packed = await readFile(records)
const unpacked = gunzipSync(packed)
const lines = unpacked.toString().trim().split('\n')
const rows = lines.map(line => JSON.parse(line)).filter(r => ['seen', 'busy'].includes(r.group))
const byId = new Map(rows.map(row => [row.id, row]))
if (byId.size !== rows.length) throw new Error('Duplicate input ids')
const primary = aggregate(rows).primary
let hardware = 'Development'
if (!values.draft) {
  const summary = JSON.parse(await readFile(join(dirname(records), 'summary.json')))
  await checkRelease(unpacked, summary)
  const { run } = summary
  if (summary.rowsSha256 !== sha256(packed) || !isDeepStrictEqual(primary, summary.primary)) {
    throw new Error('The summary does not match the full row archive')
  }
  if (!run.baseline.version.startsWith('0.3.') || !run.candidate.version.startsWith('0.4.') || !run.warmups) {
    throw new Error('Expected warmed BetterTile 0.3 and 0.4 scans')
  }
  const { cpu, wasmThreads } = run.environment
  hardware = `${cpu}  ·  ${wasmThreads} WASM thread${wasmThreads === 1 ? '' : 's'}`
  if (!['site', 'all'].includes(run.suite)) {
    throw new Error('Production films require the complete primary comparison')
  }
}
const ids = new Set([...edit.comparison.map(s => s.image), edit.scan.image])
const selected = {}
await mkdir(destination, { recursive: true })
for (const id of ids) {
  const row = byId.get(id)
  if (!row || !/^[a-z]+-\d+$/.test(id)) throw new Error(`Missing or invalid image id: ${id}`)
  if (!values.draft) {
    // The clock uses the paired grayscale read. Check that the app's color path agrees.
    for (const key of row.rgbShadow ? ['candidate', 'rgbShadow'] : ['candidate']) {
      const read = row[key]
      if (!read.exact || read.orientation !== row.expected.orientation || read.orientedPlacement !== row.expected.fen) {
        throw new Error(`Check the placement and orientation of ${id} (${key})`)
      }
      if (id === edit.scan.image && (!read.reliable || read.orientationUncertain)) {
        throw new Error(`The vertical film needs an unflagged scan of ${id} (${key})`)
      }
    }
  }
  const image = values.images
    ? await readFile(join(values.images, id + (row.jpeg ? '.jpg' : '.png')))
    : await replayImage(row, themes)
  if (sha256(image) !== row.sha256) throw new Error(`Changed image for ${id}`)
  await writeFile(join(destination, id + '.image'), image)
  selected[id] = row
}
await sharp(await readFile(new URL('../../../public/mark.svg', import.meta.url)), { density: 576 })
  .resize(144, 144).png().toFile(join(destination, 'knight.png'))
const manifest = { draft: Boolean(values.draft), hardware, edit, primary, selected }
await writeFile(join(destination, 'sequence.json'), JSON.stringify(manifest, null, 2) + '\n')
