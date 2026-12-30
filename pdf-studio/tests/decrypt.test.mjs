import assert from 'node:assert/strict'
import test from 'node:test'
import { PDFDocument } from 'pdf-lib'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { decrypt } from '../src/decrypt.ts'
import { fixture } from './fixtures.mjs'

for (const [algorithm, password] of [['rc4-40', ''], ['rc4', ''], ['rc4', 'reader'], ['aes', 'reader']]) {
  test(`${algorithm} with ${password ? 'a password' : 'an empty password'} preserves pages, text and vectors`, async () => {
    const input = await fixture('Source', algorithm, password)
    const result = await decrypt(input, password)
    assert.equal(result.status, 'ok')
    const pdf = await PDFDocument.load(result.bytes, { throwOnInvalidObject: true })
    assert.deepEqual(pdf.getPages().map(page => page.getWidth()), [410, 420])
    const task = getDocument({ data: result.bytes, useSystemFonts: true })
    try {
      const doc = await task.promise
      for (const number of [1, 2]) {
        const page = await doc.getPage(number)
        assert.ok((await page.getOperatorList()).fnArray.includes(OPS.constructPath))
        const { items } = await page.getTextContent()
        assert.deepEqual(items.map(item => item.str).filter(Boolean), [
          `Source page ${number}`, 'Keep this line',
        ])
      }
    } finally {
      await task.destroy()
    }
  })
}

test('no bytes returned on missing or wrong password, or unexpected clear input', async () => {
  const input = await fixture('Locked', 'aes', 'reader')
  for (const password of ['', 'incorrect']) {
    assert.deepEqual(await decrypt(input, password), { status: 'password' })
  }
  assert.deepEqual(await decrypt(await fixture('Plain'), ''), { status: 'unsupported' })
})
