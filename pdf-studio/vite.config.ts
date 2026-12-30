import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteStaticCopy } from 'vite-plugin-static-copy'

export default defineConfig({
  plugins: [
    react(),
    viteStaticCopy({
      targets: [
        {
          src: 'node_modules/pdfjs-dist/{LICENSE,cmaps/*,iccs/*,standard_fonts/*,wasm/*}',
          dest: 'pdfjs',
          rename: { stripBase: 2 },
        },
        {
          src: 'node_modules/@melandlabs/qpdf-wasm/{LICENSE,NOTICE.md,licenses/*}',
          dest: 'qpdf',
          rename: { stripBase: 3 },
        },
      ],
    }),
  ],
  base: '/pdf-studio/',
})
