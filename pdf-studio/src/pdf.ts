import { PDFDocument } from 'pdf-lib'
import { getDocument, GlobalWorkerOptions, PasswordException, type PDFDocumentProxy } from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import DecryptWorker from './decrypt.worker?worker'
import type { Decryption } from './decrypt'

GlobalWorkerOptions.workerSrc = pdfWorker

export type AccessMode = 'confirm' | 'password' | 'retry'
export type RequestAccess = (
  name: string,
  mode: AccessMode,
) => Promise<string | null>

class PdfError extends Error {}

const damaged = 'The PDF is damaged or incomplete. Try downloading a fresh copy.'
const unsupported = 'This PDF uses unsupported encryption. Ask the sender for an unencrypted copy.'
const unavailable = 'The local PDF decryption worker failed. Reload the app in a browser with WebAssembly support.'

export function pdfMessage(error: unknown) {
  if (error instanceof PdfError) return error.message
  if (error instanceof Error && /encrypt|cipher|security handler|crypt filter/i.test(error.message)) {
    return unsupported
  }
  if (error instanceof Error && /unsupported|not supported/i.test(error.message)) {
    return 'This PDF uses an unsupported feature. Ask the sender for a standard PDF copy.'
  }
  return damaged
}

async function runWorker(file: File, password: string): Promise<Decryption> {
  let worker: Worker | undefined
  let timer: number | undefined
  try {
    // Each attempt gets an isolated in-memory filesystem. Release it on
    // every exit, including a worker that never finishes loading its WASM.
    worker = new DecryptWorker()
    const activeWorker = worker
    return await new Promise<Decryption>(resolve => {
      const fail = () => resolve({ status: 'unavailable' })
      timer = window.setTimeout(fail, 120_000)
      activeWorker.onerror = activeWorker.onmessageerror = fail
      activeWorker.onmessage = (event: MessageEvent<Decryption>) => resolve(event.data)
      activeWorker.postMessage({ file, password })
    })
  } catch {
    throw new PdfError(unavailable)
  } finally {
    window.clearTimeout(timer)
    worker?.terminate()
  }
}

async function unlock(file: File, needsPassword: boolean, request: RequestAccess) {
  let mode: AccessMode = needsPassword ? 'password' : 'confirm'
  while (true) {
    const password = await request(file.name, mode)
    if (password === null) return null
    const result = await runWorker(file, password)
    switch (result.status) {
      case 'ok':
        return new File([result.bytes as BlobPart], file.name, { type: 'application/pdf' })
      case 'password':
        mode = password ? 'retry' : 'password'
        break
      case 'unsupported': throw new PdfError(unsupported)
      case 'damaged': throw new PdfError(damaged)
      case 'unavailable': throw new PdfError(unavailable)
    }
  }
}

export async function preview(file: File): Promise<PDFDocumentProxy> {
  // PDF.js transfers ownership of the buffer to its worker. Export reads
  // independently from the same immutable File.
  const assets = new URL(`${import.meta.env.BASE_URL}pdfjs/`, window.location.origin)
  const task = getDocument({
    data: await file.arrayBuffer(),
    stopAtErrors: true,
    cMapUrl: `${assets}cmaps/`,
    standardFontDataUrl: `${assets}standard_fonts/`,
    iccUrl: `${assets}iccs/`,
    wasmUrl: `${assets}wasm/`,
  })
  try {
    return await task.promise
  } catch (error) {
    await task.destroy()
    throw error
  }
}

export async function loadForExport(file: File) {
  return PDFDocument.load(await file.arrayBuffer(), {
    throwOnInvalidObject: true,
    updateMetadata: false,
  })
}

export async function openPdf(input: File, request: RequestAccess) {
  const header = await input.slice(0, 1024).text()
  if (!header.includes('%PDF-')) {
    throw new PdfError('This file has no PDF header. Choose a valid PDF document.')
  }

  let pdf: PDFDocumentProxy | undefined
  try {
    try {
      pdf = await preview(input)
    } catch (error) {
      if (!(error instanceof PasswordException)) throw error
    }

    // A successful preview can still be encrypted with an empty user password.
    const info = pdf && (await pdf.getMetadata()).info
    const encrypted = !info || ('EncryptFilterName' in info && !!info.EncryptFilterName)
    let file = input
    if (encrypted) {
      const expectedPages = pdf?.numPages
      await pdf?.loadingTask.destroy()
      pdf = undefined
      const unlocked = await unlock(input, expectedPages === undefined, request)
      if (!unlocked) return null
      file = unlocked
      pdf = await preview(file)
      if (expectedPages !== undefined && expectedPages !== pdf.numPages) throw new PdfError(damaged)
    }

    // Preflight the actual export parser before accepting any pages.
    const source = await loadForExport(file)
    if (!pdf || !pdf.numPages || source.getPageCount() !== pdf.numPages) throw new PdfError(damaged)
    return { file, pdf, encrypted }
  } catch (error) {
    await pdf?.loadingTask.destroy()
    throw error
  }
}

export async function thumbnails(pdf: PDFDocumentProxy, maxSide: number) {
  const images: string[] = []
  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number)
    // Limit preview memory even on very large drawings or unusual page sizes.
    const { width, height } = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: maxSide / Math.max(width, height) })
    const canvas = document.createElement('canvas')
    canvas.width = Math.ceil(viewport.width)
    canvas.height = Math.ceil(viewport.height)
    const canvasContext = canvas.getContext('2d')
    if (!canvasContext) throw new PdfError('Could not create a page preview. Try closing other tabs.')
    await page.render({ canvas, canvasContext, viewport }).promise
    images.push(canvas.toDataURL('image/png'))
    page.cleanup()
  }
  return images
}
