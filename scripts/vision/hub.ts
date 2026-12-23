// Assemble a local Hub snapshot from the reader's distribution list.
// Publishing is a separate, authenticated operation.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { access, copyFile, mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import reader from '../../packages/bettertile/package.json'
import shots from '../../docs/vision/v4/summary.json'
import example from '../../docs/vision/v4/measurements.json'
import photos from '../../docs/vision/photo/v51/summary.json'
import regression from '../../docs/vision/photo/v51/screenshots.json'
import { photoBoard } from '../landing/photo-board'
import { modelHub, socialImagePath } from '../../src/project-links'
import { drawHubGraphics } from './hub-graphics'

const source = 'packages/bettertile'
const destination = 'out/huggingface'
const screenshot = reader.exports['./model']
const photo = reader.exports['./photo-model']
const files = [screenshot, photo].map(file => file.replace(/^\.\//, ''))
assert.deepEqual(reader.files.filter(file => file.endsWith('.onnx')).sort(), [...files].sort())

const hash = async (file: string) => createHash('sha256').update(await readFile(file)).digest('hex')
const checksums = await Promise.all(files.map(file => hash(join(source, file))))
assert.equal(checksums[0], shots.run.candidate.sha256)
assert.equal(checksums[0], regression.assets['chess-tile-cnn-v4.onnx'])
assert.equal(checksums[1], photos.assets['photo-v5-1.onnx'])
assert.equal(await hash('docs/vision/v4/example.jpg'), example.example.sha256)

// Keep explicit blob URLs. The Hub resolves extensionless relative links as directories.
const card = (await readFile('docs/vision/MODEL_CARD.md', 'utf8'))
  .replaceAll('\r\n', '\n')
  .replaceAll(`src="${modelHub}/resolve/main/`, 'src="')
assert.ok(card.includes('**BetterTile ' + reader.version + '**'), 'Update the model card for this release')
for (const file of files) assert.ok(card.includes('/resolve/main/' + file + ')'), basename(file))
const images = [...card.matchAll(/<img\s+src="([^"]+)"/g)].map(match => match[1])
assert.equal(images[0], 'media/bettertile.png', 'Keep the site preview first on the model card')

// Check the three scores that Hugging Face displays separately from the card text.
const metrics = [...card.matchAll(/^    - type: (\w+)\n      name: .+\n      value: (\d+)$/gm)]
assert.deepEqual(Object.fromEntries(metrics.map(([, name, value]) => [name, Number(value)])), {
  exact_boards: shots.primary.candidate.rawExact,
  oriented_boards: shots.primary.candidate.orientedExact,
  oriented_photos: photos.summary.clean.exact,
}, 'Update the model-index scores from the evaluation reports')

// A failed example or missing graphic must leave the last verified snapshot usable.
await mkdir(dirname(destination), { recursive: true })
const output = await mkdtemp(destination + '.staging-')
try {
  async function copy(source: string, name: string) {
    const file = join(output, name)
    await mkdir(dirname(file), { recursive: true })
    await copyFile(source, file)
  }
  for (const file of ['package.json', ...reader.files]) {
    await copy(join(source, file), file === 'README.md' ? 'API.md' : file)
  }
  await copy('docs/vision/NOTICES.md', 'NOTICES.md')
  await copy('node_modules/@mliebelt/pgn-parser/LICENSE', 'Apache-2.0.txt')
  await copy('docs/vision/v4/example.jpg', 'examples/screenshot.jpg')
  await copy('public' + socialImagePath, 'media/bettertile.png')
  for (const name of ['board-photo.jpg', 'tilted.png', 'cropped.png']) {
    await copy('public/landing/' + name, 'examples/' + name)
  }
  await writeFile(join(output, 'README.md'), card)
  await writeFile(join(output, 'SHA256SUMS'), files.map((file, i) => checksums[i] + '  ' + file + '\n').join(''))

  // Use the staged reader, including its own model exports, for both examples.
  function read(mode: string, image: string) {
    return execFileSync(process.execPath, ['examples/read.mjs', mode, image], { cwd: output, encoding: 'utf8' }).trim()
  }
  assert.equal(read('screenshot', 'examples/screenshot.jpg'), example.example.expected.fen)
  const placement = read('photo', 'examples/board-photo.jpg')
  assert.ok(card.includes('\n' + placement + '\n'), 'The published example and the photo reader disagree')
  const diagram = await photoBoard(placement, 512)
  await diagram.png().toFile(join(output, 'examples/position.png'))
  await drawHubGraphics(output, placement)
  for (const image of images) await access(join(output, image))
  const figures = await readdir(join(output, 'media'))
  assert.deepEqual(figures.map(name => 'media/' + name).sort(), images.filter(src => src.startsWith('media/')).sort())
  await rm(destination, { recursive: true, force: true })
  await rename(output, destination)
} finally {
  await rm(output, { recursive: true, force: true })
}
console.log(`Verified BetterTile ${reader.version} and both example reads in ${destination}`)
