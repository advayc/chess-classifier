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

// Only regenerate the checked-in previews after the original films change.
// Run `npm run build:previews` with FFmpeg and libx264.
if (process.argv.includes('--previews')) {
  const { execFileSync } = await import('node:child_process')
  const output = new URL('public/landing/', root)
  await mkdir(output, { recursive: true })

  async function preview(film: Film | 'scan-small', start: number, duration: number, filter: string) {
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

  // Board bounds and shot times come from scripts/vision/films/{graphics,render}.py.
  // Keep all three timed comparisons and the continuous label-to-position loop.
  await preview('comparison', 0, 18, [
    '[0:v]split[old][new]',
    '[old]crop=672:672:72:230,pad=696:672:0:0:white[left]',
    '[new]crop=672:672:1176:230[right]',
    '[left][right]hstack,scale=1140:560:flags=lanczos',
  ].join(';'))
  await preview('scan', 9, 9, 'crop=848:848:84:548,scale=560:560:flags=lanczos')
  await preview('scan-small', 9, 9, 'crop=848:848:84:548,scale=288:288:flags=lanczos,fps=18')
}
