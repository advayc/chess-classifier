import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { withChrome } from './chrome.mjs'

// Runs against the real file input, board, crop editor and detection overlay in an offline tab.
async function exerciseUpload(startApp, chessKid) {
  const el = id => document.getElementById(id)
  function check(ok, message) {
    if (!ok) throw new Error(message)
  }
  let request, reply, copied, engine, command
  // The private pipe harness permits only data: resources, including local previews.
  const previews = new Map()
  URL.createObjectURL = file => previews.get(file.name)
  window.Worker = class {
    postMessage(scan) {
      if (typeof scan === 'string') {
        engine = data => flush(() => this.onmessage({ data }))
        if (scan.startsWith('position ')) command = scan
        return
      }
      if (scan.type !== 'scan') return
      request = scan
      reply = data => flush(() => this.onmessage({ data: { ...data, id: scan.id } }))
    }
  }
  Object.defineProperty(navigator, 'clipboard', { value: { writeText(text) { copied = text } } })
  const flush = startApp()
  // Commit each simulated user action before making synchronous DOM assertions.
  const click = element => flush(() => element.click())
  async function until(ready, label) {
    for (let frame = 0; frame < 120; frame++) {
      if (ready()) return
      await new Promise(resolve => requestAnimationFrame(resolve))
    }
    throw new Error('Timed out waiting for ' + label)
  }

  async function upload(name, height = 128) {
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = height
    previews.set(name, canvas.toDataURL())
    const png = await new Promise(resolve => canvas.toBlob(resolve))
    const transfer = new DataTransfer()
    transfer.items.add(new File([png], name, { type: 'image/png' }))
    el('file-input').files = transfer.files
    flush(() => el('file-input').dispatchEvent(new Event('change', { bubbles: true })))
    check(request?.file.name === name, 'Expected a scan of ' + name)
  }
  function succeed(placement, height = 128, clipped = false, borderline = -1) {
    const margin = clipped ? 8 : 0
    const side = height + 2 * margin
    const tiles = Array.from({ length: 64 }, (_, i) => {
      if (i === borderline) return { confidence: 0.9797, uncertain: true }
      const uncertain = clipped && (i < 8 || i >= 56 || i % 8 === 0 || i % 8 === 7)
      return { confidence: uncertain ? 0.5 : 1, uncertain }
    })
    reply({ type: 'result', result: {
      placement, orientation: 'white', orientationUncertain: true, reliable: !clipped && borderline < 0, clipped,
      uncertain: tiles.flatMap((tile, i) => tile.uncertain ? [i] : []),
      detection: {
        placement, source: { width: 128, height }, bounds: { x: (128 - side) / 2, y: -margin, width: side, height: side },
        tiles,
      },
    } })
  }
  function copyFen() {
    copied = null
    click(el('copy-fen'))
    return copied
  }
  function checkHeld() {
    check(document.querySelector('[data-square="h8"]').dataset.piece === 'R', 'The previous board remains visible')
    check(el('copy-fen').disabled && !copyFen(), 'Cannot copy the previous FEN during replacement')
    check(el('rotate-import').hidden && el('flip-board').disabled, 'Previous orientation is locked')
    check(el('analyze').disabled && el('detection').hidden, 'Previous analysis and overlay are unavailable')
  }

  const square = name => document.querySelector(`#chessboard [data-square="${name}"]`)
  await upload('original.png')
  succeed('4k3/8/8/8/8/8/8/R3K3')
  check(el('scan-message').textContent.includes('Correct orientation'), 'Prompt for an ambiguous bottom side')
  click(el('rotate-import'))
  const previous = '3K3R/8/8/8/8/8/8/3k4 w - - 0 1'
  check(copyFen() === previous, 'Manual orientation correction changes the FEN')

  await upload('small.png', 79)
  checkHeld()
  reply({ type: 'error', message: 'Image too small' })
  await el('source-thumbnail').decode()
  checkHeld()
  check(!el('scan-error').hidden && el('crop-button').disabled, 'A 79px source cannot be cropped')
  click(el('remove-button'))
  check(copyFen() === previous && el('source-name').textContent === 'original.png', 'Dismissal restores the accepted scan')
  check(document.querySelector('#chessboard .square').dataset.square === 'h1', 'Black remains at the bottom')
  check(!el('rotate-import').hidden && !el('detection').hidden, 'Orientation correction and overlay return')
  await openCrop()
  submitCrop()
  succeed('4k3/8/8/8/8/8/8/R3K3')
  check(copyFen() === previous, 'An ambiguous crop cannot silently undo a manual correction')
  check(document.querySelector('#chessboard .square').dataset.square === 'h1', 'The corrected view survives a retry')
  click(square('h8'))
  click(square('h7'))
  check(square('h7').dataset.piece === 'R', 'A move was played on the corrected position')
  await openCrop()
  submitCrop()
  succeed('4k3/8/8/8/8/8/8/R3K3')
  check(copyFen() === previous, 'Rescanning from a variation retains the corrected screenshot orientation')

  await upload('cancel.png')
  click(el('remove-button'))
  reply({ type: 'error', message: 'Late failure' })
  check(el('scan-error').hidden && copyFen() === previous, 'A late reply cannot undo cancellation')

  await upload('replacement.png', 80)
  reply({ type: 'error', message: 'Select the board' })
  await el('source-thumbnail').decode()
  await until(() => !el('crop-button').disabled, 'the crop action')
  click(el('crop-button'))
  check(el('scan-crop').disabled, 'Cannot submit while the crop image decodes')
  await el('crop-image').decode()
  await until(() => !el('scan-crop').disabled, 'the decoded crop')
  submitCrop()
  check(request.crop?.w * 128 === 80 && request.crop.h === 1, 'An 80px source submits an 80px square')
  succeed('4k3/8/8/8/8/8/4P3/4K3', 80)
  check(copyFen() === '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', 'A successful rescan commits the replacement')
  check(el('scan-error').hidden && !el('analyze').disabled, 'The replacement can be analyzed')

  await upload('clipped.png')
  succeed('8/6k1/8/8/2K5/8/8/8', 128, true)
  check(el('scan-message').textContent.includes('Widen'), 'A clipped board should invite a wider crop')
  check(el('scan-message').textContent.includes('Correct orientation'), 'Keep the viewing direction prompt')
  check(el('detection').querySelectorAll('.uncertain-box').length === 28, 'Mark the full outer ring for review')

  const marks = () => document.querySelectorAll('#chessboard .square.uncertain').length
  click(square('c4'))
  click(square('c5'))
  check(marks() === 0 && el('rotate-import').hidden, 'The new move has no screenshot marks')
  click(el('history-previous'))
  check(marks() === 28 && !el('rotate-import').hidden, 'Returning to the start restores review')
  check(el('board-heading').textContent === 'Review position', 'The history root is still the imported position')
  click(el('history-next'))
  click(document.querySelector('input[name=turn][value=w]'))
  check(el('game-history').hidden && el('scan-message').hidden, 'A detached edit cannot direct you to removed history')

  const rooks = 'r3k2r/8/8/8/8/8/8/R3K2R'
  await upload('setup.png', 214)
  succeed(rooks, 214)
  click(document.querySelector('input[name=turn][value=b]'))
  click(document.querySelector('.castling input[value=Q]'))
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el('fullmove'), '31')
  flush(() => el('fullmove').dispatchEvent(new Event('input', { bubbles: true })))
  const setup = rooks + ' b Kkq - 0 31'
  check(copyFen() === setup, 'User-specified fields are part of the scan setup')
  click(el('rotate-import'))
  click(el('rotate-import'))
  check(copyFen() === setup, 'Undoing orientation restores setup')
  function submitCrop() {
    const id = request.id
    click(el('scan-crop'))
    check(request.id > id && request.crop, 'Expected a new scan with the selected crop')
  }
  async function openCrop() {
    await el('source-thumbnail').decode()
    await until(() => !el('crop-button').disabled, 'the crop action')
    click(el('crop-button'))
    await el('crop-image').decode()
    await until(() => !el('scan-crop').disabled, 'the decoded crop')
  }
  await openCrop()
  el('crop-y').value = '1000'
  flush(() => el('crop-y').dispatchEvent(new Event('input', { bubbles: true })))
  submitCrop()
  check(Math.abs(request.crop.y + request.crop.h - 1) < 1e-6, 'The slider moves the crop to the bottom edge')
  const initial = JSON.stringify(request.crop)
  succeed(rooks, 214)
  check(copyFen() === setup, 'An identical position on the same source keeps the setup')
  await openCrop()
  submitCrop()
  check(JSON.stringify(request.crop) === initial, 'Reopening a crop restores the last submitted bounds')
  succeed(rooks, 214)
  click(el('analyze'))
  engine('uciok')
  engine('readyok')
  check(command === 'position fen ' + setup, 'Analysis receives the selected side and castling rights')
  engine('info depth 11 multipv 1 score cp 25 pv e8g8')
  engine('bestmove e8g8')
  check(!el('rotate-import').hidden, 'A completed engine line still allows orientation correction at the root')
  click(el('next'))
  check(el('rotate-import').hidden, 'The preview cannot rotate the imported position')
  click(el('previous'))
  check(!el('rotate-import').hidden, 'The preview returns to the editable scan')
  click(el('next'))
  click(el('use-preview'))
  check(square('g8').dataset.piece === 'k', 'The engine line becomes a variation')
  await openCrop()
  submitCrop()
  succeed(rooks, 214)
  check(copyFen() === setup, 'Rescanning from an engine line restores the setup at the root')
  await upload('another.png')
  succeed(rooks)
  check(copyFen() === rooks + ' w KQkq - 0 1', 'A new source cannot inherit the last setup')

  await upload('check.png')
  succeed('4k3/8/8/8/8/8/4r3/4K3', 128, false, 60)
  const king = square('e1')
  check(king.matches('.check-square.uncertain'), 'The checked king is flagged')
  check(getComputedStyle(king, '::before').boxShadow.includes('inset'), 'The review outline survives check')
  check(getComputedStyle(king, '::after').content.includes('!'), 'The check badge also remains visible')
  const title = document.querySelector('#detection .uncertain-box title').textContent
  check(title.includes('97.9%') && title.includes('flagged'), 'A borderline score stays below the 98% cutoff')

  // A tall queen directly above a king used to overlap it and clip the king at the board edge.
  await upload('tall-pieces.png')
  succeed('7k/P7/8/8/8/8/4Q3/4K3')
  click(el('board-settings').querySelector('summary'))
  await until(() => el('more-pieces'), 'the piece picker')
  click(el('more-pieces'))
  click(el('piece-grid').querySelector('img[src*="/3d_chesskid/"]').closest('button'))
  el('board-settings').open = false
  el('chessboard').style.width = '347px'
  click(square('a7'))
  click(square('a8'))
  check(el('promotion').open, 'Promotion opens the piece picker')
  click(el('promotion-pieces').querySelector('img[src$="/wq.webp"]').closest('button'))
  check(!el('promotion').open && square('a8').dataset.piece === 'Q', 'The promoted queen reaches the board')
  for (const [name, code] of [['e2', 'wq'], ['e1', 'wk'], ['a8', 'wq']]) {
    const cell = square(name)
    const image = cell.querySelector('img')
    check(image.getAttribute('src') === '/themes/pieces/3d_chesskid/' + code + '.webp', 'Expected ChessKid on ' + name)
    image.src = chessKid[code]
    await image.decode()
    check(image.naturalHeight > image.naturalWidth && getComputedStyle(image).objectFit === 'contain',
      'Preserve tall artwork proportions on ' + name)
    const box = image.getBoundingClientRect(), target = cell.getBoundingClientRect()
    check(box.width > 0 && box.height > 0 && ['left', 'top', 'right', 'bottom'].every(
      edge => Math.abs(box[edge] - target[edge]) < 0.1), 'Image must fit its square on ' + name)
  }
}

test('upload recovery preserves the corrected setup and tall promoted pieces fit their squares', {
  skip: !process.env.CHROME_BIN && 'Set CHROME_BIN to run the offline upload test',
}, async t => {
  const folder = await mkdtemp(join(tmpdir(), 'chess-upload-'))
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 4 }))
  const root = fileURLToPath(new URL('../../../', import.meta.url))

  const chessKid = {}
  for (const code of ['wk', 'wq']) {
    const path = join(root, 'public/themes/pieces/3d_chesskid', code + '.webp')
    chessKid[code] = 'data:image/webp;base64,' + await readFile(path, 'base64')
  }
  const { outputFiles } = await build({
    stdin: {
      resolveDir: root, loader: 'tsx',
      contents: `
        import { flushSync } from 'react-dom'
        import { createRoot } from 'react-dom/client'
        import './src/app/globals.css'
        import './src/app/(analysis)/analysis.css'
        import { BoardPreferencesProvider } from './src/components/BoardPreferences'
        import { ScreenshotHandoff } from './src/components/ScreenshotHandoff'
        import { PositionApp } from './src/components/position/PositionApp'
        const root = createRoot(document.getElementById('root'))
        flushSync(() => root.render(
          <BoardPreferencesProvider><ScreenshotHandoff><PositionApp active /></ScreenshotHandoff></BoardPreferencesProvider>
        ))
        export { flushSync }
      `,
    },
    bundle: true, write: false, jsx: 'automatic', globalName: 'workspace', outdir: folder,
    define: { 'location.origin': '"https://offline.invalid"', 'process.env.NODE_ENV': '"production"' },
  })
  await withChrome(folder, async (page, frameId) => {
    const css = outputFiles.find(file => file.path.endsWith('.css')).text
    const js = outputFiles.find(file => file.path.endsWith('.js')).text
    await page('Page.setDocumentContent', { frameId, html: `<!doctype html><style>${css}</style><div id="root" class="app-shell"></div>` })
    const { exceptionDetails } = await page('Runtime.evaluate', {
      expression: '(' + exerciseUpload.toString() + ')(() => {' + js + ';return workspace.flushSync},' + JSON.stringify(chessKid) + ')',
      awaitPromise: true,
    })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
  })
})
