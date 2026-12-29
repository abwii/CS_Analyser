import type { Text } from '../locales/fr'

export const LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'fr', label: 'Français' },
] as const

export type Language = (typeof LANGUAGES)[number]['value']

const KEY = 'cs_analyser_language'

let language: Language = 'en'
let locale: string | undefined
let french: Partial<Record<string, string>> = {}

/** The language chosen before, or else the one of the browser. */
function wantedLanguage(): Language {
  const saved = localStorage.getItem(KEY)
  return LANGUAGES.find((item) => item.value === saved)?.value ?? (navigator.language.startsWith('fr') ? 'fr' : 'en')
}

/** To call before anything that holds a text is loaded: many are read only once. */
export async function loadLanguage(): Promise<void> {
  language = wantedLanguage()
  if (language === 'fr') {
    const [site, server] = await Promise.all([import('../locales/fr'), import('../locales/frServer')])
    french = { ...server.default, ...site.default }
  }
  // Those of the reader's country when it speaks that language: dates differ between London and New York.
  locale = navigator.language.startsWith(language) ? navigator.language : { en: 'en-GB', fr: 'fr-FR' }[language]
  document.documentElement.lang = language
}

export function getLanguage(): Language {
  return language
}

/** How dates and numbers are written. */
export function getLocale(): string | undefined {
  return locale
}

export function chooseLanguage(value: Language): void {
  localStorage.setItem(KEY, value)
  window.location.reload()
}

type Values = Record<string, string | number>

function fill(text: string, values?: Values): string {
  return values ? text.replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole)) : text
}

/** A text of the interface, in the language of the reader. The English one is its key. */
export function tr(text: Text, values?: Values): string {
  return fill(french[text] ?? text, values)
}

/** A share out of 100. French leaves a space before the sign. */
export function percent(value: number, digits = 0): string {
  return tr('{value}%', { value: value.toFixed(digits) })
}

/** A share that comes from too few cases to be sure of. */
export function approximately(value: number): string {
  return `≈ ${percent(value)}`
}

/** One text for a single thing, another for several. The number is {count}. */
export function trCount(count: number, one: Text, several: Text, values?: Values): string {
  // Zero goes with one in French, and with several in English.
  const single = language === 'fr' ? Math.abs(count) < 2 : count === 1
  return tr(single ? one : several, { count, ...values })
}

/** A text that comes from the server, which only speaks English. It stays as it is when it is not known. */
export function trServer(text: string): string {
  return french[text] ?? text
}

/** Why the server refused. What only tells which part of it failed is of no use to the reader. */
export function trRefusal(text: string): string {
  return language === 'fr' && !french[text] && text.startsWith('failed to') ? tr('something went wrong') : trServer(text)
}
