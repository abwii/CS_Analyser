import { readFileSync } from 'node:fs'
import { expect } from '@playwright/test'
import french from '../src/locales/fr.ts'
import server from '../src/locales/frServer.ts'
import { GRENADE, HOME, nameOf, NOTE, PRACTICE, RIVALS, SEASON, TEAM_NAMES } from './data.ts'
import { ADMIN } from './environment.ts'
import { PAGES } from './routes.ts'
import { settled, signInAs, test } from './site.ts'

/** A dictionary where each text stands between marks: what shows without them was forgotten in the code. */
function marked(texts: Record<string, string>): string {
  return `export default ${JSON.stringify(Object.fromEntries(Object.keys(texts).map((text) => [text, `«${text}»`])))}`
}

/** What is left once the marks are gone with what they hold. A text can be part of another one. */
function unmarked(text: string): string {
  const rest = text.replace(/«[^«»]*»/g, '')
  return rest === text ? rest : unmarked(rest)
}

/** What nobody translates: the names of the test data, and those the game gives. */
const NAMES = [
  ...Object.values(TEAM_NAMES), ...[...HOME, ...RIVALS].map(nameOf), `${SEASON.competition} ${SEASON.name}`, ADMIN.email, 'coach@example.com',
  'Mirage', 'Nuke', 'Inferno', 'Dust2', 'Cache', 'Anubis', 'Ancient',
  'Bombsite A', 'Bombsite B', 'CT Spawn', 'T Spawn', 'Palace Alley', 'Top of Mid', 'Snipers Nest', 'T Ramp', 'Mid', 'Stairs', 'Shop', 'Jungle', 'Catwalk', 'Palace Interior',
  // The names of the files, of the commands and of the addresses.
  'de_mirage', 'de_nuke', 'de_inferno', 'de_dust2', 'de_cache', 'de_anubis', 'de_ancient', 'setpos', 'setang',
  'USP-S', 'Glock-18', 'usp_silencer', 'glock', 'awp', 'AWP', 'ADR', 'KAST', 'KPR', 'DPR',
  'Language / Langue', 'English', 'Français', 'https://discord.com/api/webhooks/…',
]

/** Those a team writes, as a whole text: the classic plans are in its book as it added them. */
const WRITTEN = ['admin', ...Object.keys(JSON.parse(readFileSync('../api/internal/strats/starter.fr.json', 'utf8'))), NOTE, ...Object.values(PRACTICE), ...Object.values(GRENADE)]

/** A date in full, and the addresses of the server in its health panel. */
const MADE = /(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche) \d+ \S+ \d{4}|((GET|POST|PUT|PATCH|DELETE) )?\/[a-z]\S*/g

for (const { path, viewer } of PAGES.filter((page) => page.path !== '/legal')) {
  test(`${path} has every text in the dictionary (${viewer})`, async ({ page }) => {
    await signInAs(page, viewer)
    await page.route('**/assets/fr-*.js', (route) => route.fulfill({ contentType: 'text/javascript', body: marked(french) }))
    await page.route('**/assets/frServer-*.js', (route) => route.fulfill({ contentType: 'text/javascript', body: marked(server) }))
    await page.addInitScript(() => localStorage.setItem('cs_analyser_language', 'fr'))
    await page.goto(path)
    await settled(page)
    const texts = await page.evaluate(() => {
      const found: string[] = []
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      while (walker.nextNode()) {
        found.push(walker.currentNode.textContent ?? '')
      }
      for (const element of document.querySelectorAll('[title], [aria-label], [placeholder], [alt]')) {
        found.push(...['title', 'aria-label', 'placeholder', 'alt'].map((name) => element.getAttribute(name) ?? ''))
      }
      return found
    })
    const forgotten = texts
      .filter((text) => !WRITTEN.includes(text.trim()))
      .map((text) => NAMES.reduce((rest, word) => rest.split(word).join(''), unmarked(text)).replace(MADE, ''))
      .filter((text) => /[a-z]{3}/i.test(text))
    expect([...new Set(forgotten)]).toEqual([])
    const paragraphs = await page.locator('p').allInnerTexts()
    expect(paragraphs.filter((text) => /[^ ]»(«(?![ ,.:;])|[\p{L}\d])/u.test(text)), 'texts without a space between them').toEqual([])
  })
}
