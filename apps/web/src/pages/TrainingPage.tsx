import { useCallback, useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { fetchMatches } from '../api/matches'
import { fetchPlayerHabits } from '../api/players'
import { fetchOpenings, fetchStratBook } from '../api/strats'
import { createGoal, deleteGoal, fetchProgress, fetchTeamMembers, fetchTeams, fetchTeamwork } from '../api/teams'
import { GoalsPanel } from '../components/GoalsPanel'
import { HabitVerdictList } from '../components/HabitVerdictList'
import { PracticePlanner } from '../components/PracticePlanner'
import { ProgressChart, ProgressLegend } from '../components/ProgressChart'
import { withAuth } from '../hoc/withAuth'
import { matchQuery, useTeamPage } from '../lib/matchFilter'
import { describeTrend, sortStatistics, statisticLabel } from '../lib/progress'
import { HABIT_HELP } from '../lib/statHelp'
import { MEASURES } from '../lib/teamwork'
import { canManage } from '../lib/teamRoles'
import { buildSession, PLAYER_DRILLS } from '../lib/training'
import type { SessionBlock } from '../lib/training'
import type { HabitRule, PlayerHabits, Progress, Team, TeamMeasureId, TeamMember, Teamwork } from '../types'
import { tr } from '../lib/i18n'

/** Players whose habits go into the session of the team. */
const LINEUP = 5

interface ProposedSession {
  blocks: SessionBlock[]
  teamwork: Teamwork
}

async function loadSession(teamId: string, members: TeamMember[]): Promise<ProposedSession> {
  const [teamwork, matches, habits] = await Promise.all([
    fetchTeamwork(teamId, ''),
    fetchMatches(),
    Promise.all(members.slice(0, LINEUP).map(async ({ playerId, name }) => ({ name, habits: await fetchPlayerHabits(playerId) }))),
  ])
  const coming = matches.filter((match) => match.teamId === teamId && new Date(match.scheduledAt).getTime() > Date.now())
  const match = coming.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0] ?? null
  const [openings, book] = match?.maps[0]
    ? await Promise.all([fetchOpenings(match.opponentId, match.maps[0], ''), fetchStratBook(match.opponentId)])
    : [null, null]
  return { blocks: buildSession({ teamId, teamwork, habits, match, openings, opponentStrats: book?.strats ?? [] }), teamwork }
}

function Session({ blocks }: { blocks: SessionBlock[] }) {
  return (
    <section className="card">
      <header className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-ink">{tr('Proposed session, {total} minutes', { total: blocks.reduce((sum, block) => sum + block.minutes, 0) })}</h2>
          <p className="text-xs text-muted">{tr('From your latest matches and your next opponent. It changes as demos come in.')}</p>
        </div>
        <button type="button" onClick={() => window.print()} className="print:hidden btn">
          {tr('Print')}
        </button>
      </header>
      <ol className="divide-y divide-line border-t border-line">
        {blocks.map((block) => (
          <li key={block.title} className="flex gap-4 px-4 py-3 text-sm text-body print:break-inside-avoid">
            <span className="w-14 shrink-0 tabular-nums text-muted">{tr('{minutes} min', { minutes: block.minutes })}</span>
            <div className="space-y-1">
              <h3 className="font-medium text-ink">{block.title}</h3>
              <p className="text-xs text-muted">{block.why}</p>
              <ul className="space-y-1">
                {block.steps.map((step) => (
                  <li key={step.text}>
                    {step.text}{' '}
                    {step.path && (
                      <Link to={step.path} className="underline print:hidden">
                        {tr('Open')}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

function PlayerWork({ name, habits }: { name: string; habits: PlayerHabits }) {
  const weaknesses = habits.overall.filter((verdict) => verdict.kind === 'bad')
  return (
    <section className="space-y-3 card px-4 py-3">
      <div>
        <h2 className="text-sm font-semibold text-ink">{tr('What {name} can work on this week', { name })}</h2>
        <p className="text-xs text-muted">{tr('Over the last {count} matches. Click a habit to watch its rounds.', { count: habits.matches.length })}</p>
      </div>
      {weaknesses.length === 0 ? (
        <p className="text-sm text-muted">{tr('No bad habit stands out. Look at the curves below for what goes down.')}</p>
      ) : (
        <ul className="space-y-3 text-sm text-body">
          {weaknesses.map((verdict) => {
            const drill = PLAYER_DRILLS[verdict.rule]
            return (
              <li key={verdict.rule} className="space-y-1">
                <HabitVerdictList verdicts={[verdict]} rounds={habits.rounds} />
                <p>
                  <span className="font-medium text-ink">{drill.name}</span>{tr(', {minutes} min. {how}', { minutes: drill.minutes, how: drill.how })}
                </p>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function TrainingPage() {
  const { teamId = '' } = useParams<{ teamId: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const playerId = searchParams.get('player') ?? ''
  const [team, setTeam] = useState<Team | null>(null)
  const [members, setMembers] = useState<TeamMember[]>([])
  const [session, setSession] = useState<ProposedSession | null>(null)
  const [subject, setSubject] = useState<{ playerId: string; progress: Progress; habits: PlayerHabits | null } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { season, period } = useTeamPage()
  const query = matchQuery('', season, period)

  const fail = (err: unknown) => setError(err instanceof Error ? err.message : tr('failed to load the training'))

  useEffect(() => {
    let cancelled = false
    Promise.all([fetchTeams(), fetchTeamMembers(teamId)])
      .then(async ([teams, roster]) => {
        if (cancelled) {
          return
        }
        setTeam(teams.find((item) => item.id === teamId) ?? null)
        setMembers(roster)
        const proposed = await loadSession(teamId, roster)
        if (!cancelled) {
          setSession(proposed)
        }
      })
      .catch((err: unknown) => !cancelled && fail(err))
    return () => {
      cancelled = true
    }
  }, [teamId])

  const load = useCallback(
    async () => ({ playerId, progress: await fetchProgress(teamId, playerId, query), habits: playerId ? await fetchPlayerHabits(playerId) : null }),
    [teamId, playerId, query],
  )

  useEffect(() => {
    let cancelled = false
    load().then(
      (data) => {
        if (!cancelled) {
          setSubject(data)
          setError(null)
        }
      },
      (err: unknown) => !cancelled && fail(err),
    )
    return () => {
      cancelled = true
    }
  }, [load])

  if (!team) {
    return <div className={`p-8 text-sm ${error ? 'text-bad' : 'text-muted'}`}>{error ?? tr('Loading the training')}</div>
  }

  const current = subject?.playerId === playerId ? subject : null
  const name = members.find((member) => member.playerId === playerId)?.name ?? team.name
  const statistics = current ? sortStatistics(current.progress.statistics) : []
  const manages = canManage(team.role)

  async function change(action: Promise<unknown>) {
    try {
      await action
      setSubject(await load())
      setError(null)
    } catch (err) {
      fail(err)
    }
  }

  return (
    <div className="min-h-screen p-4 sm:p-8 print:bg-surface print:p-0">
      <div className="mx-auto max-w-5xl space-y-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1>{tr('Training of {name}', { name })}</h1>
            <p className="text-sm text-muted">
              {tr('What to work on, and whether it changed something.')}{' '}
              <Link to={`/teams/${teamId}/quiz`} className="underline print:hidden">
                {tr('Read ten attacks')}
              </Link>
            </p>
          </div>
          <select
            aria-label={tr('Team or player')}
            value={playerId}
            onChange={(event) => setSearchParams(event.target.value ? { player: event.target.value } : {}, { replace: true })}
            className="print:hidden field"
          >
            <option value="">{tr('Whole team')}</option>
            {members.map((member) => (
              <option key={member.playerId} value={member.playerId}>
                {member.name}
              </option>
            ))}
          </select>
        </header>

        {error && <p className="text-sm text-bad">{error}</p>}
        {!playerId && session && (
          <>
            <PracticePlanner
              teamId={teamId}
              canManage={manages}
              blocks={session.blocks}
              weakness={session.teamwork.weaknesses[0] ?? ''}
              strats={session.teamwork.strats}
            />
            <Session blocks={session.blocks} />
          </>
        )}
        {current?.habits && <PlayerWork name={name} habits={current.habits} />}
        {!current && !error && <p className="text-sm text-muted">{tr('Loading the progress')}</p>}

        {current && (
          <div className="space-y-4 print:hidden">
            <GoalsPanel
              key={playerId}
              goals={current.progress.goals}
              statistics={current.progress.statistics}
              ofPlayer={playerId !== ''}
              onCreate={manages ? (goal) => change(createGoal(teamId, { ...goal, playerId })) : undefined}
              onDelete={manages ? (goal) => change(deleteGoal(teamId, goal.id)) : undefined}
            />

            <section className="card">
              <header className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
                <div>
                  <h2 className="text-sm font-semibold text-ink">{tr('Match after match')}</h2>
                  <p className="text-xs text-muted">{tr('Last 20 matches{season}. A change is only called better or worse when luck would rarely explain it.', { season: (season || period) && tr(' of those chosen above') })}</p>
                </div>
                <ProgressLegend />
              </header>
              {statistics.length === 0 ? (
                <p className="px-4 pb-4 text-sm text-muted">
                  {tr('No match yet. Add demos from the')}{' '}
                  <Link to="/demos" className="underline">
                    {tr('demos page')}
                  </Link>
                  .
                </p>
              ) : (
                <ul className="grid gap-x-6 gap-y-5 px-4 pb-4 sm:grid-cols-2 lg:grid-cols-3">
                  {statistics.map((statistic) => {
                    const label = statisticLabel(statistic.id, playerId !== '')
                    return (
                      <li key={statistic.id} className="space-y-1">
                        <h3 className="text-sm font-medium text-ink">
                          {label} {!statistic.higherIsBetter && <span className="text-xs font-normal text-muted">{tr('(lower is better)')}</span>}
                        </h3>
                        <p className="text-xs text-muted">{playerId ? HABIT_HELP[statistic.id as HabitRule] : `${MEASURES[statistic.id as TeamMeasureId].help}.`}</p>
                        <ProgressChart
                          statistic={statistic}
                          label={label}
                          goal={current.progress.goals.find((goal) => goal.stat === statistic.id && goal.state !== 'missed')}
                        />
                        {statistic.official.now !== null && <p className="text-xs text-body">{tr('Officials. {official}', { official: describeTrend(statistic.official, statistic.unit) })}</p>}
                        {statistic.practice.now !== null && <p className="text-xs text-body">{tr('Practice. {practice}', { practice: describeTrend(statistic.practice, statistic.unit) })}</p>}
                      </li>
                    )
                  })}
                </ul>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  )
}

const ProtectedTrainingPage = withAuth(TrainingPage)

export default ProtectedTrainingPage
