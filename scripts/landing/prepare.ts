import { copyFile, mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { prepareScanExample } from './scan-example'
import type { Film } from '../../src/components/VideoLoop'

const root = new URL('../../', import.meta.url)
const runtime = new URL('public/runtime/', root)
await mkdir(runtime, { recursive: true })

await prepareScanExample(runtime)
for (const film of ['comparison', 'scan'] satisfies Film[]) {
  await copyFile(new URL(`docs/vision/films/${film}.mp4`, root), new URL(`bettertile-${film}.mp4`, runtime))
}

await copyFile(new URL('docs/vision/films/three-reader-comparison.mp4', root),
  new URL('bettertile-three-reader-comparison.mp4', runtime))

// Only regenerate the checked-in previews after the original films change.
// Run `npm run build:previews` with FFmpeg and libx264.
if (process.argv.includes('--previews')) {
  const { execFileSync } = await import('node:child_process')
  const output = new URL('public/landing/', root)
  await mkdir(output, { recursive: true })

  async function preview(film: 'three-reader-comparison' | 'scan-small', start: number, duration: number, filter: string) {
    const source = film === 'scan-small' ? 'scan' : film
    const clip = fileURLToPath(new URL(`${film}.mp4`, output))
    const original = fileURLToPath(new URL(`docs/vision/films/${source}.mp4`, root))
    const args = ['-loglevel', 'error', '-y']
    execFileSync('ffmpeg', [...args, '-ss', String(start), '-i', original, '-t', String(duration), '-an',
      '-filter_complex', filter, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'slow',
      '-crf', '23', '-movflags', '+faststart', '-threads', '3', clip])
    const frame = execFileSync('ffmpeg', [...args, '-ss', '4', '-i', clip, '-frames:v', '1',
      '-f', 'image2pipe', '-c:v', 'png', '-'], { maxBuffer: 4 * 1024 * 1024 })
    await sharp(frame).webp({ quality: 78 }).toFile(fileURLToPath(new URL(`${film}.webp`, output)))
  }

  // Keep the three readers, source quality labels, result counts, and closing scorecard.
  await preview('three-reader-comparison', 0, 25, 'scale=1280:720:flags=lanczos')

  // The opening three-reader example is the Chess.com Italian Game fixture.
  // Its BetterTile 0.4 read matched all 64 squares. Rebuild that placement for the ending.
  const placement = 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R'
  const squares = placement.replaceAll('/', '').replace(/[1-8]/g, count => '.'.repeat(Number(count)))
  const cells = Array.from(squares, (_, index) => {
    const x = index % 8 * 70
    const y = Math.floor(index / 8) * 70
    const color = (index % 8 + Math.floor(index / 8)) % 2 ? '#a5b8da' : '#edf1f9'
    return `<rect x="${x}" y="${y}" width="70" height="70" fill="${color}"/>`
  }).join('')
  const board = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="560" height="560">${cells}</svg>`)
  const pieces = await Promise.all(Array.from(squares, async (piece, index) => {
    if (piece === '.') return null
    const side = piece === piece.toUpperCase() ? 'w' : 'b'
    const sprite = fileURLToPath(new URL(`public/themes/pieces/classic/${side}${piece.toLowerCase()}.webp`, root))
    return { input: await sharp(sprite).resize(64, 64).toBuffer(), left: index % 8 * 70 + 3, top: Math.floor(index / 8) * 70 + 3 }
  }))
  const rebuilt = await sharp(board).composite(pieces.filter(piece => piece !== null)).png().toBuffer()
  const solo = fileURLToPath(new URL('complete-scan.mp4', output))
  const comparison = fileURLToPath(new URL('docs/vision/films/three-reader-comparison.mp4', root))
  const crop = 'crop=480:480:1350:388,scale=560:560:flags=lanczos,setsar=1'
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', comparison, '-f', 'png_pipe', '-framerate', '30', '-i', 'pipe:0',
    '-filter_complex', [
      `[0:v]trim=end=0.4,setpts=PTS-STARTPTS,${crop},tpad=stop_mode=clone:stop_duration=0.9[input]`,
      `[0:v]trim=start=0.4:end=1.6,setpts=2*(PTS-STARTPTS),${crop},fps=30,tpad=stop_mode=clone:stop_duration=1.25[detected]`,
      '[1:v]format=yuv420p,setsar=1,tpad=stop_mode=clone:stop_duration=2[rebuilt]',
      '[input][detected][rebuilt]concat=n=3:v=1:a=0,fps=30[out]',
    ].join(';'), '-map', '[out]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '19', '-movflags', '+faststart', solo],
    { input: rebuilt })
  const cleanFrame = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', solo, '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', '-'])
  await sharp(cleanFrame).webp({ quality: 82 }).toFile(fileURLToPath(new URL('complete-scan.webp', output)))

  await preview('scan-small', 9, 9, 'crop=848:848:84:548,scale=288:288:flags=lanczos,fps=18')
}
