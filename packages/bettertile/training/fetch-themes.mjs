import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'

const destination = process.argv[2]
if (!destination) throw new Error('Pass the directory for rasterized Lichess piece themes')
const revision = '92da3a134970547e9664326c7e21bc873e40f9d7'
const themes = [
  'alpha', 'anarcandy', 'california', 'cardinal', 'cburnett', 'chess7', 'chessnut',
  'companion', 'cooke', 'dubrovny', 'fantasy', 'fresca', 'gioco', 'governor',
  'horsey', 'icpieces', 'kosal', 'leipzig', 'maestro', 'merida', 'mpchess',
  'pirouetti', 'pixel', 'riohacha', 'shapes', 'staunty', 'tatiana', 'spatial',
  'celtic', 'firi', 'monarchy', 'minimal-warmth',
  'papercut', 'reillycraig', 'shahi-ivory-brown',
  'kiwen-suwi', 'xkcd',
  // Evaluation only, never loaded by train.py.
  'chessboart',
]
const extension = { monarchy: 'webp' }
const jobs = []
for (const theme of themes) {
  const directory = join(destination, 'lichess-' + theme)
  await mkdir(directory, { recursive: true })
  for (const color of 'wb') {
    for (const piece of 'KQRBNP') {
      const path = `public/piece/${theme}/${color}${piece}.${extension[theme] ?? 'svg'}`
      jobs.push(async () => {
        const response = await fetch(`https://raw.githubusercontent.com/lichess-org/lila/${revision}/${path}`)
        if (!response.ok) throw new Error(`${path}: ${response.status}`)
        const svg = Buffer.from(await response.arrayBuffer())
        const png = await sharp(svg, { density: 216 }).resize(64, 64, { fit: 'contain', background: '#0000' }).png().toBuffer()
          .catch(error => { throw new Error(`Could not rasterize ${path}`, { cause: error }) })
        await writeFile(join(directory, color + piece.toLowerCase() + '.png'), png)
      })
    }
  }
}
await Promise.all(Array.from({ length: 12 }, async () => {
  for (let job = jobs.pop(); job; job = jobs.pop()) await job()
}))
