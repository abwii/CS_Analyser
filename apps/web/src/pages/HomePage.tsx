import { Link } from 'react-router-dom'
import { steamLoginUrl } from '../api/auth'

const FEATURES = [
  { title: 'Player stats', text: 'KPR, DPR, KAST, impact and ADR from your demos, with positions on the map radar.' },
  { title: 'Habits', text: 'What a player does well and what to work on, from rules you can check.' },
  { title: 'Team space', text: "Demos, opponents and results that only your team can see. Join with your captain's link." },
]

export function HomePage() {
  return (
    <div className="min-h-screen bg-slate-50 px-8 py-16">
      <div className="mx-auto max-w-4xl space-y-10">
        <header className="space-y-4">
          <h1 className="text-3xl font-semibold text-slate-900">CS Analyser</h1>
          <p className="max-w-xl text-slate-600">Counter-Strike 2 demo analysis for players and teams, and live map vetoes.</p>
          <div className="flex flex-wrap gap-3">
            <Link to="/veto" className="rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white">
              Start a map veto
            </Link>
            <a href={steamLoginUrl()} className="rounded border border-slate-300 bg-white px-4 py-2 text-sm text-slate-700">
              Sign in with Steam
            </a>
          </div>
        </header>

        <ul className="grid gap-4 sm:grid-cols-3">
          {FEATURES.map((feature) => (
            <li key={feature.title} className="rounded-lg border border-slate-200 bg-white p-4">
              <h2 className="text-sm font-semibold text-slate-900">{feature.title}</h2>
              <p className="mt-1 text-sm text-slate-600">{feature.text}</p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
