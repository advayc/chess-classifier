import { expect, test, type Page } from '@playwright/test'
import { Chess } from 'chess.js'
import report from '../../docs/vision/v4/measurements.json' with { type: 'json' }
import { EXAMPLE_SCREENSHOT } from '../../src/screenshot'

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

  const square = page.getByRole('radio', { name: 'c3, White bishop' })
  await expect(square).toBeChecked()
  await square.press('ArrowRight')
  await expect(page.getByRole('radio', { name: 'd3, Empty square' })).toBeChecked()
  await page.getByRole('button', { name: 'Position', exact: true }).click()
  await square.click()
  await expect(page.locator('#bettertile mark')).toHaveText('B')
  await expect(page.getByRole('heading', { name: 'White bishop on c3' })).toBeVisible()
  await page.getByText('How accurate is BetterTile?').click()
  await expect(page.getByRole('link', { name: 'Read the results and limitations' })).toBeVisible()
  expect(heavy).toEqual([])

  const watch = page.getByRole('link', { name: 'Watch the comparison' })
  const dialog = page.getByRole('dialog')
  await watch.click()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Close comparison' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('video')).toHaveJSProperty('paused', true)
})

test('review and position retain their work across tabs and history', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('main').getByRole('link', { name: 'Review a game' }).click()
  await expect(page).toHaveURL('/review')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  const user = page.getByLabel('Chess.com username or game URL')
  await user.fill('example')
  await page.getByRole('tab', { name: 'Review' }).press('ArrowRight')
  await expect(page).toHaveURL('/position')
  const board = page.frameLocator('iframe')
  await expect(board.locator('html')).toHaveAttribute('data-position-ready', 'true')
  await board.getByRole('tab', { name: 'FEN' }).click()
  await expect(board.locator('#fen-input')).toBeVisible()
  await page.getByRole('tab', { name: 'Review' }).click()
  await expect(page).toHaveURL('/review')
  await expect(user).toHaveValue('example')
  await page.goBack()
  await expect(board.getByRole('tab', { name: 'FEN' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('link', { name: 'Chess Engine' }).click()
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

test('scan the example with the actual worker and match the model report', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'scan this example' }).click()
  await expect(page).toHaveURL('/position?example=bishop')
  await checkScan(page)
})

async function checkScan(page: Page) {
  const board = page.frameLocator('iframe')
  await expect(board.locator('#board-heading')).toHaveText('Review position', { timeout: 20000 })
  const read = await board.locator('#chessboard .square').evaluateAll(squares =>
    squares.map(square => square.getAttribute('data-piece') || '1').join(''))
  const expected = report.example.expected.placement.replaceAll('/', '').replace(/[1-8]/g, n => '1'.repeat(Number(n)))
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
      await (await picker).setFiles('docs/vision/v4/example.jpg')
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
  const board = page.frameLocator('iframe')
  await board.getByRole('tab', { name: 'FEN' }).click()
  await cancelled
  await expect(board.locator('#fen-input')).toBeVisible()
  await expect(page.getByText(/example couldn’t load/)).toHaveCount(0)
})
