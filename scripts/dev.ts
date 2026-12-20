import { spawn, spawnSync } from 'node:child_process'
import { watch } from 'node:fs'
import { sep } from 'node:path'
import { fileURLToPath } from 'node:url'

// Next watches the emitted CSS. Re-evaluate style sources in a fresh process
// so shared imports are also refreshed without restarting the application.
let pending: NodeJS.Timeout | undefined
const watcher = watch('src', { recursive: true }, (_, file) => {
  if (!file?.endsWith('.styles.ts') && !file?.startsWith('styles' + sep)) return
  clearTimeout(pending)
  pending = setTimeout(() => {
    const run = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/styles.ts'], { stdio: 'inherit' })
    if (run.error) console.error(run.error)
  }, 60)
})

const next = fileURLToPath(import.meta.resolve('next/dist/bin/next'))
const server = spawn(process.execPath, [next, 'dev', ...process.argv.slice(2)], { stdio: 'inherit' })
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => server.kill(signal))
server.on('exit', code => {
  watcher.close()
  clearTimeout(pending)
  process.exitCode = code ?? 0
})
