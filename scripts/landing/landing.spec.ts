import { expect, test, type Page } from '@playwright/test'
import { Chess } from 'chess.js'
import example from '../../src/components/landing/scan-example.json' with { type: 'json' }
import { EXAMPLE_SCREENSHOT } from '../../src/screenshot'
import { modelHub, photoReport, socialImagePath } from '../../src/project-links'

test('existing preview and credit links resolve to the current assets', async ({ request }) => {
  for (const [path, destination, type] of [
    ['/og.png', socialImagePath, 'image/png'],
    ['/landing/blurred.jpg', '/landing/blurred.webp', 'image/webp'],
    ['/third-party-notices.txt', '/runtime/third-party-notices.txt', 'text/plain'],
  ]) {
    const response = await request.get(path)
    expect(response.status()).toBe(200)
    expect(new URL(response.url()).pathname).toBe(destination)
    expect(response.headers()['content-type']).toContain(type)
  }
})

test('the landing page stays lightweight through navigation, replay and comparison', async ({ page, isMobile }) => {
  const heavy: string[] = []
  page.on('request', request => {
    if (/legacy\.html|stockfish-19|\.(wasm|onnx|mp4)$/.test(request.url())) heavy.push(request.url())
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.locator('iframe')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  if (isMobile) {
    const menu = page.getByRole('button', { name: 'Menu' })
    await menu.tap()
    await expect(page.getByRole('button', { name: 'Close' })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(menu).toHaveAttribute('aria-expanded', 'false')
    await menu.tap()
  }
  await page.getByRole('navigation', { name: 'Main' }).getByText('Game review').click()
  await expect(page).toHaveURL('/#game-review')
  const slider = page.getByRole('slider', { name: 'Game evaluation' })
  await expect(slider).toHaveValue('31')
  await slider.press('Home')
  await expect(slider).toHaveValue('0')
  await expect(page.getByRole('button', { name: 'Previous move' })).toBeDisabled()
  await slider.press('End')
  await expect(slider).toHaveValue('33')
  await expect(page.getByText(/Checkmate. The bishop/)).toBeVisible()
  await page.getByRole('button', { name: 'Qb8+' }).click()
  await page.getByRole('button', { name: 'Qb8+' }).press('ArrowRight')
  await expect(page.getByRole('button', { name: 'Nxb8' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Nxb8' })).toBeFocused()

  const square = page.getByRole('radio', { name: 'c4, White bishop' })
  await expect(square).toBeChecked()
  await square.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'd4, Empty square' })).toBeChecked()
  await expect(page.getByRole('radio', { name: 'd4, Empty square' })).toBeFocused()
  await page.getByRole('button', { name: 'Position', exact: true }).click()
  await square.click()
  await expect(page.locator('#bettertile mark')).toHaveText('B')
  await expect(page.getByRole('heading', { name: 'White bishop on c4' })).toBeVisible()
  await page.getByText('How accurate is BetterTile?').click()
  await expect(page.getByRole('link', { name: 'Read the results and limitations' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'See the benchmark' })).toHaveAttribute('href', photoReport)
  await page.getByText('Can I use the model in my own project?').click()
  await expect(page.getByRole('link', { name: 'reader and both ONNX models on Hugging Face' })).toHaveAttribute('href', modelHub)
  expect(heavy).toEqual([])

  await expect(page.getByRole('dialog')).toHaveCount(0)
  for (const [film, path] of [['comparison', '/landing/three-reader-full.mp4'], ['scan', '/landing/complete-scan.mp4']]) {
    const button = page.getByRole('button', { name: 'Play ' + film })
    await expect(button).toBeVisible()
    await expect(page.getByRole('link', { name: 'Full ' + film })).toHaveAttribute('href', path)
  }
})

test('review and position retain their work across tabs and history', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('main').getByRole('link', { name: 'Review a game' }).click()
  await expect(page).toHaveURL('/review')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  const user = page.getByLabel('Chess.com username or game URL')
  await user.fill('example')
  await page.getByRole('tab', { name: 'Review' }).press('ArrowRight')
  await expect(page).toHaveURL('/position')
  const board = page.locator('#mode-panel-position')
  await expect(page.locator('iframe')).toHaveCount(0)
  await board.getByRole('tab', { name: 'FEN' }).click()
  await expect(board.locator('#fen-input')).toBeVisible()
  await page.getByRole('tab', { name: 'Review' }).click()
  await expect(page).toHaveURL('/review')
  await expect(user).toHaveValue('example')
  await page.goBack()
  await expect(board.getByRole('tab', { name: 'FEN' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('link', { name: 'BetterTile home' }).click()
  await expect(page).toHaveURL('/')
})

test('the complete example PGN opens in review, ready to analyze', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Open in review' }).click()
  await expect(page).toHaveURL('/review?example=opera')
  await expect(page.getByRole('button', { name: 'Review PGN' })).toBeEnabled()
  const game = new Chess()
  game.loadPgn(await page.locator('textarea#review-import').inputValue())
  expect(game.history().slice(-3)).toEqual(['Qb8+', 'Nxb8', 'Rd8#'])
  expect(game.isCheckmate()).toBe(true)
})

test('scan the example with the actual worker and match the opening position', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'scan this example' }).click()
  await expect(page).toHaveURL('/position?example=bishop')
  await checkScan(page)
  await expect(page.locator('input[name=turn][value=b]')).toBeChecked()
  await expect(page.locator('#scan-message')).toContainText('3.Bc4')
})

async function checkScan(page: Page) {
  const board = page.locator('#mode-panel-position')
  await expect(board.locator('#board-heading')).toHaveText('Review position', { timeout: 20000 })
  const read = await board.locator('#chessboard .square').evaluateAll(squares =>
    squares.map(square => square.getAttribute('data-piece') || '1').join(''))
  const expected = example.placement.replaceAll('/', '').replace(/[1-8]/g, n => '1'.repeat(Number(n)))
  expect(read).toBe(expected)
}

for (const method of ['choose', 'paste', 'drop'] as const) {
  test(`a screenshot can go straight to the editor via ${method}`, async ({ page }) => {
    const uploads: string[] = []
    await page.goto('/')
    const origin = new URL(page.url()).origin
    page.on('request', request => {
      if (request.method() !== 'GET' || (request.url().startsWith('http') && new URL(request.url()).origin !== origin)) {
        uploads.push(request.url())
      }
    })
    const input = page.locator('input[type=file]')
    await input.setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('notes') })
    await expect(page.getByRole('main').getByRole('alert')).toContainText('Choose a PNG')
    if (method === 'choose') {
      const picker = page.waitForEvent('filechooser')
      await page.getByRole('button', { name: /choose a screenshot/i }).click()
      await (await picker).setFiles('public/runtime/bettertile-example.jpg')
    } else {
      await page.evaluate(async ({ method, path }) => {
        const image = await (await fetch(path)).blob()
        const transfer = new DataTransfer()
        transfer.items.add(new File([image], 'board.jpg', { type: 'image/jpeg' }))
        const event = new Event(method, { bubbles: true, cancelable: true })
        Object.defineProperty(event, method === 'paste' ? 'clipboardData' : 'dataTransfer', { value: transfer })
        window.dispatchEvent(event)
      }, { method, path: EXAMPLE_SCREENSHOT })
    }
    await expect(page).toHaveURL('/position')
    await checkScan(page)
    expect(uploads).toEqual([])
  })
}

test('a delayed screenshot example yields to manual input', async ({ page }) => {
  const started = page.waitForRequest('**' + EXAMPLE_SCREENSHOT)
  await page.route('**' + EXAMPLE_SCREENSHOT, () => { /* hold the request until cancellation */ })
  await page.goto('/position?example=bishop')
  await started
  const cancelled = page.waitForEvent('requestfailed', request => request.url().endsWith(EXAMPLE_SCREENSHOT))
  const board = page.locator('#mode-panel-position')
  await board.getByRole('tab', { name: 'FEN' }).click()
  await cancelled
  await expect(board.locator('#fen-input')).toBeVisible()
  await expect(page.locator('#scan-error')).toHaveText('')
})

test('the inline theme initializer runs before hydration and tolerates blocked storage', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => route.request().resourceType() === 'script' ? route.abort() : route.continue())
  await page.addInitScript(() => {
    if (location.pathname === '/licenses') {
      Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Blocked', 'SecurityError') } })
    } else {
      localStorage.setItem('quiet-square-theme', 'dark')
    }
  })
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.evaluate(() => localStorage.setItem('bettertile-theme', 'light'))
  await page.goto('/position')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.goto('/licenses')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  expect(errors).toEqual([])
})

test('light and dark mode work across BetterTile, both workspaces and the model report', async ({ page }) => {
  const themeColor = page.locator('head meta[name="theme-color"]')
  await page.goto('/')
  const root = page.locator('html')
  await expect(root).toHaveAttribute('data-theme', 'light')
  await expect(themeColor).toHaveAttribute('content', '#f7f8fa')
  await page.getByRole('button', { name: 'Switch to dark mode' }).click()
  await expect(root).toHaveCSS('color-scheme', 'dark')
  for (const path of ['/position', '/review', '/licenses', '/how-it-works']) {
    await page.goto(path)
    await expect(page).toHaveTitle(/BetterTile/)
    await expect(root).toHaveCSS('color-scheme', 'dark')
    await expect(themeColor).toHaveAttribute('content', '#101319')
    await expect(page.getByRole('button', { name: 'Switch to light mode' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'BetterTile home' })).toBeVisible()
  }
  await expect(page.locator('.how-bench')).toHaveAttribute('src', '/how-it-works/bench.svg')
  await page.getByRole('button', { name: 'Switch to light mode' }).click()
  await expect(page.locator('.how-bench')).toHaveAttribute('src', '/how-it-works/bench-light.svg')
  await page.reload()
  await expect(root).toHaveCSS('color-scheme', 'light')
  await expect(themeColor).toHaveAttribute('content', '#f7f8fa')
})

test('the visible previews play inline, stop when hidden and preserve manual pause', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto('/')
  const comparison = page.getByLabel('BetterTile scan time comparison')
  await expect(comparison).not.toHaveAttribute('src')
  await comparison.scrollIntoViewIfNeeded()
  await expect(comparison).toHaveJSProperty('paused', false)
  await expect.poll(() => comparison.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Pause comparison' }).click()
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(comparison).toHaveJSProperty('paused', true)
  await comparison.scrollIntoViewIfNeeded()
  await expect(page.getByRole('button', { name: 'Play comparison' })).toBeVisible()
  await page.goto('/position')
  const scan = page.locator('#source-screenshot video')
  await expect(scan).toHaveJSProperty('paused', false)
  await expect(scan).toHaveJSProperty('muted', true)
  await page.getByRole('tab', { name: 'FEN' }).click()
  await expect(scan).toHaveJSProperty('paused', true)
  await page.getByRole('tab', { name: 'Screenshot' }).click()
  await expect(scan).toHaveJSProperty('paused', false)
  await page.getByRole('button', { name: 'Pause scan' }).click()
  await expect(scan).toHaveJSProperty('paused', true)
})

test('Position shares board preferences and loads the engine only for analysis', async ({ page }) => {
  const requests: string[] = []
  page.on('request', request => requests.push(request.url()))
  await page.goto('/position')
  await expect(page.locator('#chessboard .square')).toHaveCount(64)
  await expect(page.locator('#review-heading, iframe, .theme-preview')).toHaveCount(0)
  expect(requests.filter(url => /legacy\.html|stockfish|pgn-reader|\.wasm|\.onnx|\.mp4/.test(url))).toEqual([])
  await page.getByRole('tab', { name: 'FEN' }).click()
  await page.locator('#fen-input').fill('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1')
  await page.locator('#load-fen').click()
  await expect(page.locator('#board-heading')).toHaveText('FEN position')
  await page.locator('#board-settings summary').click()
  await page.getByLabel('Show coordinates').uncheck()
  await page.keyboard.press('Escape')
  await expect(page.locator('#chessboard .board-coordinate')).toHaveCount(0)
  await page.locator('#analyze').click()
  await expect(page.locator('#engine-status')).toContainText('Search complete', { timeout: 20000 })
  await expect(page.locator('.move-row').first()).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#source-fen')).toBeHidden()
  await page.locator('#next').click()
  await expect(page.locator('#use-preview')).toBeVisible()
  await page.getByRole('tab', { name: 'Review' }).click()
  await expect(page.locator('#mode-panel-review .square')).toHaveCount(64)
  await expect(page.locator('#mode-panel-review .board-coordinate')).toHaveCount(0)
  await page.getByRole('tab', { name: 'Position', exact: true }).click()
  await expect(page.locator('#use-preview')).toBeVisible()
  await page.locator('#use-preview').click()
  await expect(page.locator('#engine-status')).toContainText('Search complete', { timeout: 20000 })
  await page.getByRole('button', { name: /Back to setup/ }).click()
  await expect(page.locator('#fen-input')).toBeVisible()
  await expect(page.locator('#history-moves [aria-current]')).toHaveAttribute('data-ply', '1')
})

test('photo mode reads a physical board locally and preserves its review overlay', async ({ page }) => {
  const requests: string[] = []
  const models: string[] = []
  await page.goto('/position')
  page.on('request', request => {
    if (request.method() === 'POST') requests.push(request.url())
    if (request.url().endsWith('.onnx')) models.push(new URL(request.url()).pathname)
  })
  await page.getByLabel('Physical board photo').check()
  await page.locator('#file-input').setInputFiles('docs/vision/photo/fixture.jpg')
  await expect(page.locator('#detection summary')).toContainText('Corrected photo', { timeout: 20000 })
  await expect(page.locator('#detection-photo')).toHaveAttribute('href', /^blob:/)
  await expect(page.locator('#chessboard [data-square="e8"]')).toHaveAttribute('data-piece', 'k')
  await expect(page.locator('#chessboard [data-square="b6"]')).toHaveAttribute('data-piece', 'K')
  await expect(page.locator('#scan-message')).toContainText('orientation')
  await page.locator('#crop-button').click()
  await expect(page.locator('#crop-image')).toBeVisible()
  await page.locator('#crop-editor').press('Escape')
  await expect(page.locator('#detection')).toBeVisible()
  expect(requests).toEqual([])
  expect(models).toEqual(['/runtime/photo-v5-1.onnx'])
})

test('the photo showcase plays on demand and opens the pictured position', async ({ page }) => {
  await page.goto('/bettertile#photos')
  const demo = page.locator('#photos')
  const report = demo.getByRole('link', { name: 'Read the report (PDF)' })
  await expect(report).toHaveAttribute('href', '/docs/bettertile-report.pdf')
  const pdf = await page.request.get('/docs/bettertile-report.pdf')
  expect(pdf.headers()['content-type']).toContain('application/pdf')
  const video = demo.locator('video')
  await expect(video).not.toHaveAttribute('src')
  await demo.getByRole('button', { name: 'Play photo demo' }).click()
  await expect.poll(() => video.evaluate(v => (v as HTMLVideoElement).currentTime)).toBeGreaterThan(0)
  await demo.getByRole('button', { name: 'Pause photo demo' }).click()
  await expect(video).toHaveJSProperty('paused', true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await demo.getByRole('link', { name: 'Try this photo' }).click()
  await expect(page.getByLabel('Physical board photo')).toBeChecked()
  await expect(page.locator('#detection summary')).toContainText('Corrected photo', { timeout: 20000 })
  const squares = await page.locator('#chessboard .square').evaluateAll(cells =>
    cells.map(cell => cell.getAttribute('data-piece') || '1').join(''))
  expect(squares).toBe('r1b1kb1r/ppqp1ppp/2n1pn2/8/3NP3/2N3P1/PPP2P1P/R1BQKB1R'.replaceAll('/', '').replace(/\d/g, n => '1'.repeat(Number(n))))
  await page.goto('/#photos')
  await demo.getByRole('link', { name: 'Scan your board' }).click()
  await expect(page.getByLabel('Physical board photo')).toBeChecked()
  await expect(page.locator('#dropzone')).toContainText('Drop a board photo')
  await expect(page.locator('#source-screenshot video')).toHaveAccessibleName('Overhead photo becoming a digital chessboard')
})
