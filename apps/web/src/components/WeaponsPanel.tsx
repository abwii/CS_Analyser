import { useEffect, useState } from 'react'
import { FewMatches } from './FewMatches'
import { fetchPlayerWeapons } from '../api/players'
import { describeWeapons, DISTANCE_LABELS, duelsOf, formatShare, GROUP_LABELS, shareOf } from '../lib/weaponReport'
import { weaponLabel } from '../lib/weapons'
import type { WeaponComparison, WeaponGroupId, WeaponLine, WeaponReport, WeaponTally } from '../types'
import { MatchTypeFilter } from './MatchTypeFilter'
import { RoundsDialog } from './RoundsDialog'
import { tr } from '../lib/i18n'

const PERIODS = [5, 10, 20]

function DuelShare({ tally, minSample }: { tally: WeaponTally; minSample: number }) {
  const of = duelsOf(tally)
  if (of === 0) {
    return <span className="text-muted">{tr('None')}</span>
  }
  const share = shareOf(tally.won, of, minSample)
  return (
    <div className="flex items-center gap-2">
      <span className={`w-14 shrink-0 whitespace-nowrap tabular-nums ${share === null ? 'text-warn' : 'font-medium text-ink'}`}>{formatShare(tally.won, of, minSample)}</span>
      {of > 1 && (
        <>
          <span aria-hidden="true" className="relative h-1.5 w-20 shrink-0 overflow-hidden rounded bg-line">
            <span className={`absolute inset-y-0 left-0 rounded bg-accent ${share === null ? 'opacity-40' : ''}`} style={{ width: `${(100 * tally.won) / of}%` }} />
          </span>
          <span className="whitespace-nowrap text-xs text-muted tabular-nums">{tr('of {of}', { of })}</span>
        </>
      )}
    </div>
  )
}

interface ComparisonProps {
  tally: WeaponTally
  verdict: WeaponComparison
  minSample: number
  better: string
  worse: string
}

function Comparison({ tally, verdict, minSample, better, worse }: ComparisonProps) {
  const of = duelsOf(tally)
  if (of === 0) {
    return <span className="text-muted">{tr('None')}</span>
  }
  return (
    <span className="whitespace-nowrap tabular-nums">
      {formatShare(tally.won, of, minSample)}
      {verdict && <span className={`ml-2 text-xs ${verdict === 'better' ? 'text-good' : 'text-bad'}`}>{verdict === 'better' ? `▲ ${better}` : `▼ ${worse}`}</span>}
    </span>
  )
}

interface LinesTableProps {
  heading: string
  lines: WeaponLine[]
  label: (id: string) => string
  report: WeaponReport
  onShow: (title: string, rounds: number[]) => void
}

function LinesTable({ heading, lines, label, report, onShow }: LinesTableProps) {
  const { minSample } = report
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm text-body">
        <thead className="border-b border-line text-muted">
          <tr>
            <th className="py-2 pr-4 font-medium">{heading}</th>
            <th className="py-2 pr-4 font-medium">{tr('Duels won')}</th>
            <th className="py-2 pr-4 font-medium">{tr('Teammates')}</th>
            <th className="py-2 pr-4 font-medium">{tr('Before')}</th>
            <th className="py-2 pr-4 font-medium">{tr('Kills')}</th>
            <th className="py-2 pr-4 font-medium">{tr('Headshots')}</th>
            <th className="py-2 font-medium">{tr('Lost duels')}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.id} className="border-b border-line last:border-0">
              <th scope="row" className="whitespace-nowrap py-2 pr-4 font-medium text-ink">
                {label(line.id)}
              </th>
              <td className="py-2 pr-4">
                <DuelShare tally={line.now} minSample={minSample} />
              </td>
              <td className="py-2 pr-4">
                <Comparison tally={line.mates} verdict={line.vsMates} minSample={minSample} better={tr('does better')} worse={tr('does worse')} />
              </td>
              <td className="py-2 pr-4">
                <Comparison tally={line.before} verdict={line.vsBefore} minSample={minSample} better={tr('better now')} worse={tr('worse now')} />
              </td>
              <td className="py-2 pr-4 tabular-nums">{line.now.kills}</td>
              <td className="whitespace-nowrap py-2 pr-4 tabular-nums">{line.now.kills === 0 ? '' : formatShare(line.now.headshots, line.now.kills, minSample)}</td>
              <td className="py-2">
                {line.lostRounds.length > 0 && (
                  <button type="button" onClick={() => onShow(tr('Lost duels: {id}', { id: label(line.id) }), line.lostRounds)} className="btn btn-sm">
                    {tr('Watch {lost}', { lost: line.now.lost })}
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** What a player wins and loses with each weapon. */
export function WeaponsPanel({ playerId }: { playerId: string }) {
  const [report, setReport] = useState<WeaponReport | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [types, setTypes] = useState('')
  const [latest, setLatest] = useState(10)
  const [chosen, setChosen] = useState<WeaponGroupId>('all')
  const [shown, setShown] = useState<{ title: string; rounds: number[] } | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchPlayerWeapons(playerId, latest, types)
      .then((data) => {
        if (!cancelled) {
          setReport(data)
          setError(null)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : tr('failed to load the weapons'))
        }
      })
    return () => {
      cancelled = true
    }
  }, [playerId, latest, types])

  const groups = report?.groups.filter((group) => group.id !== 'none') ?? []
  const group = groups.find((candidate) => candidate.id === chosen) ?? groups[0]
  const show = (title: string, rounds: number[]) => setShown({ title, rounds })

  return (
    <section className="card">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3">
        <div>
          <h2 className="block-title">{tr('Weapons')}</h2>
          <p className="text-xs text-muted">{tr('Every kill is a duel won with that weapon, every death a duel lost with the one in hand.')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select aria-label={tr('Period')} value={latest} onChange={(event) => setLatest(Number(event.target.value))} className="field">
            {PERIODS.map((count) => (
              <option key={count} value={count}>
                {tr('Last {count} matches', { count })}
              </option>
            ))}
          </select>
          <MatchTypeFilter value={types} onChange={setTypes} />
        </div>
      </div>

      {error && <p className="px-4 py-3 text-sm text-bad">{error}</p>}
      {!error && !report && <p className="px-4 py-3 text-sm text-muted">{tr('Loading the weapons')}</p>}
      {!error && report && !group && <p className="px-4 py-3 text-sm text-muted">{tr('No duel in these matches yet.')}</p>}

      {!error && report && group && (
        <div className="space-y-4 px-4 py-3">
          <FewMatches matches={report.matches} />
          <ul className="space-y-1 text-sm text-body">
            {describeWeapons(report).map((sentence) => (
              <li key={sentence}>{sentence}</li>
            ))}
          </ul>
          {report.duelMatches < report.matches && (
            <p className="rounded border border-warn-line bg-warn-soft px-3 py-2 text-xs text-warn">
              {tr(report.duelMatches === 0 ? 'None of these {matches} matches tells what each victim held. They only count for kills and headshots until their demo is processed again.' : 'Only {told} of these {matches} matches tell what each victim held. The others only count for kills and headshots until their demo is processed again.', { told: report.duelMatches, matches: report.matches })}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {groups.map((candidate) => (
              <button
                key={candidate.id}
                type="button"
                aria-pressed={candidate.id === group.id}
                onClick={() => setChosen(candidate.id)}
                className={`btn btn-sm ${candidate.id === group.id ? 'btn-primary' : ''}`}
              >
                {GROUP_LABELS[candidate.id]}
              </button>
            ))}
          </div>
          <LinesTable
            heading={tr('Weapon')}
            lines={group.weapons.length > 1 ? [group, ...group.weapons] : group.weapons}
            label={(id) => (id === group.id && group.weapons.length > 1 ? tr('{weapons} together', { weapons: GROUP_LABELS[group.id] }) : weaponLabel(id))}
            report={report}
            onShow={show}
          />
          <LinesTable heading={tr('Distance')} lines={group.distances} label={(id) => DISTANCE_LABELS[id]} report={report} onShow={show} />
          <p className="text-xs text-muted">
            {tr('Teammates played the same matches. Before is the {beforeMatches} matches just before these. Under {minSample} duels, a share is approximate (≈), and a gap is only pointed out when luck is an unlikely explanation.', { beforeMatches: report.beforeMatches, minSample: report.minSample })}
          </p>
        </div>
      )}

      {shown && report && <RoundsDialog title={shown.title} rounds={shown.rounds.map((position) => report.rounds[position])} onClose={() => setShown(null)} />}
    </section>
  )
}
