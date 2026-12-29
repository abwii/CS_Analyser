import { expect, test as base } from '@playwright/test'
import type { Page, Request } from '@playwright/test'
import { HOME } from './data.ts'
import { ADMIN, steamToken } from './environment.ts'
import type { Viewer } from './routes.ts'

export const PHONE = { width: 375, height: 812 }
export const COMPUTER = { width: 1200, height: 800 }

let clients = 0
/** What each page still waits for. */
const waiting = new WeakMap<Page, Set<Request>>()

/** A page that fails the test when the site throws an error nobody catches. */
export const test = base.extend({
  page: async ({ page }, provide, info) => {
    // Each test comes from its own address: the API limits the requests of each.
    await page.setExtraHTTPHeaders({ 'X-Forwarded-For': `10.1.${info.workerIndex % 250}.${++clients % 250}` })
    const errors: Error[] = []
    const pending = new Set<Request>()
    waiting.set(page, pending)
    // This one stays open, to tell when a demo is ready.
    page.on('request', (request) => request.url().endsWith('/demos/events') || pending.add(request))
    page.on('requestfinished', (request) => pending.delete(request))
    page.on('requestfailed', (request) => pending.delete(request))
    page.on('pageerror', (error) => errors.push(error))
    await provide(page)
    expect(errors, 'errors thrown by the site').toEqual([])
  },
})

export async function signInAsCaptain(page: Page) {
  await page.goto(`/auth/steam/callback?token=${steamToken(HOME[0])}`)
  await expect(page.getByRole('heading', { name: 'What do you want to do?' })).toBeVisible()
}

export async function signInAsAdmin(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(ADMIN.email)
  await page.getByLabel('Password').fill(ADMIN.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Admin console' })).toBeVisible()
}

export async function signInAs(page: Page, viewer: Viewer) {
  if (viewer === 'captain') {
    await signInAsCaptain(page)
  } else if (viewer === 'admin') {
    await signInAsAdmin(page)
  } else {
    await page.goto('/')
  }
}

/** Waits until everything the page asks for has arrived. */
export async function settled(page: Page) {
  await expect(page.locator('h1')).toBeVisible()
  // An answer can lead to other requests: nothing has to happen for a moment.
  for (let quiet = 0; quiet < 3; quiet++) {
    if (waiting.get(page)?.size) {
      quiet = -1
    }
    await page.waitForTimeout(100)
  }
  await expect(page.locator('.animate-pulse')).toHaveCount(0)
  await expect(page.getByText(/This page could not be shown|Cette page n'a pas pu être affichée/)).toHaveCount(0)
}

/** Nothing may go past the right edge: the whole page would slide sideways. */
export async function expectToFit(page: Page) {
  const { extra, culprits } = await page.evaluate(() => {
    const width = document.documentElement.clientWidth
    const scrolls = (element: Element | null): boolean =>
      element !== null && element !== document.body && (getComputedStyle(element).overflowX !== 'visible' || scrolls(element.parentElement))
    return {
      extra: document.documentElement.scrollWidth - width,
      culprits: [...document.body.querySelectorAll('*')]
        .filter((element) => element.getBoundingClientRect().right > width + 1 && !scrolls(element.parentElement))
        .slice(0, 5)
        .map((element) => `<${element.tagName.toLowerCase()} class="${element.getAttribute('class') ?? ''}"> ${element.textContent?.slice(0, 40)}`),
    }
  })
  expect(extra, `pixels past the right edge, because of:\n${culprits.join('\n')}`).toBeLessThanOrEqual(0)
}
