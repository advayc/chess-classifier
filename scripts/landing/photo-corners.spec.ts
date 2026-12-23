import { expect, test } from '@playwright/test'
import sharp from 'sharp'

test('aligning a cropped board keeps off-image squares unknown through orientation and edits', async ({ page }) => {
  const partial = await sharp('public/landing/board-photo.jpg')
    .extract({ left: 120, top: 75, width: 315, height: 360 })
    .png().toBuffer()
  await page.goto('/position?mode=photo')
  await expect(page.getByLabel('Physical board photo')).toBeChecked()
  await page.locator('#file-input').setInputFiles({ name: 'partial.png', mimeType: 'image/png', buffer: partial })
  const align = page.getByRole('button', { name: 'Align corners' })
  await expect(align).toBeEnabled({ timeout: 20000 })
  await align.click()
  const a8 = page.getByRole('button', { name: /Move a8 corner/ })
  await page.getByRole('button', { name: 'Turn grid 90°' }).click()
  await expect(a8).toHaveAccessibleName(/100% across, 0% down/)
  await page.locator('#crop-editor').getByRole('button', { name: 'Reset' }).click()
  for (const corner of [a8, page.getByRole('button', { name: /Move a1 corner/ })]) {
    for (let step = 0; step < 6; step++) await corner.press('Shift+ArrowLeft')
  }
  await expect(a8).toHaveAccessibleName(/-15% across/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: 'Scan aligned board' }).click()
  const unknown = page.locator('#chessboard .unknown-square')
  await expect(unknown).toHaveCount(8, { timeout: 20000 })
  await expect(page.locator('#analyze')).toBeDisabled()
  await expect(page.locator('#copy-fen')).toBeDisabled()
  await expect(page.locator('#chessboard [data-square="a8"]')).toHaveAccessibleName(/unknown/)
  await page.locator('#rotate-import').click()
  await expect(page.locator('#chessboard [data-square="h1"]')).toHaveAccessibleName(/unknown/)
  await page.locator('#chessboard [data-square="h1"]').click()
  await page.getByRole('button', { name: 'Erase piece (E)' }).click()
  await page.locator('#chessboard [data-square="h1"]').click()
  await expect(unknown).toHaveCount(7)
  await page.locator('#edit-board').click()
  await expect(page.locator('#analyze')).toBeDisabled()
  await page.getByRole('button', { name: 'Mark remaining squares as empty' }).click()
  await expect(unknown).toHaveCount(0)
  await expect(page.locator('#analyze')).toBeEnabled()
})

test('a tight crop can be extended on the correct side without guessing which edge is missing', async ({ page }) => {
  const partial = await sharp('public/landing/cropped.png').extract({ left: 32, top: 0, width: 192, height: 256 }).png().toBuffer()
  await page.goto('/position?mode=photo')
  await page.locator('#file-input').setInputFiles({ name: 'cut.png', mimeType: 'image/png', buffer: partial })
  await page.getByRole('button', { name: 'Align corners' }).click({ timeout: 20000 })
  await page.locator('#crop-editor').getByRole('button', { name: 'Left', exact: true }).click()
  await page.getByRole('button', { name: 'Scan aligned board' }).click()
  await expect(page.locator('#chessboard .unknown-square')).toHaveCount(16, { timeout: 20000 })
  await expect(page.locator('#chessboard [data-square="b1"]')).toHaveAccessibleName(/unknown/)
  await expect(page.locator('#chessboard [data-square="c1"]')).not.toHaveAccessibleName(/unknown/)
})

test('the four photo variants run through the scanner and keep composed positions editable', async ({ page }) => {
  const original = 'r1b1kb1r/ppqp1ppp/2n1pn2/8/3NP3/2N3P1/PPP2P1P/R1BQKB1R'
  for (const [example, expected] of Object.entries({
    tilted: original, blurred: original,
    cropped: '2b1kb1r/1pqp1ppp/2n1pn2/8/3NP3/2N3P1/1PP2P1P/2BQKB1R',
    composed: '1pp1b1r1/2P5/2Q5/2NnPp2/pq2pK1P/pPr1bBBP/4RnP1/N2pP1R1',
  })) {
    await page.goto('/position?example=' + example)
    await expect(page.locator('#detection summary')).toContainText('Corrected photo', { timeout: 20000 })
    const squares = await page.locator('#chessboard .square').evaluateAll(cells =>
      cells.map(cell => cell.getAttribute('data-piece') || '1').join(''))
    expect(squares, `Placement in the ${example} photo`).toBe(expected.replaceAll('/', '').replace(/\d/g, n => '1'.repeat(Number(n))))
    await expect(page.locator('#chessboard .unknown-square')).toHaveCount(example === 'cropped' ? 8 : 0)
    if (example === 'composed') await expect(page.locator('#edit-board')).toBeEnabled()
    if (example === 'blurred') {
      await page.getByRole('button', { name: /Review close calls/ }).click()
      await expect(page.locator('#detection-readout')).toContainText('second choice')
    }
  }
})
