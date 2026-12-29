const KEY = 'cs_analyser_theme'

export const THEMES = [
  { value: 'system', label: 'Same as my device' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
] as const

export type Theme = (typeof THEMES)[number]['value']

export function getTheme(): Theme {
  const saved = localStorage.getItem(KEY)
  return THEMES.find((theme) => theme.value === saved)?.value ?? 'system'
}

/** Sets the theme of the page, and remembers it when one is given. */
export function applyTheme(theme?: Theme) {
  if (theme) {
    localStorage.setItem(KEY, theme)
  }
  const current = theme ?? getTheme()
  if (current === 'system') {
    delete document.documentElement.dataset.theme
  } else {
    document.documentElement.dataset.theme = current
  }
}
