import { expect, test, type Page } from '@playwright/test'
import { operaGame } from '../../src/review/opera-game'

const shortGame = `[Event "Checkmate"]
[White "Alice"]
[Black "Bob"]
[Result "0-1"]

1. f3 e5 2. g4 Qh4# 0-1`
const archive = shortGame + '\n\n' + operaGame
const square = (page: Page, name: string) => page.locator(`[role=tabpanel]:not([hidden]) .chessboard [data-square="${name}"]`)

test('the review example preserves drafts and a real review can branch and return', async ({ page }) => {
  await page.goto('/review')
  const user = page.getByLabel('Chess.com username or game URL')
  const pgn = page.locator('textarea#review-import')
  await user.fill('example')
  await page.getByRole('button', { name: /Try the Opera Game/ }).click()
  await expect(pgn).toHaveValue(operaGame)
  await page.getByRole('button', { name: 'Back to import' }).click()
  await expect(user).toHaveValue('example')
  await page.getByRole('button', { name: 'PGN', exact: true }).click()
  await pgn.fill(shortGame)
  await page.getByRole('button', { name: 'Review PGN' }).click()
  await expect(page.locator('.paired-move')).toHaveCount(4, { timeout: 20000 })
  await expect(page.locator('#review-heading')).toContainText('Alice')
  await page.getByRole('button', { name: 'Review summary' }).click()
  const graph = page.getByRole('slider', { name: 'Game evaluation' })
  await graph.press('End')
  await expect(graph).toHaveValue('4')
  await expect(square(page, 'h4')).toHaveAttribute('data-piece', 'q')
  await graph.press('Home')
  await expect(square(page, 'd8')).toHaveAttribute('data-piece', 'q')
  await page.getByRole('button', { name: 'Back to moves' }).click()
  await square(page, 'e2').click()
  await expect(square(page, 'e4')).toHaveClass(/legal-target/)
  await square(page, 'e4').click()
  await expect(page.locator('.review-branch-move[aria-current]')).toContainText('e4')
  await page.locator('.review-footer').getByText('Back to game').click()
  await expect(square(page, 'e2')).toHaveAttribute('data-piece', 'P')
  await page.locator('.paired-move').last().click()
  await expect(square(page, 'h4')).toHaveAttribute('data-piece', 'q')
})

test('a stopped review keeps custom move numbers and can branch at its last analyzed move', async ({ page }) => {
  // Complete exactly one ply, then hold the next search until the user stops it.
  await page.route('**/runtime/stockfish-*.js', route => route.fulfill({
    contentType: 'application/javascript',
    headers: { 'Cross-Origin-Embedder-Policy': 'require-corp' },
    body: `
      let started = false
      onmessage = ({ data }) => {
        if (data === 'uci') postMessage('uciok')
        if (data === 'isready') postMessage('readyok')
        if (data.startsWith('go ') && !started) {
          started = true
          postMessage('info depth 14 score cp 20 pv e7e5')
          postMessage('bestmove e7e5')
        }
        if (data === 'stop') postMessage('bestmove e2e4')
      }
    `,
  }))
  await page.goto('/review')
  await page.getByRole('button', { name: 'PGN', exact: true }).click()
  await page.locator('#review-import').fill(`[SetUp "1"]
[FEN "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 37"]

37... e5 38. e4 *`)
  await page.getByRole('button', { name: 'Review PGN' }).click()
  await expect(page.locator('.review-loading')).toContainText('Analyzed 1 of 2')
  const graph = page.getByRole('slider', { name: 'Game evaluation' })
  await graph.press('End')
  await expect(graph).toHaveAttribute('aria-valuetext', 'Move 37, Black')
  await expect(page.locator('.eval-graph-caption')).toContainText('Move 37 · Black')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('.paired-move.active')).toHaveText('e5')
  await square(page, 'e2').click()
  await square(page, 'e4').click()
  await expect(page.locator('.review-branch-move[aria-current]')).toContainText('38.e4')
  await expect(square(page, 'e4')).toHaveAttribute('data-piece', 'P')
})

test('a PGN file opens as history without starting an analysis', async ({ page }) => {
  const engines: string[] = []
  page.on('request', request => { if (request.url().includes('stockfish-19')) engines.push(request.url()) })
  await page.goto('/review')
  await page.locator('.review-page input[type=file]').setInputFiles({
    name: 'sample.pgn', mimeType: 'application/x-chess-pgn', buffer: Buffer.from(archive),
  })
  const games = page.getByRole('region', { name: 'Game history' })
  await expect(games.locator('.sidebar-history-row')).toHaveCount(2)
  await games.locator('select').selectOption('shortest')
  const first = games.locator('.sidebar-history-row').first()
  await expect(first).toContainText('Alice')
  await expect(first.locator('.sidebar-history-player .score-loss')).toHaveText('0')
  await expect(first.locator('.sidebar-history-player .score-win')).toHaveText('1')
  expect(engines).toEqual([])
  await games.locator('select').selectOption('longest')
  await expect(games.locator('.sidebar-history-row').first()).toContainText('Morphy')
  await expect(page.locator('.review-page')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('anonymous players do not inflate the sample for a player named White', async ({ page }) => {
  const games = ['White', '?', '?', '?', '?'].map((name, i) =>
    shortGame.replace('Alice', name).replace('[Black "Bob"]', `[Black "Rival${i}"]\n[BlackElo "1400"]`))
  await page.goto('/review')
  await page.getByRole('button', { name: 'PGN', exact: true }).click()
  await page.locator('#review-import').fill(games.join('\n\n'))
  await page.getByRole('button', { name: 'Review PGN' }).click()
  await expect(page.locator('.sidebar-history-row')).toHaveCount(5)
  await expect(page.getByLabel('Player for Elo estimate')).toHaveValue('White')
  await expect(page.locator('.history-performance-sample')).toContainText('1 PGN game')
  await expect(page.locator('.history-performance-score strong')).toHaveCount(0)
})

test('position handles multiple games, history navigation and the end of a game', async ({ page }) => {
  await page.goto('/position')
  await page.locator('#tab-pgn').click()
  await page.locator('#pgn-input').fill(archive)
  await page.locator('#load-pgn').click()
  await expect(page.locator('#game-select option')).toHaveCount(2)
  await page.locator('#game-select').selectOption('1')
  await page.locator('#history-next').click()
  await expect(square(page, 'e4')).toHaveAttribute('data-piece', 'P')
  await page.locator('#history-previous').click()
  await expect(square(page, 'e2')).toHaveAttribute('data-piece', 'P')
  await page.locator('#game-results summary').click()
  await expect(page.locator('#game-results')).toContainText('your imported PGN')
  await page.locator('#game-select').selectOption('0')
  await page.locator('#history-moves').getByText('Qh4#').click()
  await page.locator('#analyze').click()
  await expect(page.locator('#engine-status')).toContainText('Checkmate')
  await expect(page.locator('#results')).toBeHidden()
  await page.locator('#open-game').click()
  await expect(page.locator('#engine-status')).toHaveCount(0)
  await expect(square(page, 'd8')).toHaveAttribute('data-piece', 'q')
})

test('board drag, keyboard setup, flips and promotion work without a scan', async ({ page }) => {
  await page.goto('/position')
  await square(page, 'e2').dragTo(square(page, 'e4'), { steps: 8 })
  await expect(page.locator('#history-moves [aria-current]')).toHaveText('e4')
  await square(page, 'e4').focus()
  await page.keyboard.press('ArrowRight')
  await expect(square(page, 'f4')).toBeFocused()
  await page.keyboard.press('Alt+f')
  await expect(page.locator('#chessboard .square').first()).toHaveAttribute('data-square', 'h1')
  await expect(square(page, 'f4')).toHaveAttribute('tabindex', '0')
  await page.keyboard.press('ArrowDown')
  await expect(square(page, 'f5')).toBeFocused()
  await page.locator('#tab-setup').click()
  await page.locator('#setup-empty').click()
  await page.keyboard.press('k')
  await square(page, 'e1').focus()
  await page.keyboard.press('Enter')
  await expect(square(page, 'e1')).toHaveAttribute('data-piece', 'K')
  await page.keyboard.press('ArrowUp')
  await expect(square(page, 'e2')).toBeFocused()
  await page.keyboard.press('Shift+k')
  await square(page, 'e8').click()
  await expect(square(page, 'e8')).toHaveAttribute('data-piece', 'k')
  await page.locator('#edit-board').click()
  await page.locator('#tab-fen').click()
  const fen = page.locator('#fen-input')
  await fen.fill('broken')
  await page.locator('#load-fen').click()
  await expect(page.locator('#source-fen [role=alert]')).toBeVisible()
  await fen.fill('4k3/P7/8/8/8/8/8/4K3 w - - 0 1')
  await page.locator('#load-fen').click()
  await expect(page.locator('#source-fen [role=alert]')).toHaveCount(0)
  await square(page, 'a7').click()
  await square(page, 'a8').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: /Promote to white knight/i }).click()
  await expect(square(page, 'a8')).toHaveAttribute('data-piece', 'N')
})

test('old bookmarks redirect, and both loaded tools keep unique element IDs', async ({ page }) => {
  await page.goto('/legacy.html')
  await expect(page).toHaveURL('/position')
  await expect(page.locator('#source-screenshot')).toBeVisible()
  await page.locator('#mode-review').click()
  await expect(page.locator('#review-import')).toBeVisible()
  const ids = await page.locator('[id]').evaluateAll(elements => elements.map(element => element.id))
  expect(ids.filter((id, index) => ids.indexOf(id) !== index)).toEqual([])
  await expect(page.getByRole('link', { name: 'How it works' })).toHaveAttribute('href', '/how-it-works')
})

test('large histories render in batches and a cancelled month can be retried', async ({ page }) => {
  const base = 'https://api.chess.com/pub/player/example/games'
  const headers = { 'access-control-allow-origin': '*' }
  const games = Array.from({ length: 101 }, (_, id) => ({
    url: `https://www.chess.com/game/live/${id}`,
    end_time: 1700000000 + id,
    white: { username: 'example', result: 'checkmated' },
    black: { username: 'opponent' + id, result: 'win' },
    pgn: shortGame,
  }))
  let resume!: () => void
  const wait = new Promise<void>(resolve => { resume = resolve })
  let attempts = 0
  await page.route(base + '/archives', route => route.fulfill({
    headers, json: { archives: [base + '/2025/01', base + '/2025/02'] },
  }))
  await page.route(base + '/2025/02', route => route.fulfill({ headers, json: { games: games.slice(1) } }))
  await page.route(base + '/2025/01', async route => {
    if (++attempts === 1) await wait
    await route.fulfill({ headers, json: { games: [games[0]] } })
  })
  await page.goto('/review')
  const username = page.getByLabel('Chess.com username or game URL')
  await username.fill('example')
  await page.getByRole('button', { name: 'Load games' }).click()
  const history = page.locator('.sidebar-history-list')
  const rows = history.locator('.sidebar-history-row')
  await expect(page.locator('.history-count')).toHaveText('(100)')
  await expect(rows).toHaveCount(40)
  await history.evaluate(el => { el.scrollTop = el.scrollHeight })
  await expect(rows).toHaveCount(80)
  const more = page.getByRole('button', { name: 'Load 100 more' })
  try {
    const loading = page.waitForRequest(base + '/2025/01')
    await more.click()
    await loading
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('main').getByRole('alert')).toContainText('Import stopped')
  } finally {
    resume()
  }
  await expect(username).toHaveValue('example')
  await more.click()
  await expect(page.locator('.history-count')).toHaveText('(101)')
  await page.getByLabel('Sort games').selectOption('oldest')
  await expect(rows.first()).toContainText('opponent0')
  expect(attempts).toBe(2)
})

test('an empty history window still offers earlier games', async ({ page }) => {
  const base = 'https://api.chess.com/pub/player/example/games'
  const headers = { 'access-control-allow-origin': '*' }
  await page.route(base + '/archives', route => route.fulfill({ headers, json: { archives: [base + '/2025/01'] } }))
  await page.route(base + '/2025/01', route => route.fulfill({ headers, json: { games: [{
    url: 'https://www.chess.com/game/live/1',
    end_time: Math.floor(Date.now() / 1000) - 10 * 86400,
    white: { username: 'example', result: 'checkmated' },
    black: { username: 'opponent', result: 'win' },
  }] } }))
  await page.goto('/review')
  await page.getByLabel('Chess.com username or game URL').fill('example')
  await page.getByText('Game filters').click()
  await page.getByRole('button', { name: 'Time', exact: true }).click()
  await page.getByRole('button', { name: 'Week' }).click()
  await page.getByRole('button', { name: 'Load games' }).click()
  await expect(page.getByRole('main').getByRole('alert')).toContainText('No games in that time range')
  await page.getByRole('button', { name: 'Load previous week' }).click()
  await expect(page.locator('.sidebar-history-row')).toContainText('opponent')
  await expect(page.getByRole('button', { name: 'Load previous week' })).toHaveCount(0)
})

test('cancelling a local game import releases the reader and keeps the PGN draft', async ({ page }) => {
  let resume!: () => void
  const wait = new Promise<void>(resolve => { resume = resolve })
  await page.route('**/runtime/pgn-reader.js', async route => {
    await wait
    await route.continue()
  }, { times: 1 })
  await page.goto('/review')
  await page.getByRole('button', { name: 'PGN', exact: true }).click()
  const input = page.locator('textarea#review-import')
  await input.fill(archive)
  const start = page.getByRole('button', { name: 'Review PGN' })
  try {
    const requested = page.waitForRequest('**/runtime/pgn-reader.js')
    await start.click()
    await requested
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('main').getByRole('alert')).toContainText('Import cancelled')
  } finally {
    resume()
  }
  await expect(input).toHaveValue(archive)
  await start.click()
  await expect(page.locator('.sidebar-history-row')).toHaveCount(2)
})

test('switching the position input cancels a pending PGN and frees the board', async ({ page }) => {
  let resume!: () => void
  const wait = new Promise<void>(resolve => { resume = resolve })
  await page.route('**/runtime/pgn-reader.js', async route => {
    await wait
    await route.continue()
  })
  await page.goto('/position')
  await page.locator('#tab-pgn').click()
  await page.locator('#pgn-input').fill(shortGame)
  try {
    const reading = page.waitForRequest('**/runtime/pgn-reader.js')
    await page.locator('#load-pgn').click()
    await reading
    await expect(page.locator('#analyze')).toBeDisabled()
    await page.locator('#tab-fen').click()
    await expect(page.locator('#analyze')).toBeEnabled()
  } finally {
    resume()
  }
  await page.locator('#tab-pgn').click()
  await expect(page.locator('#source-pgn')).toContainText('Import cancelled.')
  await expect(page.locator('#pgn-input')).toHaveValue(shortGame)
})

test('data saving keeps the scan still until the user starts the inline preview', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true } })
  })
  await page.goto('/position')
  const player = page.locator('#source-screenshot video')
  const poster = page.locator('.scan-loop img')
  await expect.poll(() => poster.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
  await expect(player).not.toHaveAttribute('src')
  await page.getByRole('button', { name: 'Play scan' }).click()
  await expect(player).toHaveJSProperty('paused', false)
  await expect.poll(() => player.evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(0)
  await page.getByRole('tab', { name: 'Review' }).click()
  await expect(player).toHaveJSProperty('paused', true)
})
