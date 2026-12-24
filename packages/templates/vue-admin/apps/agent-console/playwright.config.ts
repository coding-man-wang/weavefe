import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './browser',
  testMatch: '**/*.e2e.ts',
  outputDir: '../../.weavefe/browser-results',
  reporter: 'line',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 30_000,
  use: {
    browserName: 'chromium',
    baseURL: 'http://127.0.0.1:4387',
    trace: 'retain-on-failure',
    launchOptions: process.env.WEAVEFE_CHROMIUM_PATH
      ? { executablePath: process.env.WEAVEFE_CHROMIUM_PATH }
      : {},
  },
  webServer: {
    command: 'pnpm exec vite preview --host 127.0.0.1 --port 4387 --strictPort',
    url: 'http://127.0.0.1:4387',
    reuseExistingServer: false,
    timeout: 30_000,
  },
})
