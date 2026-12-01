import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { createTileClassifier, findBoards, orientPlacement, readRegion } from '/Users/AdvayChandorkar/.t3/projects/chess/packages/bettertile/node.js'

async function gray(file, extract) {
  let image = sharp(file).flatten({ background: '#fff' }).toColourspace('srgb')
  if (extract) image = sharp(await image.extract(extract).png().toBuffer())
  const { width, height } = await image.metadata()
  const scale = Math.min(1, 1600 / Math.max(width, height))
  if (scale < 1) image = image.resize(Math.round(width * scale), Math.round(height * scale))
  const { data: rgb, info } = await image.raw().toBuffer({ resolveWithObject: true })
  const c = info.channels
  const data = Float32Array.from({ length: info.width * info.height }, (_, i) =>
    0.299 * rgb[i * c] + 0.587 * rgb[i * c + 1] + 0.114 * rgb[i * c + 2])
  return { data, width: info.width, height: info.height }
}

function drawBoard({ width = 640, height = 480, left = 150, top = 70, side = 320, light = 220, dark = 120, margin = 235, highlight = null } = {}) {
  const data = new Float32Array(width * height).fill(margin)
  const cell = side / 8
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const darkSq = (Math.floor(x / cell) + Math.floor(y / cell)) % 2
      data[(top + y) * width + left + x] = darkSq ? dark : light
    }
  }
  if (highlight) {
    const { r, c } = highlight
    for (let y = 0; y < cell; y++) for (let x = 0; x < cell; x++) {
      data[(top + Math.floor(r * cell) + y) * width + left + Math.floor(c * cell) + x] = 240
    }
  }
  // Piece-like blobs in the middle of some squares.
  for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
    if ((r * 3 + c * 5) % 4) continue
    const inset = Math.floor(cell * 0.28)
    for (let y = inset; y < cell - inset; y++) for (let x = inset; x < cell - inset; x++) {
      data[(top + Math.floor(r * cell) + y) * width + left + Math.floor(c * cell) + x] = 30
    }
  }
  return { data, width, height, want: { x0: left, y0: top, x1: left + side, y1: top + side } }
}

function err(found, want) {
  if (!found) return 'MISS'
  return [found.x0 - want.x0, found.y0 - want.y0, found.x1 - want.x1, found.y1 - want.y1]
    .map(n => n.toFixed(1)).join(',')
}

const classifier = await createTileClassifier()
try {
  const italian = '/Users/AdvayChandorkar/.t3/userdata/attachments/1e7646b3-347b-4258-b87c-26ac2bdca54b-dc44f4ce-64b5-4a23-b8ea-ae5f40c3f5d5.png'
  const g = await gray(italian)
  const found = findBoards(g)
  console.log('italian size', g.width, g.height)
  console.log('italian findBoards', found)
  const t = performance.now()
  const read = await readRegion(g, classifier, { cropped: false })
  console.log('italian read', Math.round(performance.now() - t) + 'ms',
    read && orientPlacement(read.placement).placement,
    read && { corners: read.corners, plausible: read.plausible, reliable: read.reliable, min: read.minConfidence?.toFixed(3), mean: read.meanConfidence?.toFixed(3), pieces: read.placement.replace(/[1-8/]/g, '').length })

  const cases = [
    { name: 'baseline', ...drawBoard() },
    { name: 'tight-margin', ...drawBoard({ width: 400, height: 400, left: 20, top: 20, side: 360, margin: 25 }) },
    { name: '7px-inset-search', ...drawBoard({ width: 400, height: 400, left: 20, top: 20, side: 360, margin: 25 }) },
    { name: 'yellow-highlight', ...drawBoard({ highlight: { r: 4, c: 4 } }) },
    { name: 'low-contrast-green', ...drawBoard({ light: 200, dark: 130 }) },
    { name: 'fill-image', ...drawBoard({ width: 320, height: 320, left: 0, top: 0, side: 320, margin: 0 }) },
  ]
  for (const c of cases) {
    const [f] = findBoards(c)
    console.log(c.name, 'err', err(f, c.want), 'score', f?.score?.toFixed(4), 'found', f && { x0: f.x0, y0: f.y0, x1: f.x1, y1: f.y1 })
  }
} finally {
  await classifier.dispose()
}
