// The production module resolves WASM and model URLs relative to its own HTTP URL.
// Serve a fixed set of in-memory files on loopback, with no filesystem or Internet routes.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { resolve } from 'node:path'

// Runs inside Chrome. Only encoded image bytes enter the worker, never expected
// placements or board bounds. The app's scan message triggers decoding and resizing.
async function scan(files) {
  let worker
  try {
    const replies = []
    for (const [id, file] of files.entries()) {
      const response = await fetch('/images/' + file)
      if (!response.ok) throw new Error('Missing ' + file)
      const image = await response.blob()
      worker ??= new Worker('/runtime/position-vision.js', { type: 'module' })
      const reply = await new Promise((resolve, reject) => {
        worker.onerror = event => reject(new Error(event.message || 'Worker failed to start'))
        worker.onmessageerror = () => reject(new Error('Invalid worker response'))
        worker.onmessage = ({ data }) => {
          if (data.id !== id) reject(new Error('Unexpected scan ID'))
          else if (data.type !== 'progress') resolve(data)
        }
        if (id === 0) worker.postMessage({ type: 'prepare' })
        worker.postMessage({ type: 'scan', id, sourceId: id, file: new File([image], file, { type: image.type }) })
      })
      if (reply.type === 'error' && !reply.message.includes('find a complete board')) {
        throw new Error(file + ': ' + reply.message)
      }
      replies.push(reply)
    }
    return { browser: navigator.userAgent, isolated: crossOriginIsolated, replies }
  } finally {
    worker?.terminate()
  }
}

export async function runWorker(out, assets, images) {
  const files = new Map(assets)
  for (const { file, format, bytes } of images) files.set('/images/' + file, ['image/' + format, bytes])
  files.set('/', ['text/html', '<!doctype html><link rel="icon" href="data:,"><script src="/scan.js"></script>'])
  files.set('/scan.js', ['text/javascript', `
    ${scan}
    const done = result => fetch('/done', { method: 'POST', body: JSON.stringify(result) })
    scan(${JSON.stringify(images.map(image => image.file))})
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
          if (body.length > 2_000_000) throw new Error('Worker response too large')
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
