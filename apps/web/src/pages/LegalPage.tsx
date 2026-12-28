import { useState } from 'react'
import { legalInfo, legalSections, type LegalLanguage } from '../lib/legal'

const LANGUAGES: { id: LegalLanguage; label: string }[] = [
  { id: 'fr', label: 'Français' },
  { id: 'en', label: 'English' },
]

export function LegalPage() {
  const [language, setLanguage] = useState<LegalLanguage>('fr')

  return (
    <div className="min-h-screen bg-slate-50 p-8">
      <article lang={language} className="mx-auto max-w-3xl space-y-8">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-semibold text-slate-900">
            {language === 'fr' ? 'Mentions légales et confidentialité' : 'Legal notice and privacy'}
          </h1>
          <div className="flex gap-2">
            {LANGUAGES.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                lang={id}
                aria-pressed={language === id}
                onClick={() => setLanguage(id)}
                className={`rounded border border-slate-300 px-3 py-1 text-xs ${
                  language === id ? 'bg-slate-900 text-white' : 'bg-white text-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </header>

        {legalSections(language, legalInfo()).map((section) => (
          <section key={section.title} className="space-y-2">
            <h2 className="text-sm font-semibold text-slate-900">{section.title}</h2>
            <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">
              {section.items.map((item) => (
                <li key={item} className="break-words">
                  {item}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </article>
    </div>
  )
}
