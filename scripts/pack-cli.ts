import { readFile, writeFile } from 'node:fs/promises'

// Next writes absolute build-machine paths into the server manifest. The CLI
// starts in the installed package directory, so its app root is always ".".
const file = '.next/required-server-files.json'
const manifest = JSON.parse(await readFile(file, 'utf8'))
manifest.appDir = '.'
manifest.config.outputFileTracingRoot = '.'
manifest.config.repoRoot = '.'
if (manifest.config.turbopack) manifest.config.turbopack.root = '.'
await writeFile(file, JSON.stringify(manifest) + '\n')
