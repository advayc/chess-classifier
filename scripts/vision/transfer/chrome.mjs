// Use Chrome's private pipe transport. No HTTP server, open debugger port or user profile is needed.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { join } from 'node:path'

function connect(child) {
  const pending = new Map()
  let counter = 0, buffer = '', failure
  function fail(error) {
    failure = error
    for (const request of pending.values()) request.reject(error)
    pending.clear()
  }
  child.on('error', fail)
  child.on('exit', (code, signal) => fail(new Error(`Chrome exited (${signal || code})`)))
  child.stdio[3].on('error', fail)
  child.stdio[4].setEncoding('utf8')
  child.stdio[4].on('data', chunk => {
    const frames = (buffer + chunk).split('\0')
    buffer = frames.pop()
    for (const frame of frames) {
      const message = JSON.parse(frame)
      if (message.method === 'Network.requestWillBeSent') {
        const url = message.params.request.url
        if (!url.startsWith('data:') && url !== 'about:blank') fail(new Error('Unexpected external resource'))
      }
      const request = pending.get(message.id)
      if (!request) continue
      if (message.error) request.reject(new Error(message.error.message))
      else request.resolve(message.result)
    }
  })
  return async (method, params = {}, sessionId) => {
    if (failure) throw failure
    const id = ++counter
    const request = Promise.withResolvers()
    pending.set(id, request)
    const timer = setTimeout(() => request.reject(new Error('Chrome timed out at ' + method)), 30_000)
    try {
      child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0')
      return await request.promise
    } finally {
      clearTimeout(timer)
      pending.delete(id)
    }
  }
}

export async function withChrome(folder, run) {
  const child = spawn(process.env.CHROME_BIN || 'google-chrome', [
    '--headless=new', '--remote-debugging-pipe', '--user-data-dir=' + join(folder, 'profile'),
    '--use-mock-keychain', '--no-default-browser-check', '--no-first-run', '--disable-default-apps',
    '--disable-gpu', '--disable-extensions', '--disable-sync', '--disable-breakpad', '--disable-component-update',
    '--disable-background-networking', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND',
    '--disable-features=MediaRouter,Translate,OptimizationHints,AutofillServerCommunication',
    '--disable-background-timer-throttling', '--renderer-process-limit=1', '--mute-audio', '--lang=en-US',
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
  const send = connect(child)
  try {
    const { product, revision } = await send('Browser.getVersion')
    const { targetInfos } = await send('Target.getTargets')
    const blank = targetInfos.find(target => target.type === 'page' && target.url === 'about:blank')
    const { targetId } = blank ?? await send('Target.createTarget', { url: 'about:blank' })
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
    const page = (method, params) => send(method, params, sessionId)
    await page('Page.enable')
    await page('Network.enable')
    await page('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 })
    const { frameTree } = await page('Page.getFrameTree')
    return await run(page, frameTree.frame.id, { product, revision })
  } finally {
    if (child.pid && child.exitCode === null && !child.signalCode) {
      const exited = once(child, 'exit')
      const timer = setTimeout(() => child.kill('SIGKILL'), 4000)
      await send('Browser.close').catch(() => child.kill('SIGTERM'))
      await exited.finally(() => clearTimeout(timer))
    }
  }
}
