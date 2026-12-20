#!/usr/bin/env node
import { fileURLToPath } from 'node:url'

// Run Next in this process so stopping the CLI also releases its port.
process.chdir(fileURLToPath(new URL('../', import.meta.url)))
process.argv.splice(2, 0, 'start')
await import('next/dist/bin/next')
