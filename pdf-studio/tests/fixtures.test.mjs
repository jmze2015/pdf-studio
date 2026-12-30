import assert from 'node:assert/strict'
import test from 'node:test'
import { PDFDocument } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { fixture } from './fixtures.mjs'

test('ordinary fixture loads directly in pdf-lib', async () => {
  const doc = await PDFDocument.load(await fixture('Ordinary'))
  assert.equal(doc.getPageCount(), 2)
})

test('passwordless RC4 previews in PDF.js but the original fails in pdf-lib', async () => {
  const bytes = await fixture('Encrypted', 'rc4')
  assert.match(Buffer.from(bytes).toString('latin1'), /\/R 3\b/)
  await assert.rejects(PDFDocument.load(bytes), /is encrypted/)
  const task = getDocument({ data: bytes, useSystemFonts: true })
  try {
    const doc = await task.promise
    assert.equal(doc.numPages, 2)
    const page = await doc.getPage(1)
    const { items } = await page.getTextContent()
    assert.equal(items[0].str, 'Encrypted page 1')
  } finally {
    await task.destroy()
  }
})
