import { decryptPdf, QPDF_STATUS, type QpdfOptions } from '@melandlabs/qpdf-wasm'

export type Decryption =
  | { status: 'ok'; bytes: Uint8Array }
  | { status: 'password' | 'unsupported' | 'damaged' | 'unavailable' }

// Only called for documents identified as encrypted by PDF.js. Never pass
// qpdf diagnostics (which can include document details) back to the UI.
export async function decrypt(
  input: Uint8Array,
  password: string,
  options?: QpdfOptions,
): Promise<Decryption> {
  const result = await decryptPdf(input, password, options)
  if (result.needsPassword) return { status: 'password' }
  if (!result.encrypted) return { status: 'unsupported' }
  // A warning may mean qpdf recovered a damaged file. Do not ship a partial copy.
  if (result.status !== QPDF_STATUS.OK || !result.bytes?.length) {
    return { status: 'damaged' }
  }
  return { status: 'ok', bytes: result.bytes }
}
