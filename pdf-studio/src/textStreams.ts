import {
  decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName,
  PDFRawStream, StandardFontEmbedder, StandardFonts, type PDFPage,
} from 'pdf-lib'
import { loadForExport } from './pdf'

export type Run = {
  stream: number
  start: number
  end: number
  text: string
  font: StandardFontEmbedder
  size: number
  x: number
  y: number
  color: string
}

const name = PDFName.of
function contents(page: PDFPage) {
  const data = page.node.Contents()
  return data instanceof PDFArray ? data.asArray() : data ? [data] : []
}

function decode(page: PDFPage, index: number) {
  const stream = page.doc.context.lookup(contents(page)[index])
  if (!(stream instanceof PDFRawStream)) throw new Error("Expected content stream")
  const bytes = decodePDFRawStream(stream).decode()
  if (bytes.some(b => b > 127)) throw new Error('Binary content')
  return new TextDecoder().decode(bytes)
}

// Accept only independent text objects with a known byte mapping. In particular
// never search inside inline images, comments, nested strings or custom CMaps.
export function inspectRuns(page: PDFPage) {
  const runs: Run[] = []
  const fonts = page.node.Resources()?.lookupMaybe(name('Font'), PDFDict)
  if (!fonts) return runs
  contents(page).forEach((_, stream) => {
    try {
      const source = decode(page, stream)
      if (/[%\\]|\bBI\b|<<|>>/.test(source)) return
      const masked = source.replace(/\([^()\r\n]*\)/g, value => ' '.repeat(value.length))
      if (/[()]/.test(masked)) return
      const blocks = /(?:^|\s)BT\s+([\d.]+\s+[\d.]+\s+[\d.]+\s+rg\s+)?\/([\w.+-]+)\s+([\d.]+)\s+Tf\s+(?:[\d.]+\s+TL\s+)?((?:[-\d.]+\s+){6})Tm\s+(<[^<>]*>|\([^()]*\))\s+Tj\s+(?:T\*\s+)?ET(?=\s|$)/g
      for (const match of source.matchAll(blocks)) {
        const [block, fill, key, size, matrix, value] = match
        if (!masked.slice(match.index, match.index + block.length).includes('BT')) continue
        const dict = fonts.lookup(name(key), PDFDict)
        const base = dict.lookup(name('BaseFont'), PDFName).decodeText() as StandardFonts
        if (!Object.values(StandardFonts).includes(base) || /Symbol|Dingbats/.test(base)
          || dict.lookup(name('Subtype'))?.toString() !== '/Type1'
          || dict.lookup(name('Encoding'))?.toString() !== '/WinAnsiEncoding'
          || ['ToUnicode', 'FontDescriptor', 'Widths'].some(k => dict.has(name(k)))) continue
        const font = StandardFontEmbedder.for(String(base) as Parameters<typeof StandardFontEmbedder.for>[0])
        const bytes = value.startsWith('<') ? PDFHexString.of(value.slice(1,-1)).asBytes()
          : new TextEncoder().encode(value.slice(1,-1))
        const text = new TextDecoder('windows-1252').decode(bytes)
        if (font.encodeText(text).asBytes().some((b,i) => b !== bytes[i])) continue
        const start = match.index + block.indexOf(value)
        const [, , , , x, y] = matrix.trim().split(/\s+/).map(Number)
        const rgb = fill?.split(/\s+/).slice(0,3).map(v => Math.round(Number(v)*255))
        runs.push({ stream, start, end: start + value.length, text, font, size: Number(size),
          x, y, color: rgb ? 'rgb(' + rgb.join(',') + ')' : 'black' })
      }
    } catch {
      // Leave unfamiliar filters and malformed resources read-only.
    }
  })
  return runs
}

export type Change = { pageNumber: number, run: Run, replacementText: string }

export async function rewrite(file: File, changes: Change[], previewPage?: number) {
  const doc = await loadForExport(file)
  for (const number of new Set(changes.map(change => change.pageNumber))) {
    const page = doc.getPage(number - 1)
    // Copy the array and replace only this page's references, even for shared streams.
    const refs = contents(page)
    const edits = changes.filter(e => e.pageNumber === number)
    for (const stream of new Set(edits.map(e => e.run.stream))) {
      let data = decode(page, stream)
      for (const { run, replacementText } of edits.filter(e => e.run.stream === stream)
        .sort((a,b) => b.run.start - a.run.start)) {
        const operand = replacementText.split('\n').map(line => run.font.encodeText(line).toString())
          .join(` Tj 0 -${run.size * 1.2} Td `)
        data = data.slice(0, run.start) + operand + data.slice(run.end)
      }
      refs[stream] = doc.context.register(doc.context.flateStream(data))
    }
    page.node.set(name('Contents'), doc.context.obj(refs))
  }
  if (!previewPage) return doc.save()
  const single = await PDFDocument.create()
  const [page] = await single.copyPages(doc, [previewPage - 1])
  single.addPage(page)
  return single.save()
}
