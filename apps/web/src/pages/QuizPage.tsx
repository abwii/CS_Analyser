import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { fetchQuiz } from '../api/quiz'
import { fetchTeamDashboard, fetchTeams } from '../api/teams'
import { MatchTypeFilter } from '../components/MatchTypeFilter'
import { PageError, PageLoading } from '../components/PageState'
import { QuizRound } from '../components/QuizRound'
import { withAuth } from '../hoc/withAuth'
import { useMatchFilter } from '../lib/matchFilter'
import { describeOutcome, quizPath, SAID, scoreOf } from '../lib/quiz'
import { replayPath } from '../lib/replay'
import { formatMapName, formatRounds } from '../lib/rounds'
import type { QuizAnswer, QuizSeries, Side, Team } from '../types'

function Result({ series, answers, onRestart }: { series: QuizSeries; answers: QuizAnswer[]; onRestart: () => void }) {
  const score = scoreOf(series.questions, answers)
  return (
    <section className="card space-y-4 p-4">
      <div className="grid grid-cols-2 gap-4 text-center">
        <div>
          <p className="text-3xl font-semibold tabular-nums text-ink">
            {score.right} of {score.of}
          </p>
          <p className="text-sm text-muted">You</p>
        </div>
        <div>
          <p className="text-3xl font-semibold tabular-nums text-ink">{score.guessedOf > 0 ? `${score.guessed} of ${score.guessedOf}` : 'None'}</p>
          <p className="text-sm text-muted">The application, on the same rounds</p>
        </div>
      </div>
      <p className="text-xs text-muted">
        The application only looks at which site the attackers are closest to after {series.stopSeconds} seconds, so it never sees a turn back coming. Doing better than it means reading more
        than distances.
      </p>
      <ol className="divide-y divide-line border-y border-line text-sm text-body">
        {answers.map((answer, i) => {
          const question = series.questions[i]
          const right = answer === question.answer
          return (
            <li key={`${question.demoId}-${question.round}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className={`w-20 shrink-0 whitespace-nowrap font-medium ${right ? 'text-good' : 'text-bad'}`}>{right ? '✓ Right' : '✗ Missed'}</span>
              <span className="min-w-40 flex-1">
                {describeOutcome(question)} You said {SAID[answer]}.
              </span>
              <Link to={replayPath(question.demoId, question.round, series.stopSeconds)} className="underline">
                Watch
              </Link>
            </li>
          )
        })}
      </ol>
      <button type="button" onClick={onRestart} className="btn btn-primary min-h-12 w-full justify-center">
        New series
      </button>
    </section>
  )
}

/** Reads where attacks go from their first seconds, ten rounds in a row. */
function QuizPage() {
  const { teamId = '', mapName: asked } = useParams<{ teamId: string; mapName?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const { types, setTypes, query } = useMatchFilter()
  const [team, setTeam] = useState<Team | null>(null)
  const [maps, setMaps] = useState<{ mapName: string; matches: number }[] | null>(null)
  const [series, setSeries] = useState<QuizSeries | null>(null)
  const [draw, setDraw] = useState(0)
  const [answers, setAnswers] = useState<QuizAnswer[]>([])
  const [at, setAt] = useState(0)
  const [error, setError] = useState<string | null>(null)

  // What an opponent does is worth reading, and so is what others do against us.
  const side: Side = (searchParams.get('side') as Side | null) ?? (team?.ownerTeamId ? 't' : 'ct')
  const mapName = asked ?? maps?.[0]?.mapName ?? ''

  useEffect(() => {
    let cancelled = false
    Promise.all([fetchTeams(), fetchTeamDashboard(teamId, query)]).then(
      ([teams, dashboard]) => {
        if (!cancelled) {
          const found = teams.find((item) => item.id === teamId) ?? null
          setTeam(found)
          setMaps(dashboard.maps.filter((map) => map.mapName !== '').sort((a, b) => b.matches - a.matches))
          setError(found ? null : 'This team is not one of yours.')
        }
      },
      (err: unknown) => !cancelled && setError(err instanceof Error ? err.message : 'failed to load the team'),
    )
    return () => {
      cancelled = true
    }
  }, [teamId, query])

  const ready = team !== null && mapName !== ''
  useEffect(() => {
    if (!ready) {
      return
    }
    let cancelled = false
    fetchQuiz(teamId, mapName, side, query).then(
      (loaded) => {
        if (!cancelled) {
          setSeries(loaded)
          setAnswers([])
          setAt(0)
          setError(null)
        }
      },
      (err: unknown) => !cancelled && setError(err instanceof Error ? err.message : 'failed to draw a series'),
    )
    return () => {
      cancelled = true
    }
  }, [ready, teamId, mapName, side, query, draw])

  if (!team || !maps) {
    return error ? <PageError message={error} /> : <PageLoading label="Loading the quiz" />
  }

  const question = series?.questions[at]
  const last = series !== null && at === series.questions.length - 1

  return (
    <div className="min-h-screen p-4 sm:p-8">
      <div className="mx-auto max-w-3xl space-y-4">
        <header className="space-y-3">
          <div>
            <h1>Read the attack</h1>
            <p className="text-sm text-muted">Watch the first 20 seconds of a round, say where it ends, then see. Ten rounds, under five minutes.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <select aria-label="Map" value={mapName} onChange={(event) => navigate(`${quizPath(teamId, event.target.value)}?${searchParams}`)} className="field">
              {!maps.some((map) => map.mapName === mapName) && <option value={mapName}>{mapName ? formatMapName(mapName) : 'No map yet'}</option>}
              {maps.map((map) => (
                <option key={map.mapName} value={map.mapName}>
                  {formatMapName(map.mapName)} ({map.matches})
                </option>
              ))}
            </select>
            <select aria-label="Attacks" value={side} onChange={(event) => setSearchParams({ side: event.target.value }, { replace: true })} className="field">
              <option value="t">Attacks of {team.name}</option>
              <option value="ct">Attacks against {team.name}</option>
            </select>
            <MatchTypeFilter value={types} onChange={setTypes} />
          </div>
        </header>

        {error && <p className="text-sm text-bad">{error}</p>}
        {ready && !series && !error && <p className="text-sm text-muted">Drawing the rounds</p>}
        {((series && series.questions.length === 0) || !mapName) && (
          <p className="rounded-lg border border-warn-line bg-warn-soft p-4 text-sm text-warn">
            No round to read here yet. A quiz needs attacks that reach a site after the first 20 seconds, with their replay. Choose another map, or add a demo from the{' '}
            <Link to="/demos" className="underline">
              demos page
            </Link>
            .
          </p>
        )}

        {series && question && (
          <section className="card space-y-3 p-3 sm:p-4">
            <p className="flex items-center justify-between text-sm text-muted">
              <span>
                Round {at + 1} of {series.questions.length}
              </span>
              <span>
                {scoreOf(series.questions, answers).right} right, drawn from {formatRounds(series.available)}
              </span>
            </p>
            <QuizRound
              key={`${draw}-${question.demoId}-${question.round}`}
              question={question}
              stopSeconds={series.stopSeconds}
              answer={answers[at] ?? ''}
              onAnswer={(answer) => setAnswers((current) => [...current, answer])}
              onNext={() => {
                if (answers.length > at) {
                  setAt(at + 1)
                } else {
                  // The round could not be loaded: it leaves the series.
                  setSeries({ ...series, questions: series.questions.filter((other) => other !== question) })
                }
              }}
              nextLabel={last ? 'See the result' : 'Next round'}
            />
          </section>
        )}
        {series && series.questions.length > 0 && !question && <Result series={series} answers={answers} onRestart={() => setDraw(draw + 1)} />}
      </div>
    </div>
  )
}

const ProtectedQuizPage = withAuth(QuizPage)
export default ProtectedQuizPage
