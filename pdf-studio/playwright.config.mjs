import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4173/pdf-studio/'
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.mjs',
  use: {
    baseURL,
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4173 --strictPort',
    url: baseURL,
  },
})
