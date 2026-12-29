import { describe, expect, it } from 'vitest'
import { legalSections, type LegalLanguage } from './legal'

const info = {
  publisher: 'Jane Doe',
  contactEmail: 'contact@example.com',
  host: 'Example Hosting, 1 Main Street',
  dataCountry: 'France',
  demoRetentionDays: '90',
}

function text(language: LegalLanguage, overrides = {}): string {
  return legalSections(language, { ...info, ...overrides })
    .flatMap((section) => section.items)
    .join('\n')
}

describe.each<LegalLanguage>(['fr', 'en'])('legalSections (%s)', (language) => {
  it('shows every configured detail', () => {
    for (const value of Object.values(info)) {
      expect(text(language)).toContain(value)
    }
  })

  it('does not promise to remove the files when they are kept', () => {
    expect(text(language, { demoRetentionDays: '' })).not.toMatch(/\d+ (days after they|jours après leur)/)
  })

  it('explains why there is no name when the publisher is anonymous', () => {
    expect(text(language, { publisher: '' })).toContain('2004-575')
    expect(text(language)).not.toContain('2004-575')
  })
})

it('covers the same points in both languages', () => {
  const shape = (language: LegalLanguage) => legalSections(language, info).map((section) => section.items.length)
  expect(shape('fr')).toEqual(shape('en'))
})
