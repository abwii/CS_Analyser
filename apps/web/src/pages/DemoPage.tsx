import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { fetchMatchReport } from '../api/demos'
import { fetchDemoReview } from '../api/review'
import { MapPhoto } from '../components/MapPhoto'
import { PageError, PageLoading } from '../components/PageState'
import { RoundTimeline } from '../components/RoundTimeline'
import { Scoreboard, ScoreboardHelp } from '../components/Scoreboard'
import { withAuth } from '../hoc/withAuth'
import { countWins, halves, teamName, turningPoints } from '../lib/matchReport'
import { MATCH_TYPE_LABELS } from '../lib/matchTypes'
import { replayPath } from '../lib/replay'
import { formatMapName } from '../lib/rounds'
import type { KeyMoment, MatchReport } from '../types'
import { getLocale, tr } from '../lib/i18n'

function DemoPage() {
  const { demoId = '' } = useParams<{ demoId: string }>()
  const [report, setReport] = useState<MatchReport | null>(null)
  const [moments, setMoments] = useState<KeyMoment[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setReport(null)
    setMoments([])
    setError(null)
    Promise.all([fetchMatchReport(demoId), fetchDemoReview(demoId)])
      .then(([data, review]) => {
        if (!cancelled) {
          setReport(data)
          setMoments(review.moments)
        }
      })
      .catch((err: unknown) => !cancelled && setError(err instanceof Error ? err.message : tr('failed to load the match')))
    return () => {
      cancelled = true
    }
  }, [demoId])

  const points = useMemo(() => (report ? turningPoints(report, moments) : []), [report, moments])

  if (error) {
    return <PageError message={error} />
  }
  if (!report) {
    return <PageLoading label={tr('Loading the match')} />
  }

  const [one, two] = report.sides
  const parts = halves(report.rounds)

  return (
    <div className="min-h-screen p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <header className="card flex flex-wrap items-center gap-4 p-4">
          <MapPhoto mapName={report.mapName} className="h-20 w-full rounded sm:w-36" />
          <div className="min-w-60 flex-1 space-y-1">
            <h1>
              {teamName(one)} {one.score} - {two.score} {teamName(two)}
            </h1>
            <p className="text-sm text-muted">
              {formatMapName(report.mapName) || tr('Unknown map')}, {new Date(report.playedAt).toLocaleDateString(getLocale())}, {MATCH_TYPE_LABELS[report.matchType]}
              {parts.length > 1 && tr('. By half: {list}', { list: parts.map((half) => `${countWins(half, one.number)} - ${countWins(half, two.number)}`).join(', ') })}
            </p>
          </div>
          {report.replay && (
            <Link to={`/demos/${demoId}/replay`} className="btn btn-primary">
              {tr('Watch the replay')}
            </Link>
          )}
        </header>

        {report.rounds.length === 0 ? (
          <p className="card p-4 text-sm text-body">
            {tr('This demo was processed before rounds were recorded. Reprocess it from the')}{' '}
            <Link to="/demos" className="underline">
              {tr('demos page')}
            </Link>{' '}
            {tr('to see how it went.')}
          </p>
        ) : (
          <RoundTimeline demoId={demoId} report={report} />
        )}

        {points.length > 0 && (
          <section className="card">
            <header className="border-b border-line px-4 py-3">
              <h2 className="block-title">{tr('Where the match turned')}</h2>
              <p className="text-xs text-muted">{tr('Leads, long series, eco rounds won, advantages lost and clutches.')}</p>
            </header>
            <ol className="grid gap-x-6 px-4 py-2 text-sm sm:grid-cols-2">
              {points.map((point, index) => (
                <li key={index} className="flex items-baseline gap-3 py-1">
                  <span className="w-16 shrink-0 text-xs text-muted">{tr('Round {round}', { round: point.round })}</span>
                  <span
                    aria-hidden
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: point.team === one.number ? 'var(--color-team-one)' : 'var(--color-team-two)' }}
                  />
                  {report.replay ? (
                    <Link to={replayPath(demoId, point.round, point.seconds === undefined ? undefined : point.seconds - 3)} className="text-body hover:underline">
                      {point.text}
                    </Link>
                  ) : (
                    point.text
                  )}
                </li>
              ))}
            </ol>
          </section>
        )}

        {report.sides.map((side) => (
          <Scoreboard key={side.number} side={side} won={side.score > (side === one ? two : one).score} />
        ))}
        <ScoreboardHelp />
      </div>
    </div>
  )
}

const ProtectedDemoPage = withAuth(DemoPage)

export default ProtectedDemoPage
