import assert from 'node:assert/strict'
import createQpdf from '@melandlabs/qpdf-wasm'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

// Create every input from scratch. Never read a PDF from the workspace.
export async function fixture(label, encryption = 'plain', password = '') {
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  for (const number of [1, 2]) {
    const page = pdf.addPage([400 + number * 10, 540])
    page.drawText(`${label} page ${number}`, { font, size: 18, x: 40, y: 460 })
    page.drawText('Keep this line', { font, size: 14, x: 40, y: 400 })
    page.drawRectangle({ x: 45, y: 200, width: 80, height: 60, color: rgb(0, 0.5, 1) })
  }
  const bytes = await pdf.save({ useObjectStreams: !encryption.startsWith('rc4') })
  if (encryption === 'plain') return bytes

  const qpdf = await createQpdf()
  qpdf.FS.writeFile('/source.pdf', bytes)
  const options = {
    'rc4-40': ['40'],
    rc4: ['128', '--use-aes=n'],
    aes: ['256'],
  }[encryption]
  const status = qpdf.callMain([
    '--allow-weak-crypto', '--encrypt', password, 'fixture-owner', ...options, '--',
    '/source.pdf', '/encrypted.pdf',
  ])
  assert.equal(status, 0)
  return qpdf.FS.readFile('/encrypted.pdf')
}
