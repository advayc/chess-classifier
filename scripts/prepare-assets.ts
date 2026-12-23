import { copyFile, mkdir, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { prepareScanExample } from './landing/scan-example'
import './styles'

const root = new URL('../', import.meta.url)
const runtime = new URL('public/runtime/', root)
// Everything here is generated. A previous build may have bundled other
// models, workers or engine binaries that must not ship with this release.
await rm(runtime, { recursive: true, force: true })
await mkdir(runtime, { recursive: true })

// The published command runs directly under Node, without a TypeScript loader.
await build({
  absWorkingDir: fileURLToPath(root),
  entryPoints: ['bin/chess-engine.ts'],
  outfile: 'bin/chess-engine.mjs',
  platform: 'node',
  format: 'esm',
  target: 'node20',
})

const assets: Record<string, string[]> = {
  'stockfish/bin': [
    'stockfish-19-lite.js', 'stockfish-19-lite.wasm', 'stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm',
  ],
  'onnxruntime-web/dist': ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'],
}
await Promise.all(Object.entries(assets).flatMap(([directory, files]) =>
  files.map(file => copyFile(new URL(`node_modules/${directory}/${file}`, root), new URL(file, runtime))),
))
await copyFile(new URL(import.meta.resolve('@advayc/bettertile/photo-model')), new URL('photo-v5-1.onnx', runtime))
await copyFile(new URL(import.meta.resolve('@advayc/bettertile/model')), new URL('chess-tile-cnn-v4.onnx', runtime))
await copyFile(new URL('packages/bettertile/LICENSE', root), new URL('chess-tile-cnn-license.txt', runtime))
await copyFile(new URL('docs/vision/NOTICES.md', root), new URL('third-party-notices.txt', runtime))
await copyFile(new URL('node_modules/stockfish/Copying.txt', root), new URL('stockfish-license.txt', runtime))
await copyFile(new URL('node_modules/@mliebelt/pgn-parser/LICENSE', root), new URL('pgn-parser-license.txt', runtime))
await copyFile(new URL('node_modules/@fontsource-variable/instrument-sans/LICENSE', root), new URL('instrument-sans-license.txt', runtime))
await prepareScanExample(runtime)

await build({
  absWorkingDir: fileURLToPath(root),
  entryPoints: {
    'position-vision': 'src/vision.worker.ts',
    'pgn-reader': 'src/pgn.worker.ts',
  },
  outdir: fileURLToPath(runtime),
  bundle: true,
  minify: true,
  platform: 'browser',
  format: 'esm',
  define: { 'process.env.NODE_ENV': '"production"' },
  external: ['./ort-wasm-simd-threaded.mjs', './ort-wasm-simd-threaded.wasm'],
})
