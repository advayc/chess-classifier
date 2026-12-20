import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { sha256 } from '../evaluation/scenes.mjs'
import { withChrome } from './chrome.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const read = path => readFile(join(root, path))

function margins({ geometry: { x, y, side, width }, orientation, layout, san }) {
  if (layout !== 'phone' && layout !== 'review') return ''
  const top = orientation === 'black' ? 'White' : 'Black'
  const bottom = orientation === 'black' ? 'Black' : 'White'
  const line = (name, text, at) => `<div class="tf-${name}" style="top:${at}px;left:${x}px;width:${side}px">${text}</div>`
  const players = line('title', 'Game review', Math.max(3, y - 61)) +
    line('player', top + ' <b>08:42</b>', y - 32) + line('player', bottom + ' <b>07:16</b>', y + side + 6)
  if (layout === 'phone') {
    return players + line('nav', '<span>Moves</span><span>←</span><span>→</span><span>Flip</span>', y + side + 43)
  }
  const moves = []
  const first = Math.max(0, Math.floor((san.length - 1) / 2) - Math.max(1, Math.floor((side - 82) / 30)))
  for (let i = 2 * first; i < san.length; i += 2) {
    moves.push(`<span>${i / 2 + 1}.</span><span>${san[i]}</span><span>${san[i + 1] ?? ''}</span>`)
  }
  return players + `<aside class="tf-panel" style="top:${y}px;left:${x + side + 16}px;width:${width - x - side - 30}px;height:${side}px">
    <h3>Moves</h3><section>${moves.join('')}</section></aside>`
}

async function createPage(folder, originalLayout) {
  const outfile = join(folder, 'board.cjs')
  await build({
    entryPoints: [fileURLToPath(new URL('./board.mjs', import.meta.url))], outfile,
    bundle: true, platform: 'node', format: 'cjs', jsx: 'automatic', loader: { '.css': 'empty' },
  })
  // Load the CommonJS bundle consistently under both Node and the tsx test runner.
  const { boardMarkup } = createRequire(import.meta.url)(resolve(outfile))
  const font = await read('node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2')
  // Reproduce the frozen inputs even after the board fixed tall image sizing.
  const settings = 'src/components/board-settings.css'
  const boardCSS = originalLayout
    ? execFileSync('git', ['show', '93787747445eec7cad204208460a4be42f3c1848:' + settings], { cwd: root })
    : await read(settings)
  if (originalLayout) assert.equal(sha256(boardCSS), 'a2a964c914a9d20df2c0537f804e12d86773c4d80a40bf94b0966e34ca7fc157')
  const css = `
    @font-face { font-family: 'Instrument Sans Variable'; font-style: normal; font-weight: 400 700;
      src: url(data:font/woff2;base64,${font.toString('base64')}) format('woff2') }
    ${await read('src/app/globals.css')}
    ${await read('src/components/board.css')}
    ${boardCSS}
    ${await readFile(new URL('./frame.css', import.meta.url))}
  `
  return async row => {
    let frame = boardMarkup(row)
    for (const url of new Set(frame.match(/\/(?:themes|classes)\/[A-Za-z0-9_/-]+\.webp/g))) {
      const image = await read('public' + url)
      frame = frame.replaceAll(url, 'data:image/webp;base64,' + image.toString('base64'))
    }
    const { x, y, side } = row.geometry
    // The review frame reserves 28 CSS pixels for the evaluation bar plus an 8-pixel gap.
    return `<!doctype html><html data-theme="${row.palette}"><head><meta charset="utf-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:">
      <style>${css} .board-frame { left:${x - 36}px; top:${y}px; width:${side + 36}px }</style>
      </head><body>${margins(row)}${frame}</body></html>`
  }
}

// Evaluated inside the isolated renderer. Check the actual DOM against the plan before capture.
async function inspectBoard(checkPieces) {
  const board = document.querySelector('.chessboard')
  const texture = new Image()
  texture.src = getComputedStyle(board).backgroundImage.slice(5, -2)
  await Promise.all([...document.querySelectorAll('img[src]'), texture].map(image => image.decode()))
  await document.fonts.load('650 13px "Instrument Sans Variable"')
  await document.fonts.ready
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
  const squares = [...board.querySelectorAll('button.square')]
  if (checkPieces) {
    for (const square of squares) {
      if (!square.dataset.piece) continue
      const image = square.querySelector('img')
      const box = image.getBoundingClientRect(), cell = square.getBoundingClientRect()
      if (!image.naturalWidth || box.width <= 0 || box.height <= 0 || getComputedStyle(image).objectFit !== 'contain' ||
          ['top', 'bottom', 'left', 'right'].some(edge => Math.abs(box[edge] - cell[edge]) > 0.1)) {
        throw new Error('Piece image does not fit square ' + square.dataset.square)
      }
    }
  }
  const grid = squares.map(square => square.dataset.piece || '1').join('')
  const placement = grid.match(/.{8}/g).map(rank => rank.replace(/1+/g, cells => String(cells.length))).join('/')
  const { left, top, right, bottom } = board.getBoundingClientRect()
  const count = selector => document.querySelectorAll(selector).length
  return {
    placement, first: squares[0].dataset.square, squares: squares.length, dpr: devicePixelRatio,
    bounds: [left, top, right, bottom].map(value => value * devicePixelRatio),
    coordinates: count('.board-coordinate'), arrows: count('svg.review-arrow'), badges: count('.board-move-class'),
    hints: count('.legal-target'), highlights: count('.last-move'), font: [...document.fonts].some(f => f.status === 'loaded'),
  }
}

async function capture(page, frameId, row, html, originalLayout) {
  const { x, y, side, width, height } = row.geometry
  await page('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: row.dpr, mobile: false })
  await page('Page.setDocumentContent', { frameId, html })
  const { result, exceptionDetails } = await page('Runtime.evaluate', {
    expression: '(' + inspectBoard.toString() + ')(' + !originalLayout + ')', awaitPromise: true, returnByValue: true,
  })
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
  const bounds = [x, y, x + side, y + side].map(value => value * row.dpr)
  assert.deepEqual(result.value, {
    placement: row.raw, first: row.orientation === 'white' ? 'a8' : 'h1', squares: 64, dpr: row.dpr, bounds,
    coordinates: row.coordinates ? 16 : 0, arrows: Number(Boolean(row.annotation.bestArrow)),
    badges: Number(Boolean(row.annotation.moveClass)), hints: row.annotation.targets.length,
    highlights: row.annotation.lastMove ? 2 : 0, font: true,
  }, row.id)
  const { data } = await page('Page.captureScreenshot', {
    format: row.format, quality: row.format === 'jpeg' ? row.quality : undefined,
    fromSurface: true, captureBeyondViewport: false,
  })
  return Buffer.from(data, 'base64')
}

export async function render(plan, out, { originalLayout = false } = {}) {
  await mkdir(join(out, 'images'), { recursive: true })
  const folder = await mkdtemp(join(out, '.chrome-'))
  try {
    const html = await createPage(folder, originalLayout)
    return await withChrome(folder, async (page, frameId, browser) => {
      const images = []
      for (const row of plan.rows) {
        const bytes = await capture(page, frameId, row, await html(row), originalLayout)
        const file = row.id.split('/').at(-1) + (row.format === 'png' ? '.png' : '.jpg')
        await writeFile(join(out, 'images', file), bytes, { flag: 'wx' })
        images.push({ id: row.id, file, sha256: sha256(bytes) })
      }
      return { browser, images }
    })
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 4, retryDelay: 120 })
  }
}
