import { readFileSync } from 'node:fs'
import { expect } from '@playwright/test'
import { PAGES } from './routes.ts'
import { COMPUTER, PHONE, expectToFit, settled, signInAs, test } from './site.ts'

/** Measured along the journeys, since they need a link that was just made. */
const ELSEWHERE = ['/auth/steam/callback', '/veto/:sessionId']

test('every route of the site is measured', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  const routes = [...app.matchAll(/<Route path="([^"]+)"/g)].map((match) => match[1])
  expect(routes.length).toBeGreaterThan(20)
  expect(new Set([...PAGES.map((page) => page.route), ...ELSEWHERE])).toEqual(new Set(routes))
})

for (const { path, viewer } of PAGES) {
  test(`${path} fits a phone and a computer (${viewer})`, async ({ page }) => {
    await signInAs(page, viewer)
    for (const language of ['en', 'fr']) {
      await page.evaluate((chosen) => localStorage.setItem('cs_analyser_language', chosen), language)
      for (const size of [PHONE, COMPUTER]) {
        await page.setViewportSize(size)
        await page.goto(path)
        await settled(page)
        await expectToFit(page)
      }
      await expect(page.locator('html')).toHaveAttribute('lang', language)
    }
  })
}
