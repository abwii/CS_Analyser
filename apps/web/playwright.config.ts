import { defineConfig } from '@playwright/test'
import { SITE_URL } from './e2e/environment.ts'

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.browser.ts',
  outputDir: 'dist/e2e-results',
  globalSetup: './e2e/setup.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  timeout: 30_000,
  // When the whole site is down, say it at once.
  maxFailures: process.env.CI ? 8 : 0,
  use: {
    baseURL: SITE_URL,
    // The journeys read the English site.
    locale: 'en-US',
    // The one already on the computer, here and in the CI.
    channel: process.env.E2E_BROWSER ?? 'chrome',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
})
