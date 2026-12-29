import { useEffect, useState } from 'react'
import { FewMatches } from './FewMatches'
import type { ReactNode } from 'react'
import { fetchTeamwork } from '../api/teams'
import { SIDE_LABELS, formatMapName, formatMatches, formatRounds } from '../lib/rounds'
import { MEASURES, percentOf } from '../lib/teamwork'
import type { Side, TeamMeasure, TeamResults, Teamwork } from '../types'
import { ShareFigure, TimingFigure } from './RoundFigure'
import type { ShowRounds } from './RoundFigure'
import { RoundsDialog } from './RoundsDialog'
import { approximately, percent, tr } from '../lib/i18n'

const HEADING = 'block-title'
const LINK = 'underline decoration-slate-300 underline-offset-2 hover:decoration-slate-900'

function Highlight({ measure, good, onShow }: { measure: TeamMeasure; good: boolean; onShow: ShowRounds }) {
  const text = MEASURES[measure.id][good ? 'good' : 'bad']
  const rounds = good ? measure.good : measure.bad
  return (
    <li className={`rounded border p-3 text-sm ${good ? 'border-good-line bg-good-soft text-good' : 'border-bad-line bg-bad-soft text-bad'}`}>
      <p className="font-medium">{text}</p>
      <p>
        {tr('{measure}% ({count} of {of}), usually {usual}%', { measure: percentOf(measure), count: measure.count, of: measure.of, usual: measure.usual })}
        {!measure.sure && <span className="opacity-70">{tr(', to confirm with more rounds')}</span>}
      </p>
      {rounds.length > 0 && (
        <button type="button" onClick={() => onShow(text, rounds)} className="underline">
          {tr('Watch {rounds}', { rounds: formatRounds(rounds.length) })}
        </button>
      )}
    </li>
  )
}

function Results({ title, results, onShow }: { title: string; results: TeamResults[]; onShow: ShowRounds }) {
  const lines = [...new Map(results.map((result) => [`${result.mapName}-${result.stratId}`, result])).values()]
  return (
    <div>
      <h3 className="px-4 py-2 text-xs font-medium text-muted">{title}</h3>
      <ul className="divide-y divide-line border-t border-line text-sm text-body">
        {lines.map((line) => {
          const name = line.name || formatMapName(line.mapName)
          return (
            <li key={`${line.mapName}-${line.stratId}`} className="flex flex-wrap justify-between gap-x-6 gap-y-1 px-4 py-2">
              <span className="text-ink">
                {name} {line.name && <span className="text-xs text-muted">{formatMapName(line.mapName)}</span>}
              </span>
              <span className="flex gap-6">
                {(['t', 'ct'] as Side[]).map((side) => {
                  const result = results.find((other) => other.mapName === line.mapName && other.stratId === line.stratId && other.side === side)
                  return (
                    result && (
                      <span key={side}>
                        {SIDE_LABELS[side]}{' '}
                        <ShareFigure share={result.won} title={tr('{name}, {side}, won', { name, side: SIDE_LABELS[side] })} onShow={onShow} />
                      </span>
                    )
                  )
                })}
              </span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function Card({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section className="card">
      <div className="border-b border-line px-4 py-3">
        <h2 className={HEADING}>{title}</h2>
        <p className="text-xs text-muted">{note}</p>
      </div>
      {children}
    </section>
  )
}

/** Whether the team plays well together, with the rounds that show it. */
export function TeamworkPanel({ teamId, query }: { teamId: string; query: string }) {
  const [report, setReport] = useState<Teamwork | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [shown, setShown] = useState<{ title: string; rounds: number[] } | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchTeamwork(teamId, query).then(
      (data) => {
        if (!cancelled) {
          setReport(data)
          setError(null)
        }
      },
      (err: unknown) => !cancelled && setError(err instanceof Error ? err.message : tr('failed to measure the team')),
    )
    return () => {
      cancelled = true
    }
  }, [teamId, query])

  if (error) {
    return <p className="text-sm text-bad">{error}</p>
  }
  if (!report) {
    return <p className="text-sm text-muted">{tr('Measuring how the team plays together')}</p>
  }
  if (report.rounds.length === 0) {
    return (
      <p className="rounded-lg border border-warn-line bg-warn-soft p-4 text-sm text-warn">
        {tr('No round to measure how the team plays together. Reprocess its demos if they were added before rounds were recorded.')}
      </p>
    )
  }

  const show: ShowRounds = (title, rounds) => setShown({ title, rounds })
  const byId = new Map(report.measures.map((measure) => [measure.id, measure]))
  const pick = (ids: TeamMeasure['id'][]) => ids.flatMap((id) => byId.get(id) ?? [])

  return (
    <>
      <Card
        title={tr('Playing together')}
        note={tr('{matches}, {rounds}. Compared with what teams usually get, measured on real matches.', { matches: formatMatches(report.matches), rounds: formatRounds(report.rounds.length) })}
      >
        <div className="px-4 pt-4 empty:hidden">
          <FewMatches matches={report.matches} />
        </div>
        <div className="grid gap-4 p-4 sm:grid-cols-2">
          {[
            { title: tr('Strengths'), measures: pick(report.strengths), good: true },
            { title: tr('To work on'), measures: pick(report.weaknesses), good: false },
          ].map(({ title, measures, good }) => (
            <div key={title} className="space-y-2">
              <h3 className="text-sm font-medium text-ink">{title}</h3>
              {measures.length === 0 && <p className="text-sm text-muted">{tr('Nothing yet. Each measure takes at least {minSample} rounds.', { minSample: report.minSample })}</p>}
              <ul className="space-y-2">
                {measures.map((measure) => (
                  <Highlight key={measure.id} measure={measure} good={good} onShow={show} />
                ))}
              </ul>
            </div>
          ))}
        </div>
        <details className="border-t border-line">
          <summary className="cursor-pointer px-4 py-3 text-sm text-body">{tr('Every measure')}</summary>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-body">
              <thead className="border-y border-line text-muted">
                <tr>
                  {[tr('Measure'), tr('Team'), tr('Usual'), tr('Rounds')].map((heading) => (
                    <th key={heading} className="px-4 py-2 font-medium">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {report.measures.map((measure) => {
                  const { label, help, good, bad } = MEASURES[measure.id]
                  return (
                    <tr key={measure.id}>
                      <td className="px-4 py-2">
                        <span className="text-ink">{label}</span> <span className="block text-xs text-muted">{help}</span>
                      </td>
                      <td className="px-4 py-2 whitespace-nowrap">
                        {measure.of >= report.minSample ? (
                          <span className="font-medium text-ink">{percent(percentOf(measure))} </span>
                        ) : (
                          measure.of > 1 && <span className="text-warn">{approximately(percentOf(measure))} </span>
                        )}{tr('({count} of {of})', { count: measure.count, of: measure.of })}
                      </td>
                      <td className="px-4 py-2">{percent(measure.usual)}</td>
                      <td className="space-x-3 px-4 py-2 whitespace-nowrap">
                        {measure.good.length > 0 && (
                          <button type="button" className={LINK} onClick={() => show(good, measure.good)}>
                            {tr('Good ({count})', { count: measure.good.length })}
                          </button>
                        )}
                        {measure.bad.length > 0 && (
                          <button type="button" className={LINK} onClick={() => show(bad, measure.bad)}>
                            {tr('Bad ({count})', { count: measure.bad.length })}
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="flex flex-wrap gap-x-6 gap-y-1 border-t border-line px-4 py-3 text-sm text-body">
            <span>
              {tr('Time to trade:')}{' '}<TimingFigure timing={report.tradeDelay} title={tr('Traded deaths')} onShow={show} format={(seconds) => `${seconds.toFixed(1)} s`} />
            </span>
            <span>
              {tr('Closest teammate at a death:')}{' '}<TimingFigure timing={report.distance} title={tr('Deaths')} onShow={show} format={(metres) => `${Math.round(metres)} m`} />
            </span>
          </p>
        </details>
      </Card>

      <Card title={tr('Results')} note={tr('Rounds won by map and side, then by strat of the book when it is recognised.')}>
        <Results title={tr('Maps')} results={report.maps} onShow={show} />
        {report.strats.length > 0 && <Results title={tr('Strats')} results={report.strats} onShow={show} />}
      </Card>

      {shown && <RoundsDialog title={shown.title} rounds={shown.rounds.map((position) => report.rounds[position])} onClose={() => setShown(null)} />}
    </>
  )
}
