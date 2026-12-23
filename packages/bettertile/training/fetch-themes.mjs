import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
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
  // Evaluation only, excluded from both training renderers.
  'chessboart',
]
const extension = { monarchy: 'webp' }

// One interrupted image request should not discard an entire corpus download.
async function download(path) {
  const url = `https://raw.githubusercontent.com/lichess-org/lila/${revision}/${path}`
  for (let attempt = 0; ; attempt++) {
    let response
    try {
      response = await fetch(url, { signal: AbortSignal.timeout(60000) })
      if (response.ok) return Buffer.from(await response.arrayBuffer())
      await response.body?.cancel()
      throw new Error(`HTTP ${response.status}`)
    } catch (error) {
      const status = response?.status
      const retry = !status || response.ok || status === 408 || status === 429 || status >= 500
      if (!retry || attempt === 3) throw new Error(`Could not download ${path}`, { cause: error })
      await delay(1000 * 2 ** attempt)
    }
  }
}

const jobs = []
for (const theme of themes) {
  const directory = join(destination, 'lichess-' + theme)
  await mkdir(directory, { recursive: true })
  for (const color of 'wb') {
    for (const piece of 'KQRBNP') {
      const path = `public/piece/${theme}/${color}${piece}.${extension[theme] ?? 'svg'}`
      jobs.push(async () => {
        const artwork = await download(path)
        const png = await sharp(artwork, { density: 216 }).resize(64, 64, { fit: 'contain', background: '#0000' }).png().toBuffer()
          .catch(error => { throw new Error(`Could not rasterize ${path}`, { cause: error }) })
        await writeFile(join(directory, color + piece.toLowerCase() + '.png'), png)
      })
    }
  }
}
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let job = jobs.pop(); job; job = jobs.pop()) await job()
}))
