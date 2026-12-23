// The production module resolves WASM and model URLs relative to its own HTTP URL.
// Serve a fixed set of in-memory files on loopback, with no filesystem or Internet routes.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { resolve } from 'node:path'

// Runs inside Chrome. Only encoded image bytes enter the worker, never expected
// placements. Assisted photo trials can also pass four corners.
async function scan(files, warmups, photo) {
  const workers = new Map()
  let nextId = 0
  async function read(key, file, photoCorners) {
    const start = !workers.has(key)
    if (start) {
      const path = key === 'baseline' ? '/baseline/' : '/runtime/'
      workers.set(key, new Worker(path + 'position-vision.js', { type: 'module' }))
    }
    const worker = workers.get(key)
    // Always ask for a fresh decode, including for the repeated warm-up images.
    const id = nextId++
    const request = { type: 'scan', id, sourceId: id, file, photo, photoCorners }
    const reply = await new Promise((resolve, reject) => {
      worker.onerror = event => reject(new Error(event.message || 'Worker failed to start'))
      worker.onmessageerror = () => reject(new Error('Invalid worker response'))
      worker.onmessage = ({ data }) => {
        if (data.id !== id) reject(new Error('Unexpected scan ID'))
        else if (data.type !== 'progress') {
          if (warmups) data.ms = performance.now() - started
          resolve(data)
        }
      }
      if (start && !photo) worker.postMessage({ type: 'prepare' })
      const started = warmups && performance.now()
      worker.postMessage(request)
    })
    if (reply.type === 'error' && !reply.message.includes(photo ? 'directly above' : 'find a complete board')) {
      throw new Error(key + ' ' + file.name + ': ' + reply.message)
    }
    return reply
  }
  try {
    const replies = []
    for (const [i, { name, photoCorners }] of [...files.slice(0, warmups), ...files].entries()) {
      const response = await fetch('/images/' + name)
      if (!response.ok) throw new Error('Missing ' + name)
      const image = await response.blob()
      const file = new File([image], name, { type: image.type })
      if (!warmups) {
        replies.push(await read('candidate', file, photoCorners))
        continue
      }
      const order = i % 2 ? ['candidate', 'baseline'] : ['baseline', 'candidate']
      const pair = { first: order[0] }
      for (const key of order) pair[key] = await read(key, file)
      if (i >= warmups) replies.push(pair)
    }
    return { browser: navigator.userAgent, isolated: crossOriginIsolated, replies }
  } finally {
    for (const worker of workers.values()) worker.terminate()
  }
}

export const PAIR_WARMUPS = 4

export async function runWorker(out, assets, images, { paired = false, photo = false } = {}) {
  const files = new Map(assets)
  for (const { file, format, bytes } of images) files.set('/images/' + file, ['image/' + format, bytes])
  files.set('/', ['text/html', '<!doctype html><link rel="icon" href="data:,"><script src="/scan.js"></script>'])
  files.set('/scan.js', ['text/javascript', `
    ${scan}
    const done = result => fetch('/done', { method: 'POST', body: JSON.stringify(result) })
    scan(${JSON.stringify(images.map(({ file, photoCorners }) => ({ name: file, photoCorners })))}, ${paired ? PAIR_WARMUPS : 0}, ${Boolean(photo)})
      .then(done, error => done({ error: String(error) }))
  `])

  const result = Promise.withResolvers()
  const hits = new Set()
  let timer
  function timeout(path) {
    clearTimeout(timer)
    timer = setTimeout(() => result.reject(new Error('Chrome worker timed out after ' + path)), 60_000)
  }
  const server = createServer(async (request, response) => {
    const host = '127.0.0.1:' + server.address().port
    if (request.headers.host !== host) return response.writeHead(403).end()
    try {
      if (request.method === 'POST' && request.url === '/done' && request.headers.origin === 'http://' + host) {
        let body = ''
        request.setEncoding('utf8')
        for await (const chunk of request) {
          body += chunk
          if (body.length > (paired ? 4_000_000 : 2_000_000)) throw new Error('Worker response too large')
        }
        result.resolve(JSON.parse(body))
        response.writeHead(204).end()
        return
      }
      const file = files.get(request.url)
      if (!file || request.method !== 'GET') return response.writeHead(404).end()
      hits.add(request.url)
      timeout(request.url)
      response.writeHead(200, {
        'Content-Type': file[0], 'Cache-Control': 'no-store',
        'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Opener-Policy': 'same-origin',
        'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; img-src data:",
      })
      response.end(file[1])
    } catch (error) {
      response.writeHead(500).end()
      result.reject(error)
    }
  })
  const profile = await mkdtemp(resolve(out, '.worker-'))
  let child
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    timeout('startup')
    child = spawn(process.env.CHROME_BIN || 'google-chrome', [
      '--headless=new', '--user-data-dir=' + profile, '--use-mock-keychain', '--disable-background-networking',
      '--disable-gpu', '--disable-default-apps', '--disable-component-update', '--disable-extensions', '--disable-sync',
      '--disable-breakpad', '--renderer-process-limit=1', '--disable-features=MediaRouter,Translate',
      '--no-default-browser-check', '--no-first-run', '--no-proxy-server',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      'http://127.0.0.1:' + server.address().port + '/',
    ], { stdio: 'ignore' })
    child.on('error', result.reject)
    child.on('exit', (code, signal) => result.reject(new Error('Chrome exited early: ' + (signal || code))))
    const report = await result.promise
    if (report.error) throw new Error(report.error)
    if (!report.isolated) throw new Error('Chrome did not enable cross-origin isolation')
    for (const name of assets.keys()) if (!hits.has(name)) throw new Error('Worker did not load ' + name)
    return report
  } finally {
    clearTimeout(timer)
    server.close()
    server.closeAllConnections()
    if (child?.pid && child.exitCode === null && !child.signalCode) {
      const exited = once(child, 'exit')
      const force = setTimeout(() => child.kill('SIGKILL'), 4000)
      child.kill('SIGTERM')
      await exited.finally(() => clearTimeout(force))
    }
    await rm(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 120 })
  }
}
