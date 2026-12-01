import sharp from 'sharp'
import { findBoards, rgbaToGray } from '../../packages/bettertile/node.js'
import { boardTextures, pieceThemes, randomFromSeed, renderPage } from '../../packages/bettertile/training/site-boards.mjs'
const themes = pieceThemes('/tmp/chess-cnn-themes'), textures = boardTextures()
let good = 0
const N = +process.argv[2] || 60
for (let i = 0; i < N; i++) {
  const page = await renderPage(randomFromSeed(913 * 100003 + i * 7919), { themes, textures })
  let im = sharp(page.image).flatten({ background: '#fff' })
  const { width, height } = await im.metadata(); const scale = Math.min(1, 1600 / Math.max(width, height))
  if (scale < 1) im = im.resize(Math.round(width * scale), Math.round(height * scale))
  const { data, info } = await im.ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const g = rgbaToGray(data, info.width, info.height)
  const [b] = findBoards(g)
  const err = b ? Math.max(...['x0','y0','x1','y1'].map(k => Math.abs(b[k] / scale - page.bounds[k]))) : 999
  const sq = page.side / 8
  if (err <= sq * 0.04 + 1) good++
  else console.log(i, page.theme, 'side', page.side, 'err', err.toFixed(1), 'sq', sq.toFixed(0), b && [b.x0, b.y0, b.x1, b.y1].map(v => Math.round(v / scale)), Object.values(page.bounds))
}
console.log('finder within 4% of a square:', good, '/', N)
