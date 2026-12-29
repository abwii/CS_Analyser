import React from 'react'
import ReactDOM from 'react-dom/client'
import '@fontsource/barlow/400.css'
import '@fontsource/barlow/500.css'
import '@fontsource/barlow/600.css'
import '@fontsource/barlow-condensed/600.css'
import { loadLanguage } from './lib/i18n'
import { applyTheme } from './lib/theme'
import './index.css'

applyTheme()

/** The pages read their texts as they load, so they come after the language. */
async function start() {
  await loadLanguage()
  const { default: App } = await import('./App')
  ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  )
}

void start()
