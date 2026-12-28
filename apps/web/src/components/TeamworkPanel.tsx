import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { fetchTeamwork } from '../api/teams'
import { SIDE_LABELS, formatMapName, formatRounds } from '../lib/rounds'
import { MEASURES, percentOf } from '../lib/teamwork'
import type { Side, TeamMeasure, TeamResults, Teamwork } from '../types'
import { ShareFigure, TimingFigure } from './RoundFigure'
import type { ShowRounds } from './RoundFigure'
import { RoundsDialog } from './RoundsDialog'

const HEADING = 'text-sm font-semibold uppercase tracking-wide text-slate-500'
const LINK = 'underline decoration-slate-300 underline-offset-2 hover:decoration-slate-900'

function Highlight({ measure, good, onShow }: { measure: TeamMeasure; good: boolean; onShow: ShowRounds }) {
  const text = MEASURES[measure.id][good ? 'good' : 'bad']
  const rounds = good ? measure.good : measure.bad
  return (
    <li className={`rounded border p-3 text-sm ${good ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-red-200 bg-red-50 text-red-900'}`}>
      <p className="font-medium">{text}</p>
      <p>
        {percentOf(measure)}% ({measure.count} of {measure.of}), usually {measure.usual}%
        {!measure.sure && <span className="opacity-70">, to confirm with more rounds</span>}
      </p>
      {rounds.length > 0 && (
        <button type="button" onClick={() => onShow(text, rounds)} className="underline">
          Watch {formatRounds(rounds.length)}
        </button>
      )}
    </li>
  )
}

function Results({ title, results, onShow }: { title: string; results: TeamResults[]; onShow: ShowRounds }) {
  const lines = [...new Map(results.map((result) => [`${result.mapName}-${result.stratId}`, result])).values()]
  return (
    <div>
      <h3 className="px-4 py-2 text-xs font-medium text-slate-500">{title}</h3>
      <ul className="divide-y divide-slate-100 border-t border-slate-100 text-sm text-slate-600">
        {lines.map((line) => {
          const name = line.name || formatMapName(line.mapName)
          return (
            <li key={`${line.mapName}-${line.stratId}`} className="flex flex-wrap justify-between gap-x-6 gap-y-1 px-4 py-2">
              <span className="text-slate-900">
                {name} {line.name && <span className="text-xs text-slate-500">{formatMapName(line.mapName)}</span>}
              </span>
              <span className="flex gap-6">
                {(['t', 'ct'] as Side[]).map((side) => {
                  const result = results.find((other) => other.mapName === line.mapName && other.stratId === line.stratId && other.side === side)
                  return (
                    result && (
                      <span key={side}>
                        {SIDE_LABELS[side]}{' '}
                        <ShareFigure share={result.won} title={`${name}, ${SIDE_LABELS[side]}, won`} onShow={onShow} />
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
    <section className="rounded-lg border border-slate-200 bg-white">
      <div className="border-b border-slate-200 px-4 py-3">
        <h2 className={HEADING}>{title}</h2>
        <p className="text-xs text-slate-500">{note}</p>
      </div>
      {children}
    </section>
  )
}

/** Whether the team plays well together, with the rounds that show it. */
export function TeamworkPanel({ teamId, types }: { teamId: string; types: string }) {
  const [report, setReport] = useState<Teamwork | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [shown, setShown] = useState<{ title: string; rounds: number[] } | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchTeamwork(teamId, types).then(
      (data) => {
        if (!cancelled) {
          setReport(data)
          setError(null)
        }
      },
      (err: unknown) => !cancelled && setError(err instanceof Error ? err.message : 'failed to measure the team'),
    )
    return () => {
      cancelled = true
    }
  }, [teamId, types])

  if (error) {
    return <p className="text-sm text-red-600">{error}</p>
  }
  if (!report) {
    return <p className="text-sm text-slate-400">Measuring how the team plays together</p>
  }
  if (report.rounds.length === 0) {
    return (
      <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        No round to measure how the team plays together. Reprocess its demos if they were added before rounds were recorded.
      </p>
    )
  }

  const show: ShowRounds = (title, rounds) => setShown({ title, rounds })
  const byId = new Map(report.measures.map((measure) => [measure.id, measure]))
  const pick = (ids: TeamMeasure['id'][]) => ids.flatMap((id) => byId.get(id) ?? [])

  return (
    <>
      <Card
        title="Playing together"
        note={`Last ${report.matches} ${report.matches === 1 ? 'match' : 'matches'}, ${formatRounds(report.rounds.length)}. Compared with what teams usually get, measured on real matches.`}
      >
        <div className="grid gap-4 p-4 sm:grid-cols-2">
          {[
            { title: 'Strengths', measures: pick(report.strengths), good: true },
            { title: 'To work on', measures: pick(report.weaknesses), good: false },
          ].map(({ title, measures, good }) => (
            <div key={title} className="space-y-2">
              <h3 className="text-sm font-medium text-slate-900">{title}</h3>
              {measures.length === 0 && <p className="text-sm text-slate-500">Nothing yet. Each measure takes at least {report.minSample} rounds.</p>}
              <ul className="space-y-2">
                {measures.map((measure) => (
                  <Highlight key={measure.id} measure={measure} good={good} onShow={show} />
                ))}
              </ul>
            </div>
          ))}
        </div>
        <details className="border-t border-slate-200">
          <summary className="cursor-pointer px-4 py-3 text-sm text-slate-600">Every measure</summary>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-slate-600">
              <thead className="border-y border-slate-200 text-slate-500">
                <tr>
                  {['Measure', 'Team', 'Usual', 'Rounds'].map((heading) => (
                    <th key={heading} className="px-4 py-2 font-medium">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.measures.map((measure) => {
                  const { label, help, good, bad } = MEASURES[measure.id]
                  return (
                    <tr key={measure.id}>
                      <td className="px-4 py-2">
                        <span className="text-slate-900">{label}</span> <span className="block text-xs text-slate-500">{help}</span>
                      </td>
                      <td className="px-4 py-2 whitespace-nowrap">
                        {measure.of >= report.minSample && <span className="font-medium text-slate-900">{percentOf(measure)}% </span>}({measure.count} of{' '}
                        {measure.of})
                      </td>
                      <td className="px-4 py-2">{measure.usual}%</td>
                      <td className="space-x-3 px-4 py-2 whitespace-nowrap">
                        {measure.good.length > 0 && (
                          <button type="button" className={LINK} onClick={() => show(good, measure.good)}>
                            Good ({measure.good.length})
                          </button>
                        )}
                        {measure.bad.length > 0 && (
                          <button type="button" className={LINK} onClick={() => show(bad, measure.bad)}>
                            Bad ({measure.bad.length})
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="flex flex-wrap gap-x-6 gap-y-1 border-t border-slate-100 px-4 py-3 text-sm text-slate-600">
            <span>
              Time to trade: <TimingFigure timing={report.tradeDelay} title="Traded deaths" onShow={show} format={(seconds) => `${seconds.toFixed(1)} s`} />
            </span>
            <span>
              Closest teammate at a death: <TimingFigure timing={report.distance} title="Deaths" onShow={show} format={(metres) => `${Math.round(metres)} m`} />
            </span>
          </p>
        </details>
      </Card>

      <Card title="Results" note="Rounds won by map and side, then by strat of the book when it is recognised.">
        <Results title="Maps" results={report.maps} onShow={show} />
        {report.strats.length > 0 && <Results title="Strats" results={report.strats} onShow={show} />}
      </Card>

      {shown && <RoundsDialog title={shown.title} rounds={shown.rounds.map((position) => report.rounds[position])} onClose={() => setShown(null)} />}
    </>
  )
}
