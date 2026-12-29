import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { createStrat, fetchStratBook, fetchStratDraft, updateStrat } from '../api/strats'
import { fetchTeamMembers } from '../api/teams'
import { StratForm } from '../components/StratForm'
import { withAuth } from '../hoc/withAuth'
import { replayPath } from '../lib/replay'
import { emptyStrat } from '../lib/strats'
import type { Side, StratBook, StratInput, TeamMember } from '../types'
import { tr } from '../lib/i18n'

/** Writes a new strat, from nothing or from a round, or changes one. */
function StratEditorPage() {
  const { teamId = '', stratId } = useParams<{ teamId: string; stratId?: string }>()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const [loaded, setLoaded] = useState<{ strat: StratInput; book: StratBook; players: TeamMember[] } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const demoId = searchParams.get('demo')
  const round = searchParams.get('round')
  const side = searchParams.get('side') as Side | null
  const map = searchParams.get('map')

  useEffect(() => {
    let cancelled = false
    const draft = demoId && round && side ? fetchStratDraft(teamId, demoId, round, side) : Promise.resolve(null)
    Promise.all([fetchStratBook(teamId), fetchTeamMembers(teamId), draft])
      .then(([book, players, fromRound]) => {
        if (cancelled) {
          return
        }
        const known = stratId ? book.strats.find((strat) => strat.id === stratId) : undefined
        if (stratId && !known) {
          setError(tr('This strat is no longer in the book.'))
          return
        }
        setLoaded({ strat: known ?? fromRound ?? emptyStrat(map ?? Object.keys(book.places).sort()[0] ?? ''), book, players })
      })
      .catch((err: unknown) => !cancelled && setError(err instanceof Error ? err.message : tr('failed to load the strat')))
    return () => {
      cancelled = true
    }
  }, [teamId, stratId, demoId, round, side, map])

  if (!loaded) {
    return <div className={`p-8 text-sm ${error ? 'text-bad' : 'text-muted'}`}>{error ?? tr('Loading the strat')}</div>
  }

  const { strat, book, players } = loaded

  async function save(input: StratInput) {
    await (stratId ? updateStrat(teamId, stratId, input) : createStrat(teamId, input))
    navigate(`/teams/${teamId}/strats?map=${input.mapName}`)
  }

  return (
    <div className="min-h-screen p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-4">
        <header>
          <h1>{stratId ? tr('Change a strat') : tr('New strat')}</h1>
          {strat.source && (
            <p className="text-sm text-muted">
              {tr('Written from')}{' '}
              <Link to={replayPath(strat.source.demoId, strat.source.round)} className="underline">
                {tr('round {round} of a demo', { round: strat.source.round })}
              </Link>
              . {!stratId && tr('Check the roles and the name, then save.')}
            </p>
          )}
        </header>
        <StratForm
          initial={strat}
          maps={[...new Set([...Object.keys(book.places), strat.mapName])].filter(Boolean).sort()}
          places={book.places}
          players={players}
          onSubmit={save}
          onCancel={() => navigate(-1)}
        />
      </div>
    </div>
  )
}

const ProtectedStratEditorPage = withAuth(StratEditorPage)

export default ProtectedStratEditorPage
