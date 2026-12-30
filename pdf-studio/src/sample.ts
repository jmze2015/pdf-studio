import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'

// A local three-page example with real text and vector shapes for both tools.
export async function createSample() {
  const doc = await PDFDocument.create()
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const body = await doc.embedFont(StandardFonts.Helvetica)
  const ink = rgb(0.08, 0.13, 0.22)
  const spreads = [
    ['Morning light', 'The first rays of sun reach the city.', rgb(1, .65, .44), rgb(.93, .3, .22)],
    ['Open water', 'A quiet afternoon along the coast.', rgb(.59, .84, .96), rgb(.09, .44, .7)],
    ['Evening hills', 'The last light settles on the valley.', rgb(.75, .72, .96), rgb(.4, .31, .7)],
  ] as const
  for (const [index, [title, caption, sky, hill]] of spreads.entries()) {
    const page = doc.addPage([480, 620])
    const line = (text: string, y: number, size: number, font = bold) =>
      page.drawText(text, { x: 38, y, size, font, color: ink })
    line('FIELD NOTES     /     0' + (index + 1), 565, 13)
    line(title, 480, 44)
    line(caption, 445, 19, body)
    page.drawRectangle({ x: 38, y: 76, width: 404, height: 320, color: sky })
    page.drawCircle({ x: 320 - index * 65, y: 307 - index * 16, size: 47, color: rgb(1, .96, .79) })
    page.drawSvgPath('M0 152 Q120 20 254 154 T404 125 V320 H0Z', { x: 38, y: 396, color: hill })
    page.drawSvgPath('M0 213 Q98 270 223 196 T404 172 V320 H0Z', { x: 38, y: 396, color: ink })
    line('PDF Studio     /     Sample document', 38, 12, body)
  }
  return new File([await doc.save() as BlobPart], 'Field notes.pdf', { type: 'application/pdf' })
}
