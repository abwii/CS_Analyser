import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchAccount } from '../api/account'
import { steamLoginUrl } from '../api/auth'
import { fetchDemos } from '../api/demos'
import { fetchMatches } from '../api/matches'
import { fetchPractices } from '../api/practices'
import { fetchNotes } from '../api/review'
import { fetchTeams } from '../api/teams'
import { getSessionToken, getSteamId } from '../lib/auth'
import { firstSteps, ownTeam } from '../lib/firstSteps'
import type { Step } from '../lib/firstSteps'
import { nextUp } from '../lib/nextUp'
import type { NextUp } from '../lib/nextUp'
import type { Team } from '../types'
import { tr } from '../lib/i18n'

interface Goal {
  title: string
  text: string
  links: { label: string; path: string }[]
}

function goalsOf(steamId: string | null, team: Team | undefined): Goal[] {
  return [
    {
      title: tr('Improve my game'),
      text: tr('What you do well, what to change, and the rounds that show it. A drill for each bad habit, and a curve to see if it worked.'),
      links: [
        ...(steamId ? [{ label: tr('My profile'), path: `/players/${steamId}` }] : []),
        ...(steamId && team?.members.includes(steamId) ? [{ label: tr('My training'), path: `/teams/${team.id}/training?player=${steamId}` }] : []),
        { label: tr('My review list'), path: '/review' },
      ],
    },
    {
      title: tr('Make my team better'),
      text: tr('Trades, retakes and clutches of the team, its strat book, and a practice session made from the last matches.'),
      links: team
        ? [
            { label: tr('Our game'), path: `/teams/${team.id}` },
            { label: tr('Next practice'), path: `/teams/${team.id}/training` },
            { label: tr('Strat book'), path: `/teams/${team.id}/strats` },
          ]
        : [{ label: tr('Teams'), path: '/teams' }],
    },
    {
      title: tr('Prepare an opponent'),
      text: tr('What they do on each map, their usual starts and what to answer, from their demos to the veto and the debrief.'),
      links: [{ label: tr('Matches'), path: '/matches' }],
    },
  ]
}

function Steps({ steps }: { steps: Step[] }) {
  const next = steps.findIndex((step) => !step.done)
  return (
    <section className="card">
      <h2 className="border-b border-line px-4 py-3 block-title">{tr('First steps')}</h2>
      <ol className="divide-y divide-line">
        {steps.map((step, index) => (
          <li key={step.title} className="flex gap-4 px-4 py-3 text-sm">
            <span className={`w-12 shrink-0 ${step.done ? 'text-good' : 'text-muted'}`}>{step.done ? tr('Done') : tr('Step {index}', { index: index + 1 })}</span>
            <div className="space-y-1">
              <h3 className="font-medium text-ink">{step.title}</h3>
              {!step.done && <p className="text-body">{step.text}</p>}
              {index === next && (
                <Link to={step.path} className="inline-block btn btn-primary">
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

function Waiting({ items }: { items: NextUp[] }) {
  return (
    <section className="space-y-3">
      <h2 className="block-title">{tr('Up next')}</h2>
      <ul className="grid gap-3 sm:grid-cols-2">
        {items.map((item) => (
          <li key={item.path} className="flex flex-col items-start gap-1 rounded-lg border border-accent bg-accent-soft p-4 text-sm">
            <h3 className="font-display text-xl font-semibold text-ink">{item.title}</h3>
            <p className="flex-1 text-body">{item.text}</p>
            <Link to={item.path} className="btn btn-primary mt-2">
              {item.action}
            </Link>
          </li>
        ))}
      </ul>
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
    <section className="card px-4 py-3 text-sm text-body">
      <h2 className="font-semibold text-ink">{tr('Try it with {name}', { name: team.name })}</h2>
      <p>{tr('An example team with its demos. You can look at everything, and change nothing.')}</p>
      <p className="mt-2 flex flex-wrap gap-4">
        <Link to={`/teams/${team.id}`} className="underline">
          {tr('Its game')}
        </Link>
        <Link to={`/teams/${team.id}/training`} className="underline">
          {tr('Its next practice')}
        </Link>
        <Link to={`/teams/${opponent?.id ?? team.id}/scouting`} className="underline">
          {opponent ? tr('Its opponent {name}', { name: opponent.name }) : tr('What its opponents would see')}
        </Link>
      </p>
    </section>
  )
}

export function HomePage() {
  const signedIn = getSessionToken() !== null
  const [teams, setTeams] = useState<Team[] | null>(null)
  const [steps, setSteps] = useState<Step[]>([])
  const [waiting, setWaiting] = useState<NextUp[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!signedIn) {
      return
    }
    let cancelled = false
    Promise.all([fetchTeams(), fetchAccount(), fetchDemos(1, 1), fetchMatches(), fetchPractices(), fetchNotes()]).then(
      ([allTeams, account, demos, matches, practices, notes]) => {
        if (!cancelled) {
          setTeams(allTeams)
          setSteps(firstSteps({ teams: allTeams, canCreateTeams: account.canCreateTeams, demoCount: demos.total }))
          setWaiting(nextUp(matches, practices, notes, new Date()))
          setError(null)
        }
      },
      (err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : tr('failed to load your teams'))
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
    <div className="min-h-screen px-4 py-10 sm:px-8 sm:py-16">
      <div className="mx-auto max-w-5xl space-y-8">
        <header className="space-y-4">
          <h1>{signedIn ? tr('What do you want to do?') : tr('CS Analyser')}</h1>
          {!signedIn && (
            <>
              <p className="max-w-xl text-body">{tr('Send your Counter-Strike 2 demos, and know what to work on and how to beat your next opponent.')}</p>
              <div className="flex flex-wrap gap-3">
                <a href={steamLoginUrl()} className="btn btn-primary">
                  {tr('Sign in with Steam')}
                </a>
                <Link to="/veto" className="btn">
                  {tr('Start a map veto')}
                </Link>
              </div>
            </>
          )}
        </header>

        {error && <p className="text-sm text-bad">{error}</p>}
        {teams && !started && <Steps steps={steps} />}
        {waiting.length > 0 && <Waiting items={waiting} />}

        <ul className="grid gap-4 sm:grid-cols-3">
          {goalsOf(getSteamId(), teams ? ownTeam(teams) : undefined).map((goal) => (
            <li key={goal.title} className="flex flex-col gap-2 card p-5 text-sm">
              <h2 className="font-display text-xl font-semibold text-ink">{goal.title}</h2>
              <p className="flex-1 text-body">{goal.text}</p>
              {signedIn && (
                <p className="flex flex-wrap gap-2 pt-1">
                  {goal.links.map((link) => (
                    <Link key={link.path} to={link.path} className="btn">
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
