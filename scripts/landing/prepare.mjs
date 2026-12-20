import { copyFile } from 'node:fs/promises'
import { prepareScanExample } from './scan-example.mjs'

const root = new URL('../../', import.meta.url)
const runtime = new URL('public/runtime/', root)

await prepareScanExample(runtime)
await copyFile(new URL('docs/vision/films/comparison.mp4', root), new URL('bettertile-comparison.mp4', runtime))
