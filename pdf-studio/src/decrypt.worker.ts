import wasmUrl from '@melandlabs/qpdf-wasm/qpdf.wasm?url'
import { decrypt } from './decrypt'

self.onmessage = async ({ data }: MessageEvent<{ file: File; password: string }>) => {
  try {
    const input = new Uint8Array(await data.file.arrayBuffer())
    const result = await decrypt(input, data.password, { locateFile: () => wasmUrl })
    self.postMessage(result, {
      transfer: result.status === 'ok' ? [result.bytes.buffer] : [],
    })
  } catch {
    self.postMessage({ status: 'unavailable' })
  }
}
