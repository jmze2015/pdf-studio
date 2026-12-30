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

test('mobile workspaces, zoom and dialogs fit narrow screens', async ({ browser, baseURL }) => {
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
  await expect(page.locator('.page-drag-surface').first()).toContainText('Page 2')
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
  await expect(page.getByRole('dialog')).toBeVisible()
  await checkWidth(page)
  await audit(page)
  await page.getByLabel('Replacement').fill('Calm sea')
  await page.getByRole('button', { name: 'Apply' }).tap()
  await expect(page.getByTitle('Calm sea')).toBeVisible()
  await page.getByRole('button', { name: 'Text list' }).tap()
  await audit(page)
  await page.getByRole('button', { name: 'Calm sea Edited' }).tap()
  await page.getByRole('button', { name: 'Restore original' }).tap()
  await page.getByRole('button', { name: 'Page view' }).tap()
  await expect(page.getByTitle('Open water')).toBeVisible()
  await context.close()
})
