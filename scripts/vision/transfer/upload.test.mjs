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
        engine = data => this.onmessage({ data })
        if (scan.startsWith('position ')) command = scan
        return
      }
      if (scan.type !== 'scan') return
      request = scan
      reply = data => this.onmessage({ data: { ...data, id: scan.id } })
    }
  }
  Object.defineProperty(navigator, 'clipboard', { value: { writeText(text) { copied = text } } })
  startApp()

  async function upload(name, height = 128) {
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = height
    previews.set(name, canvas.toDataURL())
    const png = await new Promise(resolve => canvas.toBlob(resolve))
    const transfer = new DataTransfer()
    transfer.items.add(new File([png], name, { type: 'image/png' }))
    el('file-input').files = transfer.files
    el('file-input').dispatchEvent(new Event('change'))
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
    el('copy-fen').click()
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
  el('rotate-import').click()
  const previous = '3K3R/8/8/8/8/8/8/3k4 w - - 0 1'
  check(copyFen() === previous, 'Manual orientation correction changes the FEN')

  await upload('small.png', 79)
  checkHeld()
  reply({ type: 'error', message: 'Image too small' })
  await el('source-thumbnail').decode()
  checkHeld()
  check(!el('scan-error').hidden && el('crop-button').disabled, 'A 79px source cannot be cropped')
  el('remove-button').click()
  check(copyFen() === previous && el('source-name').textContent === 'original.png', 'Dismissal restores the accepted scan')
  check(document.querySelector('#chessboard .square').dataset.square === 'h1', 'Black remains at the bottom')
  check(!el('rotate-import').hidden && !el('detection').hidden, 'Orientation correction and overlay return')
  await openCrop()
  el('scan-crop').click()
  succeed('4k3/8/8/8/8/8/8/R3K3')
  check(copyFen() === previous, 'An ambiguous crop cannot silently undo a manual correction')
  check(document.querySelector('#chessboard .square').dataset.square === 'h1', 'The corrected view survives a retry')
  square('h8').click()
  square('h7').click()
  check(square('h7').dataset.piece === 'R', 'A move was played on the corrected position')
  await openCrop()
  el('scan-crop').click()
  succeed('4k3/8/8/8/8/8/8/R3K3')
  check(copyFen() === previous, 'Rescanning from a variation retains the corrected screenshot orientation')

  await upload('cancel.png')
  el('remove-button').click()
  reply({ type: 'error', message: 'Late failure' })
  check(el('scan-error').hidden && copyFen() === previous, 'A late reply cannot undo cancellation')

  await upload('replacement.png', 80)
  reply({ type: 'error', message: 'Select the board' })
  await el('source-thumbnail').decode()
  el('crop-button').click()
  check(el('scan-crop').disabled, 'Cannot submit while the crop image decodes')
  await el('crop-image').decode()
  el('scan-crop').click()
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
  square('c4').click()
  square('c5').click()
  check(marks() === 0 && el('rotate-import').hidden, 'The new move has no screenshot marks')
  el('history-previous').click()
  check(marks() === 28 && !el('rotate-import').hidden, 'Returning to the start restores review')
  check(el('board-heading').textContent === 'Review position', 'The history root is still the imported position')
  el('history-next').click()
  document.querySelector('input[name=turn][value=w]').click()
  check(el('game-history').hidden && el('scan-message').hidden, 'A detached edit cannot direct you to removed history')

  const rooks = 'r3k2r/8/8/8/8/8/8/R3K2R'
  await upload('setup.png', 214)
  succeed(rooks, 214)
  document.querySelector('input[name=turn][value=b]').click()
  document.querySelector('.castling input[value=Q]').click()
  el('fullmove').value = '31'
  el('fullmove').dispatchEvent(new Event('change'))
  const setup = rooks + ' b Kkq - 0 31'
  check(copyFen() === setup, 'User-specified fields are part of the scan setup')
  el('rotate-import').click()
  el('rotate-import').click()
  check(copyFen() === setup, 'Undoing orientation restores setup')
  async function openCrop() {
    await el('source-thumbnail').decode()
    el('crop-button').click()
    await el('crop-image').decode()
  }
  await openCrop()
  el('crop-y').value = '1000'
  el('crop-y').dispatchEvent(new Event('input'))
  el('scan-crop').click()
  const initial = JSON.stringify(request.crop)
  succeed(rooks, 214)
  check(copyFen() === setup, 'An identical position on the same source keeps the setup')
  await openCrop()
  el('scan-crop').click()
  check(JSON.stringify(request.crop) === initial, 'Reopening a crop restores the last submitted bounds')
  succeed(rooks, 214)
  el('analyze').click()
  engine('uciok')
  engine('readyok')
  check(command === 'position fen ' + setup, 'Analysis receives the selected side and castling rights')
  engine('info depth 11 multipv 1 score cp 25 pv e8g8')
  engine('bestmove e8g8')
  check(!el('rotate-import').hidden, 'A completed engine line still allows orientation correction at the root')
  el('next').click()
  check(el('rotate-import').hidden, 'The preview cannot rotate the imported position')
  el('previous').click()
  check(!el('rotate-import').hidden, 'The preview returns to the editable scan')
  el('next').click()
  el('use-preview').click()
  check(square('g8').dataset.piece === 'k', 'The engine line becomes a variation')
  await openCrop()
  el('scan-crop').click()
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
  el('board-settings').open = true
  el('more-pieces').click()
  el('piece-grid').querySelector('img[src*="/3d_chesskid/"]').closest('button').click()
  el('board-settings').open = false
  el('chessboard').style.width = '347px'
  square('a7').click()
  square('a8').click()
  check(el('promotion').open, 'Promotion opens the piece picker')
  el('promotion-pieces').querySelector('img[src$="/wq.webp"]').closest('button').click()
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
  const html = await readFile(join(root, 'public/legacy.html'), 'utf8')
  const css = await readFile(join(root, 'public/legacy.css'), 'utf8')
  const chessKid = {}
  for (const code of ['wk', 'wq']) {
    const path = join(root, 'public/themes/pieces/3d_chesskid', code + '.webp')
    chessKid[code] = 'data:image/webp;base64,' + await readFile(path, 'base64')
  }
  const { outputFiles } = await build({
    entryPoints: [join(root, 'src/main.ts')], bundle: true, write: false,
    define: { 'location.origin': '"https://offline.invalid"' },
  })
  await withChrome(folder, async (page, frameId) => {
    const body = html.slice(html.indexOf('<body>'), html.lastIndexOf('<script'))
    await page('Page.setDocumentContent', { frameId, html: `<!doctype html><style>${css}</style>${body}` })
    const { exceptionDetails } = await page('Runtime.evaluate', {
      expression: '(' + exerciseUpload.toString() + ')(() => {' + outputFiles[0].text + '},' + JSON.stringify(chessKid) + ')',
      awaitPromise: true,
    })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
  })
})
