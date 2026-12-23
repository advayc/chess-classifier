import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { runWorker } from './transfer/worker-chrome.mjs'
import { runtime } from './transfer/worker.mjs'

const root = process.argv[2]
if (!root) throw new Error('Pass the extracted evaluation artifact directory')

const expand = fen => fen.replaceAll('/', '').replace(/[1-8]/g, n => '.'.repeat(Number(n)))
const rotate = board => Array.from(board, (_, i) => board[(7 - i % 8) * 8 + Math.floor(i / 8)]).join('')

function measure(reply, expected) {
  if (reply.type === 'error') return { placement: null, correct: 0, rotatedCorrect: 0 }
  const { placement, reliable } = reply.result
  let board = expand(placement)
  const correct = []
  for (let i = 0; i < 4; i++) {
    correct.push([...board].filter((c, index) => c === expected[index]).length)
    board = rotate(board)
  }
  return { placement, reliable, correct: correct[0], rotatedCorrect: Math.max(...correct) }
}

function summary(rows) {
  return {
    images: rows.length, squares: rows.length * 64,
    missed: rows.filter(row => !row.placement).length,
    exact: rows.filter(row => row.correct === 64).length,
    correct: rows.reduce((sum, row) => sum + row.correct, 0),
    exactAnyRotation: rows.filter(row => row.rotatedCorrect === 64).length,
    correctAnyRotation: rows.reduce((sum, row) => sum + row.rotatedCorrect, 0),
  }
}

const report = { summary: {}, rows: {} }
for (const folder of ['photos', 'crops']) {
  const dir = join(root, folder)
  const names = (await readdir(dir)).filter(file => /\.(jpg|png)$/.test(file)).sort()
  assert.equal(names.length, 88)
  const images = await Promise.all(names.map(async (name, i) => ({
    file: i + name.slice(-4), format: folder === 'photos' ? 'jpeg' : 'png', bytes: await readFile(join(dir, name)),
  })))
  const rows = report.rows[folder] = names.map((file, i) => ({
    file, expected: file.split(/[_.]/)[0].replaceAll('-', '/'),
    sha256: createHash('sha256').update(images[i].bytes).digest('hex'),
  }))
  assert.equal(new Set(rows.map(row => row.expected)).size, 80)
  if (folder === 'crops') {
    const stems = rows => rows.map(row => row.file.slice(0, -4)).sort()
    assert.deepEqual(stems(rows), stems(report.rows.photos))
  }
  report.summary[folder] = {}
  for (const key of ['screenshot', 'photo']) {
    const photo = key === 'photo'
    const { assets, hashes } = await runtime(undefined, photo)
    const { browser, replies } = await runWorker(root, assets, images, { photo })
    assert.equal(replies.length, rows.length)
    report.browser = browser
    report[key] = hashes
    replies.forEach((reply, i) => {
      assert.equal(reply.id, i)
      rows[i][key] = measure(reply, expand(rows[i].expected))
    })
    console.log(folder, key, report.summary[folder][key] = summary(rows.map(row => row[key])))
  }
}
await writeFile(join(root, 'results.json'), JSON.stringify(report, null, 2) + '\n')
