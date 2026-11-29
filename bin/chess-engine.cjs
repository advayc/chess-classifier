#!/usr/bin/env node
const { spawn } = require('node:child_process')
const path = require('node:path')
const root = path.resolve(__dirname, '..')
const cli = require.resolve('next/dist/bin/next', { paths: [root] })
const child = spawn(process.execPath, [cli, 'start', ...process.argv.slice(2)], { cwd: root, stdio: 'inherit' })
child.on('error', error => { console.error(error); process.exitCode = 1 })
child.on('exit', (code, signal) => { if (signal) process.kill(process.pid, signal); else process.exitCode = code ?? 1 })
