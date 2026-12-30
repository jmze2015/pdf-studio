import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

const organizer = 'Organize & Combine'
const editor = 'Edit PDF'

async function audit(page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze()
  expect.soft(violations.map(({ id, nodes }) => ({
    id, targets: nodes.map(node => node.target),
  }))).toEqual([])
}

async function checkWidth(page) {
  await page.evaluate(() => document.fonts.ready)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width)
}

test('keyboard navigation, focus return and pending edits across workspaces', async ({ page }) => {
  await page.goto('./')
  const button = name => page.getByRole('button', { name, exact: true })
  await button('Help').press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(button('Help')).toBeFocused()
  await button(editor).press('Enter')
  await button('Try a sample PDF').press('Enter')
  const title = page.getByTitle('Morning light')
  await title.press('Enter')
  await expect(page.getByLabel('Replacement')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(title).toBeFocused()
  await page.keyboard.press('Enter')
  page.once('dialog', dialog => dialog.accept())
  await page.getByLabel('Replacement').fill('Early morning')
  await page.keyboard.press('Control+Enter')
  await expect(button('Save PDF')).toBeEnabled()
  await button(organizer).press('Enter')
  await button('Try a sample PDF').press('Enter')
  await button('Move page 1 later').press('Enter')
  await expect(page.locator('.page-drag-surface').first()).toContainText('Page 2')
  await button(editor).press('Enter')
  await expect(page.getByTitle('Early morning')).toBeVisible()
  await expect(button('Save PDF')).toBeEnabled()
  await button(organizer).press('Enter')
  await expect(page.locator('.page-drag-surface').first()).toContainText('Page 2')
})

test('mobile organizer and deck fit narrow screens', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 720 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  await page.goto(baseURL)
  await page.waitForSelector('h1')
  await checkWidth(page)
  await audit(page)
  await page.getByText('Try a sample PDF').tap()
  await page.waitForSelector('.pdf-card')
  await checkWidth(page)
  await audit(page)
  await page.getByLabel('Move page 2 earlier').tap()
  await page.getByRole('button', { name: 'Arrange PDF' }).tap()
  await page.getByLabel('Next output page').tap()
  await expect(page.locator('.deck p')).toContainText('Page 1')
  await checkWidth(page)
  await audit(page)
  await page.getByRole('button', { name: 'Rearrange' }).tap()
  await expect(page.locator('.page-drag-surface').first()).toContainText('Page 2')
  await context.close()
})

test('mobile editing, zoom and text list fit narrow screens', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ viewport: { width: 320, height: 720 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  await page.goto(baseURL)
  await page.getByRole('button', { name: editor }).tap()
  await page.getByText('Try a sample PDF').tap()
  await page.getByRole('button', { name: 'Page 2', exact: true }).tap()
  await expect(page.getByTitle('Open water')).toBeVisible()
  await checkWidth(page)
  await audit(page)
  const preview = page.locator('.page-stage-scroll')
  await expect.poll(() => preview.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
  await page.getByLabel('Zoom in').tap()
  await expect.poll(() => preview.evaluate(el => el.scrollWidth - el.clientWidth)).toBeGreaterThan(0)
  await page.getByTitle('Reset zoom').tap()
  await page.getByTitle('Open water').tap()
  await expect(page.getByLabel('Replacement')).toBeVisible()
  await checkWidth(page)
  await audit(page)
  await page.getByLabel('Replacement').fill('Calm sea')
  await page.keyboard.press('Enter')
  await expect(page.getByTitle('Calm sea')).toBeVisible()
  await page.getByRole('button', { name: 'Text list' }).tap()
  await audit(page)
  await page.getByRole('button', { name: 'Calm sea Edited' }).tap()
  await page.getByRole('button', { name: 'Restore original' }).tap()
  await page.getByRole('button', { name: 'Page view' }).tap()
  await expect(page.getByTitle('Open water')).toBeVisible()
  await page.getByRole('button', { name: 'Close PDF' }).tap()
  await expect(page.getByRole('button', { name: 'Open PDF' })).toBeVisible()
  await context.close()
})

test('workspace controls stay visible across phone, tablet and desktop widths', async ({ page }) => {
  await page.goto('./')
  const sweep = async () => {
    for (const width of [320, 360, 390, 540, 541, 720, 721, 768, 850, 900, 960, 1024, 1366]) {
      await page.setViewportSize({ width, height: 800 })
      await checkWidth(page)
      const clipped = await page.locator('.topbar-inner, nav, .editor-toolbar, .actions, .thumbnail-grid, .page-controls')
        .evaluateAll(elements => elements.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className))
      expect.soft(clipped, `Clipped controls at ${width}px`).toEqual([])
    }
  }
  await page.getByText('Try a sample PDF').click()
  await page.waitForSelector('.pdf-card')
  await sweep()
  await page.getByRole('button', { name: editor }).click()
  await page.getByText('Try a sample PDF').click()
  await page.waitForSelector('.text-region')
  await sweep()
})
