import { useState } from 'react'
import { Link } from 'react-router-dom'
import { THEMES, applyTheme, getTheme } from '../lib/theme'
import type { Theme } from '../lib/theme'

export function Footer() {
  const [theme, setTheme] = useState(getTheme)

  function choose(value: Theme) {
    applyTheme(value)
    setTheme(value)
  }

  return (
    <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-surface px-4 py-3 text-xs text-muted print:hidden">
      <span>Not affiliated with Valve, Steam or FACEIT.</span>
      <span className="flex flex-wrap items-center gap-4">
        <label>
          Theme{' '}
          <select value={theme} onChange={(event) => choose(event.target.value as Theme)} className="field field-sm ml-1">
            {THEMES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <Link to="/legal" className="underline hover:text-ink">
          Legal notice and privacy
        </Link>
      </span>
    </footer>
  )
}
