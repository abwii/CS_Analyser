import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import french from '../locales/fr'
import server from '../locales/frServer'

async function inLanguage(chosen: string | null, browser = 'en-US') {
  vi.resetModules()
  vi.stubGlobal('localStorage', { getItem: () => chosen })
  vi.stubGlobal('navigator', { language: browser })
  vi.stubGlobal('document', { documentElement: {} })
  const module = await import('./i18n')
  await module.loadLanguage()
  return module
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('language', () => {
  it('follows the browser until one is chosen', async () => {
    expect((await inLanguage(null)).getLanguage()).toBe('en')
    expect((await inLanguage(null, 'fr-CA')).getLanguage()).toBe('fr')
    expect((await inLanguage('en', 'fr-FR')).getLanguage()).toBe('en')
    expect((await inLanguage('fr')).getLanguage()).toBe('fr')
    expect(document.documentElement.lang).toBe('fr')
  })

  it('fills the values in', async () => {
    expect((await inLanguage('en')).tr('From {place}', { place: 'Mid' })).toBe('From Mid')
    expect((await inLanguage('fr')).tr('From {place}', { place: 'Mid' })).toBe('Depuis Mid')
  })

  it('counts as each language does', async () => {
    const english = await inLanguage('en')
    expect([0, 1, 2].map((count) => english.trCount(count, '{count} round', '{count} rounds'))).toEqual(['0 rounds', '1 round', '2 rounds'])
    const other = await inLanguage('fr')
    expect([0, 1, 2].map((count) => other.trCount(count, '{count} match', '{count} matches'))).toEqual(['0 match', '1 match', '2 matchs'])
  })

  it('writes dates as the country of the reader does', async () => {
    const day = (module: { getLocale: () => string | undefined }) => new Date('2026-01-31T12:00:00Z').toLocaleDateString(module.getLocale())
    expect(day(await inLanguage('en', 'en-US'))).toBe('1/31/2026')
    expect(day(await inLanguage('en', 'fr-FR'))).toBe('31/01/2026')
    expect(day(await inLanguage('fr', 'en-US'))).toBe('31/01/2026')
  })

  it('says why the server refused', async () => {
    const { trRefusal } = await inLanguage('fr')
    expect(trRefusal('team not found')).toBe('Équipe introuvable')
    expect(trRefusal('failed to load a thing')).toBe('Une erreur est survenue, réessayez')
    expect(trRefusal('2 of 3 parts are missing')).toBe('2 of 3 parts are missing')
    expect((await inLanguage('en')).trRefusal('failed to load a thing')).toBe('failed to load a thing')
  })
})

describe('French texts', () => {
  const values = (text: string) => [...new Set(text.match(/\{\w+\}/g))].sort().join()

  it('keep the values of the English ones', () => {
    const wrong = Object.entries(french).filter(([english, text]) => values(english) !== values(text))
    expect(wrong).toEqual([])
  })

  it('know every habit of the server', () => {
    const rules = readFileSync('../api/internal/habits/rules.go', 'utf8')
    const said = [...rules.matchAll(/(?:goodLabel|badLabel|unit): +"([^"]{4,})"/g)].map((match) => match[1])
    expect(said.length).toBeGreaterThan(20)
    expect(said.filter((text) => !(text in server))).toEqual([])
  })
})
