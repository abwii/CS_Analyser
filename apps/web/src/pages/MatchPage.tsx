import { Fragment, useCallback, useEffect, useState } from 'react'
import { quizPath } from '../lib/quiz'
import type { ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { deleteMatch, fetchMatch, saveInstructions, updateMatch } from '../api/matches'
import { fetchSeasons } from '../api/seasons'
import { createTeam, fetchTeams, updateTeam } from '../api/teams'
import { DebriefPanel } from '../components/DebriefPanel'
import { InstructionsEditor } from '../components/InstructionsEditor'
import { MatchForm } from '../components/MatchForm'
import type { MatchFormValues } from '../components/MatchForm'
import { TeamForm } from '../components/TeamForm'
import { VetoPlanPanel } from '../components/VetoPlanPanel'
import { withAuth } from '../hoc/withAuth'
import { preparationSteps } from '../lib/preparation'
import type { PreparationStep, StepKey } from '../lib/preparation'
import { SIDE_LABELS, formatMapName } from '../lib/rounds'
import { canManage } from '../lib/teamRoles'
import type { MatchPreparation, PlannedMatchInput, Season, Team } from '../types'
import { getLocale, tr } from '../lib/i18n'

const STATUS: Record<PreparationStep['status'], { label: string; style: string }> = {
  done: { label: tr('Done'), style: 'bg-good-soft text-good' },
  todo: { label: tr('To do'), style: 'bg-warn-soft text-warn' },
  later: { label: tr('Later'), style: 'bg-sunken text-muted' },
}

const LINK = 'inline-block btn'

function Step({ step, number, isNext, children }: { step: PreparationStep; number: number; isNext: boolean; children: ReactNode }) {
  return (
    <section id={step.key} className={`rounded-lg border bg-surface text-sm text-body ${isNext ? 'border-accent' : 'border-line'}`}>
      <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
        <div>
          <h2 className="font-medium text-ink">
            {number}. {step.title}
          </h2>
          <p>{step.detail}</p>
        </div>
        <span className={`rounded px-2 py-1 text-xs ${STATUS[step.status].style}`}>{isNext ? tr('Next step') : STATUS[step.status].label}</span>
      </div>
      {children && <div className="border-t border-line px-4 py-3">{children}</div>}
    </section>
  )
}

function MatchPage() {
  const { teamId = '', matchId = '' } = useParams<{ teamId: string; matchId: string }>()
  const navigate = useNavigate()
  const [match, setMatch] = useState<MatchPreparation | null>(null)
  const [teams, setTeams] = useState<Team[]>([])
  const [seasons, setSeasons] = useState<Season[]>([])
  const [editing, setEditing] = useState<'details' | 'roster' | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(
    () =>
      Promise.all([fetchMatch(teamId, matchId), fetchTeams(), fetchSeasons(teamId)]).then(([data, allTeams, allSeasons]) => {
        setMatch(data)
        setTeams(allTeams)
        setSeasons(allSeasons)
        setError(null)
      }),
    [teamId, matchId],
  )

  const fail = (err: unknown) => setError(err instanceof Error ? err.message : tr('failed to load the match'))

  useEffect(() => {
    load().catch(fail)
  }, [load])

  if (!match) {
    return <div className={`p-8 text-sm ${error ? 'text-bad' : 'text-muted'}`}>{error ?? tr('Loading the match')}</div>
  }

  const manage = canManage(match.role)
  const opponent = teams.find((team) => team.id === match.opponentId)
  const steps = preparationSteps(match, new Date())
  const next = steps.find((step) => step.status === 'todo')?.key

  const save = (changes: Partial<PlannedMatchInput>) =>
    updateMatch(teamId, matchId, {
      opponentId: match.opponentId,
      scheduledAt: match.scheduledAt,
      format: match.format,
      vetoOrder: match.vetoOrder,
      startsVeto: match.startsVeto,
      maps: match.maps,
      seasonId: match.seasonId,
      ...changes,
    }).then(load)

  async function handleDetails({ newOpponent, ...values }: MatchFormValues) {
    const opponentId = newOpponent ? (await createTeam({ name: newOpponent, members: [], ownerTeamId: teamId })).id : values.opponentId
    await save({ ...values, opponentId, maps: values.format === 'BO1' ? match!.maps.slice(0, 1) : match!.maps })
    setEditing(null)
  }

  function handleDelete() {
    if (window.confirm(`Delete the preparation of the match against ${match!.opponentName}?`)) {
      deleteMatch(teamId, matchId)
        .then(() => navigate('/matches'))
        .catch(fail)
    }
  }

  const dossierMaps = match.maps.length > 0 ? match.maps : match.mapPlans.filter((plan) => plan.opponent.matches > 0).map((plan) => plan.mapName)

  const content: Record<StepKey, ReactNode> = {
    roster:
      editing === 'roster' && opponent ? (
        <TeamForm
          title={tr('Players of {name}', { name: opponent.name })}
          initialName={opponent.name}
          initialMembers={opponent.members}
          submitLabel={tr('Save')}
          onSubmit={(name, members) =>
            updateTeam(opponent.id, { name, members })
              .then(load)
              .then(() => setEditing(null))
          }
          onCancel={() => setEditing(null)}
        />
      ) : (
        manage &&
        opponent && (
          <button type="button" onClick={() => setEditing('roster')} className={LINK}>
            {opponent.members.length === 0 ? tr('Add their players') : tr('Edit the roster')}
          </button>
        )
      ),
    demos: (
      <div className="flex flex-wrap items-center gap-3">
        {manage && (
          <Link to={`/demos?team=${match.opponentId}`} className={LINK}>
            {tr('Add demos of {opponentName}', { opponentName: match.opponentName })}
          </Link>
        )}
        <Link to={`/teams/${match.opponentId}/scouting`} className={LINK}>
          {tr('See what they play')}
        </Link>
      </div>
    ),
    veto: <VetoPlanPanel match={match} onChooseMaps={manage ? (maps) => void save({ maps }).catch(fail) : undefined} />,
    dossier: dossierMaps.length > 0 && (
      <div className="flex flex-wrap gap-3">
        {dossierMaps.map((map) => (
          <Fragment key={map}>
            <Link to={`/teams/${match.opponentId}/dossier/${map}`} className={LINK}>
              {tr('{opponentName} on {map}', { opponentName: match.opponentName, map: formatMapName(map) })}
            </Link>
            <Link to={`/teams/${match.opponentId}/openings/${map}`} className={LINK}>
              {tr('Their openings on {map}', { map: formatMapName(map) })}
            </Link>
            <Link to={`/teams/${match.opponentId}/duels/${map}`} className={LINK}>
              {tr('Their duels on {map}', { map: formatMapName(map) })}
            </Link>
            <Link to={`/teams/${match.opponentId}/grenades/${map}`} className={LINK}>
              {tr('Their grenades on {map}', { map: formatMapName(map) })}
            </Link>
            <Link to={quizPath(match.opponentId, map)} className={LINK}>
              {tr('Read their attacks on {map}', { map: formatMapName(map) })}
            </Link>
          </Fragment>
        ))}
        <Link to={`/teams/${match.teamId}/strats?map=${dossierMaps[0]}`} className={LINK}>
          {tr('Our strat book')}
        </Link>
      </div>
    ),
    instructions: manage ? (
      <InstructionsEditor
        key={match.id}
        instructions={match.instructions}
        onSave={(instructions) => saveInstructions(teamId, matchId, instructions).then(load)}
      />
    ) : (
      match.instructions.length > 0 && (
        <ul className="space-y-1">
          {match.instructions.map((instruction) => (
            <li key={`${instruction.side}-${instruction.text}`} className="text-ink">
              <span className="mr-2 text-xs text-muted">{SIDE_LABELS[instruction.side]}</span>
              {instruction.text}
            </li>
          ))}
        </ul>
      )
    ),
    debrief:
      match.played.length > 0 ? (
        <DebriefPanel match={match} onReview={manage ? (instructions) => void saveInstructions(teamId, matchId, instructions).then(load).catch(fail) : undefined} />
      ) : (
        manage &&
        steps.find((step) => step.key === 'debrief')?.status === 'todo' && (
          <Link to={`/demos?team=${match.teamId}`} className={LINK}>
            {tr('Add the demo of the match')}
          </Link>
        )
      ),
  }

  return (
    <div className="min-h-screen p-8">
      <div className="mx-auto max-w-5xl space-y-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1>
              {tr('{teamName} vs {opponentName}', { teamName: match.teamName, opponentName: match.opponentName })}
            </h1>
            <p className="text-sm text-muted">
              {match.format}, {new Date(match.scheduledAt).toLocaleString(getLocale())}.{' '}
              <Link to="/matches" className="underline">
                {tr('All matches')}
              </Link>
            </p>
          </div>
          {manage && (
            <span className="space-x-3 text-xs">
              <button type="button" onClick={() => setEditing('details')} className="text-body underline">
                {tr('Edit')}
              </button>
              <button type="button" onClick={handleDelete} className="text-bad underline">
                {tr('Delete')}
              </button>
            </span>
          )}
        </header>

        {error && <p className="text-sm text-bad">{error}</p>}

        {editing === 'details' && (
          <div className="card p-4">
            <MatchForm
              opponents={teams.filter((team) => team.ownerTeamId === teamId || team.id === match.opponentId)}
              seasons={seasons}
              initial={match}
              submitLabel={tr('Save')}
              onSubmit={handleDetails}
              onCancel={() => setEditing(null)}
            />
          </div>
        )}

        {steps.map((step, index) => (
          <Step key={step.key} step={step} number={index + 1} isNext={step.key === next}>
            {content[step.key]}
          </Step>
        ))}
      </div>
    </div>
  )
}

const ProtectedMatchPage = withAuth(MatchPage)

export default ProtectedMatchPage
