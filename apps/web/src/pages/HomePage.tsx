import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchAccount } from '../api/account'
import { steamLoginUrl } from '../api/auth'
import { fetchDemos } from '../api/demos'
import { fetchTeams } from '../api/teams'
import { getSessionToken, getSteamId } from '../lib/auth'
import { firstSteps, ownTeam } from '../lib/firstSteps'
import type { Step } from '../lib/firstSteps'
import type { Team } from '../types'

interface Goal {
  title: string
  text: string
  links: { label: string; path: string }[]
}

function goalsOf(steamId: string | null, team: Team | undefined): Goal[] {
  return [
    {
      title: 'Improve my game',
      text: 'What you do well, what to change, and the rounds that show it. A drill for each bad habit, and a curve to see if it worked.',
      links: [
        ...(steamId ? [{ label: 'My profile', path: `/players/${steamId}` }] : []),
        ...(steamId && team?.members.includes(steamId) ? [{ label: 'My training', path: `/teams/${team.id}/training?player=${steamId}` }] : []),
        { label: 'My review list', path: '/review' },
      ],
    },
    {
      title: 'Make my team better',
      text: 'Trades, retakes and clutches of the team, its strat book, and a practice session made from the last matches.',
      links: team
        ? [
            { label: 'Our game', path: `/teams/${team.id}` },
            { label: 'Next practice', path: `/teams/${team.id}/training` },
            { label: 'Strat book', path: `/teams/${team.id}/strats` },
          ]
        : [{ label: 'Teams', path: '/teams' }],
    },
    {
      title: 'Prepare an opponent',
      text: 'What they do on each map, their usual starts and what to answer, from their demos to the veto and the debrief.',
      links: [{ label: 'Matches', path: '/matches' }],
    },
  ]
}

function Steps({ steps }: { steps: Step[] }) {
  const next = steps.findIndex((step) => !step.done)
  return (
    <section className="rounded-lg border border-slate-200 bg-white">
      <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900">First steps</h2>
      <ol className="divide-y divide-slate-100">
        {steps.map((step, index) => (
          <li key={step.title} className="flex gap-4 px-4 py-3 text-sm">
            <span className={`w-12 shrink-0 ${step.done ? 'text-emerald-700' : 'text-slate-500'}`}>{step.done ? 'Done' : `Step ${index + 1}`}</span>
            <div className="space-y-1">
              <h3 className="font-medium text-slate-900">{step.title}</h3>
              {!step.done && <p className="text-slate-600">{step.text}</p>}
              {index === next && (
                <Link to={step.path} className="inline-block rounded bg-slate-900 px-3 py-1.5 text-white">
                  {step.action}
                </Link>
              )}
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

function Example({ teams }: { teams: Team[] }) {
  const team = teams.find((item) => item.role === 'visitor' && !item.ownerTeamId)
  if (!team) {
    return null
  }
  const opponent = teams.find((item) => item.ownerTeamId === team.id && item.members.length > 0)
  return (
    <section className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
      <h2 className="font-semibold text-slate-900">Try it with {team.name}</h2>
      <p>An example team with its demos. You can look at everything, and change nothing.</p>
      <p className="mt-2 flex flex-wrap gap-4">
        <Link to={`/teams/${team.id}`} className="underline">
          Its game
        </Link>
        <Link to={`/teams/${team.id}/training`} className="underline">
          Its next practice
        </Link>
        <Link to={`/teams/${opponent?.id ?? team.id}/scouting`} className="underline">
          {opponent ? `Its opponent ${opponent.name}` : 'What its opponents would see'}
        </Link>
      </p>
    </section>
  )
}

export function HomePage() {
  const signedIn = getSessionToken() !== null
  const [teams, setTeams] = useState<Team[] | null>(null)
  const [steps, setSteps] = useState<Step[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!signedIn) {
      return
    }
    let cancelled = false
    Promise.all([fetchTeams(), fetchAccount(), fetchDemos(1, 1)]).then(
      ([allTeams, account, demos]) => {
        if (!cancelled) {
          setTeams(allTeams)
          setSteps(firstSteps({ teams: allTeams, canCreateTeams: account.canCreateTeams, demoCount: demos.total }))
          setError(null)
        }
      },
      (err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'failed to load your teams')
        }
      },
    )
    return () => {
      cancelled = true
    }
  }, [signedIn])

  // The last step has no end: once the others are done, the goals are enough.
  const started = steps.slice(0, -1).every((step) => step.done)

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10 sm:px-8 sm:py-16">
      <div className="mx-auto max-w-4xl space-y-8">
        <header className="space-y-4">
          <h1 className="text-3xl font-semibold text-slate-900">{signedIn ? 'What do you want to do?' : 'CS Analyser'}</h1>
          {!signedIn && (
            <>
              <p className="max-w-xl text-slate-600">Send your Counter-Strike 2 demos, and know what to work on and how to beat your next opponent.</p>
              <div className="flex flex-wrap gap-3">
                <a href={steamLoginUrl()} className="rounded bg-slate-900 px-4 py-2 text-sm font-medium text-white">
                  Sign in with Steam
                </a>
                <Link to="/veto" className="rounded border border-slate-300 bg-white px-4 py-2 text-sm text-slate-700">
                  Start a map veto
                </Link>
              </div>
            </>
          )}
        </header>

        {error && <p className="text-sm text-red-600">{error}</p>}
        {teams && !started && <Steps steps={steps} />}

        <ul className="grid gap-4 sm:grid-cols-3">
          {goalsOf(getSteamId(), teams ? ownTeam(teams) : undefined).map((goal) => (
            <li key={goal.title} className="space-y-2 rounded-lg border border-slate-200 bg-white p-4 text-sm">
              <h2 className="font-semibold text-slate-900">{goal.title}</h2>
              <p className="text-slate-600">{goal.text}</p>
              {signedIn && (
                <p className="flex flex-wrap gap-x-4 gap-y-1 text-slate-900">
                  {goal.links.map((link) => (
                    <Link key={link.path} to={link.path} className="underline">
                      {link.label}
                    </Link>
                  ))}
                </p>
              )}
            </li>
          ))}
        </ul>

        {teams && <Example teams={teams} />}
      </div>
    </div>
  )
}
