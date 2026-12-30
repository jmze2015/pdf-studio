import { readFile } from 'node:fs/promises'
import { test, expect } from '@playwright/test'
import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { fixture } from './fixtures.mjs'

function file(name, bytes) {
  return { name: `${name}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(bytes) }
}

const alerts = []
const errors = []
test.beforeEach(async ({ page, baseURL }) => {
  alerts.length = errors.length = 0
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => {
    if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`)
  })
  page.on('dialog', async dialog => {
    alerts.push(dialog.message())
    await dialog.accept()
  })
  await page.context().route('**/*', route => {
    const req = route.request()
    if (req.method() !== 'GET' || !req.url().startsWith(baseURL) || req.postData()) {
      errors.push(`Unexpected request: ${req.method()} ${req.url()}`)
      return route.abort()
    }
    return route.continue()
  })
  // Exercise real downloads without invoking the OS Save As dialog.
  await page.addInitScript(() => { delete window.showSaveFilePicker })
  await page.goto('./')
})

test.afterEach(() => {
  expect(errors).toEqual([])
  expect(alerts).toEqual([])
})

async function authorize(page, password) {
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('unencrypted')
  if (password) await dialog.getByLabel('PDF password').fill(password)
  await dialog.getByRole('button', { name: 'Open PDF' }).click()
}

async function download(page, button, name) {
  const pending = page.waitForEvent('download', { timeout: 6000 })
  // dnd-kit suppresses clicks for 50 ms after pointer release.
  await page.getByRole('button', { name: button }).click({ delay: 100 })
  const result = await pending
  expect(result.suggestedFilename()).toBe(name)
  const path = test.info().outputPath(name)
  await result.saveAs(path)
  return new Uint8Array(await readFile(path))
}

async function checkExport(bytes, labels, replacement) {
  const doc = await PDFDocument.load(bytes, { throwOnInvalidObject: true })
  expect(doc.isEncrypted).toBe(false)
  expect(doc.getPageCount()).toBe(labels.length)
  const task = getDocument({ data: bytes, useSystemFonts: true, stopAtErrors: true })
  try {
    const pdf = await task.promise
    expect(pdf.numPages).toBe(labels.length)
    for (const [index, label] of labels.entries()) {
      const page = await pdf.getPage(index + 1)
      expect(page.view).toEqual([0, 0, 400 + 10 * Number(label.at(-1)), 540])
      const { items } = await page.getTextContent()
      const lines = items.map(item => item.str).filter(Boolean)
      if (!replacement || index !== 1) expect(lines).toContain(label)
      expect(lines).toContain('Keep this line')
      if (replacement) expect(lines.includes(replacement)).toBe(index === 1)
      expect((await page.getOperatorList()).fnArray).toContain(OPS.constructPath)
    }
  } finally {
    await task.destroy()
  }
}

test('Organize & Combine exports the reordered RC4 and ordinary pages', async ({ page }) => {
  await page.locator('input[type=file]').setInputFiles([
    file('encrypted', await fixture('RC4', 'rc4')),
    file('plain', await fixture('Plain')),
  ])
  await authorize(page)
  const cards = page.locator('.pdf-card')
  await expect(cards).toHaveCount(2)
  await cards.last().getByLabel('Remove page 1').click()
  const pages = cards.first().locator('.page-drag-surface')
  const target = await pages.nth(1).boundingBox()
  await pages.first().hover()
  await page.mouse.down()
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 10 })
  await page.mouse.up()
  await expect(pages.first()).toContainText('Page 2')
  await page.getByRole('button', { name: 'Arrange PDF' }).click()
  const bytes = await download(page, 'Export PDF (3)', 'combined.pdf')
  await checkExport(bytes, ['RC4 page 2', 'RC4 page 1', 'Plain page 2'])
})

for (const type of ['plain', 'rc4', 'aes']) {
  test(`Edit PDF saves a selectable edit on page two of ${type}`, async ({ page }) => {
    await page.getByRole('button', { name: 'Edit PDF' }).click()
    const password = type === 'aes' ? 'reader' : ''
    await page.locator('input[type=file]').setInputFiles(file(type, await fixture(type, type, password)))
    if (password) {
      await authorize(page, 'wrong')
      await expect(page.getByRole('alert')).toContainText('Incorrect password')
    }
    if (type !== 'plain') await authorize(page, password)
    await page.locator('.editor-thumbnail').nth(1).click({ timeout: 6000 })
    await page.getByTitle(`${type} page 2`).dblclick()
    await page.getByLabel('Replacement').fill('Updated')
    await page.keyboard.press("Enter")
    const bytes = await download(page, 'Save PDF', `${type}-edited.pdf`)
    await checkExport(bytes, [`${type} page 1`, `${type} page 2`], 'Updated')
  })
}

test('bad files and cancellation leave valid batch entries usable', async ({ page }) => {
  await page.locator('input[type=file]').setInputFiles([
    file('wrong-type', 'not a PDF'),
    file('broken', '%PDF-1.7\ntruncated'),
    file('cancel', await fixture('Protected', 'rc4', 'secret')),
    file('valid', await fixture('Valid')),
  ])
  await page.getByRole('button', { name: 'Cancel' }).click({ timeout: 6000 })
  await expect(page.locator('.pdf-card')).toHaveCount(1)
  expect(alerts.shift()).toMatch(/wrong-type.*PDF header.*\nbroken.*damaged/)
  await page.getByRole('button', { name: 'Arrange PDF' }).click()
  await checkExport(await download(page, 'Export PDF (2)', 'combined.pdf'), ['Valid page 1', 'Valid page 2'])
})

test('Edit PDF keeps unsaved edits if a new PDF has unsupported encryption', async ({ page }) => {
  await page.getByRole('button', { name: 'Edit PDF' }).click()
  const input = page.locator('input[type=file]')
  await input.setInputFiles(file('original', await fixture('Original')))
  await page.getByTitle('Original page 1').dblclick()
  await page.getByLabel('Replacement').fill('Work in progress')
  await page.keyboard.press("Enter")
  expect(alerts.shift()).toMatch(/overlap/)

  // A synthetic, unknown security handler with unchanged xref offsets.
  const unsupported = Buffer.from(await fixture('Unknown', 'rc4'))
  const offset = unsupported.indexOf('/Standard')
  expect(offset).toBeGreaterThan(0)
  unsupported.write('/UnknownX', offset)
  await input.setInputFiles(file('unsupported', unsupported))
  await expect.poll(() => alerts.length).toBe(1)
  expect(alerts.shift()).toMatch(/unsupported.pdf.*unsupported encryption/)
  await expect(page.getByTitle('Work in progress')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save PDF' })).toBeEnabled()
})

test('40-bit RC4 supports Save As cancellation and retry', async ({ page }) => {
  await page.locator('input[type=file]').setInputFiles(file('legacy', await fixture('Legacy', 'rc4-40')))
  await authorize(page)
  await page.getByRole('button', { name: 'Arrange PDF' }).click()
  const save = page.getByRole('button', { name: 'Export PDF (2)' })
  await page.evaluate(() => {
    window.showSaveFilePicker = async () => {
      throw new DOMException('Cancelled', 'AbortError')
    }
  })
  await save.click()
  await expect(save).toBeEnabled()
  await page.evaluate(() => {
    window.showSaveFilePicker = async () => ({
      createWritable: async () => ({
        write: async blob => { window.saved = [...new Uint8Array(await blob.arrayBuffer())] },
        close: async () => { window.closedFile = true },
      }),
    })
  })
  await save.click()
  await page.waitForFunction(() => window.closedFile, null, { timeout: 6000 })
  const bytes = new Uint8Array(await page.evaluate(() => window.saved))
  await checkExport(bytes, ['Legacy page 1', 'Legacy page 2'])
})

test('empty groups, cross-file moves and reassembly use review order', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.locator('input[type=file]').setInputFiles(await Promise.all(
    ['First', 'Empty', 'Last'].map(async name => file(name, await fixture(name)))))
  const cards = page.locator('.pdf-card')
  for (const n of [1, 2]) await cards.nth(1).getByLabel('Remove page ' + n).click()
  const save = page.getByText('Export PDF (4)')
  await expect(save).toBeDisabled()
  await page.getByRole('button', { name: 'Arrange PDF' }).press('Enter')
  await expect(save).toBeEnabled()
  await expect(page.locator('.flying-card')).toHaveCount(0)
  await page.getByText('Rearrange').click()
  await cards.first().getByLabel('Move page 2 later').click()
  await expect(save).toBeDisabled()
  await page.getByRole('button', { name: 'Arrange PDF' }).click()
  await page.locator('.deck').press('ArrowRight')
  await expect(page.locator('.deck p')).toContainText('Last.pdf · Page 1')
  await checkExport(await download(page, 'Export PDF (4)', 'combined.pdf'),
    ['First page 1', 'Last page 1', 'First page 2', 'Last page 2'])
})

test('rotated ascenders and descenders match a clean rendering and reopened export', async ({ page }) => {
  async function sample(text) {
    const doc = await PDFDocument.create()
    const sheet = doc.addPage([360, 270])
    sheet.drawRectangle({ x: 0, y: 0, width: 360, height: 270, color: rgb(.7,.85,1) })
    sheet.drawText(text, { x: 30, y: 140, size: 24, rotate: degrees(8),
      font: await doc.embedFont(StandardFonts.TimesRomanBoldItalic), color: rgb(.2,.1,.4) })
    sheet.drawText('Nearby', { x: 30, y: 108, size: 14 })
    return doc.save()
  }
  const original = 'High glyphs'
  await page.getByRole('button', { name: 'Edit PDF' }).click()
  const input = page.locator('input[type=file]')
  const canvas = page.locator('.page-stage canvas')
  const pixels = () => canvas.evaluate(el => el.toDataURL())
  await input.setInputFiles(file('clean', await sample('py')))
  await expect(canvas).toHaveAttribute('data-render', '1')
  const clean = await pixels()
  await input.setInputFiles(file('source', await sample(original)))
  await page.getByTitle(original).dblclick()
  await page.getByLabel('Replacement').fill('py')
  await page.keyboard.press('Enter')
  await expect.poll(async () => (await pixels()) === clean).toBe(true)
  await page.keyboard.press('Control+z')
  await expect(page.getByTitle(original)).toBeVisible()
  await page.keyboard.press('Control+Shift+z')
  await page.getByTitle('py').dblclick()
  await page.getByLabel('Replacement').fill('A much longer line\nSecond line')
  await page.keyboard.press('Enter')
  expect(alerts.shift()).toMatch(/overlap/)
  await page.keyboard.press('Control+z')
  await expect(page.getByTitle('py')).toBeVisible()
  const bytes = await download(page, 'Save PDF', 'source-edited.pdf')
  const task = getDocument({ data: bytes.slice(), useSystemFonts: true })
  const sheet = await (await task.promise).getPage(1)
  const lines = (await sheet.getTextContent()).items.map(item => item.str)
  expect(lines).toContain('py')
  expect(lines).toContain('Nearby')
  expect(lines).not.toContain(original)
  await task.destroy()
  await expect.poll(async () => (await pixels()) === clean).toBe(true)
  const count = Number(await canvas.getAttribute('data-render'))
  await input.setInputFiles(file('reopened', bytes))
  await expect(page.getByText('reopened.pdf', { exact: true })).toBeVisible()
  await expect.poll(async () => Number(await canvas.getAttribute('data-render'))).toBeGreaterThan(count)
  expect(alerts.shift()).toMatch(/replace your current edits/)
  expect((await pixels()) === clean).toBe(true)
})
