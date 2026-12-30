import { expect, type Page } from '@playwright/test'

export async function expectPlacement(page: Page, placement: string, label?: string) {
  const squares = await page.locator('#mode-panel-position #chessboard .square').evaluateAll(cells =>
    cells.map(cell => cell.getAttribute('data-piece') || '1').join(''))
  expect(squares, label).toBe(placement.replaceAll('/', '').replace(/[1-8]/g, n => '1'.repeat(Number(n))))
}
