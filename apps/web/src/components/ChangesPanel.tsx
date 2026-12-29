import { useEffect, useState } from 'react'
import { fetchChanges } from '../api/teams'
import { comparisonSeconds, describeComparison, isMoreOften } from '../lib/comparisons'
import { formatMapName } from '../lib/rounds'
import type { MapChanges, MatchComparison, RoundReference } from '../types'
import { ShareFigure } from './RoundFigure'
import { RoundsDialog } from './RoundsDialog'
import { getLocale, tr } from '../lib/i18n'

/** Matches on a map from which two periods can be compared. */
const WANTED_MATCHES = 7

interface ChangesPanelProps {
  teamId: string
  query: string
  /** Every map when absent. */
  mapName?: string
}

function Change({ change, onShow }: { change: MatchComparison; onShow: (title: string, rounds: number[], seconds?: number) => void }) {
  const title = describeComparison(change)
  const more = isMoreOften(change)
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 text-body">
      <span className="min-w-56 flex-1 text-ink">{title}</span>
      <span className="rounded bg-accent-soft px-2 py-0.5 text-xs font-medium text-ink">{more ? tr('↑ More often') : tr('↓ Less often')}</span>
      <span>
        <ShareFigure share={change.expected} title={tr('{title}, before', { title })} seconds={comparisonSeconds(change)} onShow={onShow} />
        <span aria-hidden className="mx-2 text-muted">
          →
        </span>
        <span className="sr-only">{tr(', now')}{' '}</span>
        <ShareFigure share={change.played} title={tr('{title}, last matches', { title })} seconds={comparisonSeconds(change)} onShow={onShow} />
      </span>
    </li>
  )
}

/** What a team does differently in its last matches. Silent on what luck could explain. */
export function ChangesPanel({ teamId, query, mapName }: ChangesPanelProps) {
  const [maps, setMaps] = useState<MapChanges[] | null>(null)
  const [shown, setShown] = useState<{ title: string; rounds: RoundReference[]; seconds?: number } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchChanges(teamId, query, mapName).then(
      (data) => {
        if (!cancelled) {
          setMaps(data)
          setError(null)
        }
      },
      (err: unknown) => !cancelled && setError(err instanceof Error ? err.message : tr('failed to compare the matches')),
    )
    return () => {
      cancelled = true
    }
  }, [teamId, query, mapName])

  if (!maps || maps.length === 0) {
    return error && <p className="text-sm text-bad">{error}</p>
  }

  const compared = maps.filter((map) => map.nowMatches > 0)
  const changed = compared.filter((map) => map.changes.length > 0)
  const short = maps.filter((map) => map.nowMatches === 0)

  return (
    <section className="card text-sm">
      <div className="border-b border-line px-4 py-3">
        <h2 className="block-title">{tr('What changed lately')}</h2>
        <p className="text-xs text-muted">{tr('The last matches on a map against those before. Only what luck would rarely explain is listed.')}</p>
      </div>
      {changed.map((map) => (
        <div key={map.mapName} className="border-b border-line last:border-0">
          <p className="bg-sunken px-4 py-1.5 text-xs text-muted">
            <strong className="font-medium text-ink">{formatMapName(map.mapName)}</strong>{map.since ? tr(', last {nowMatches} matches, since {date}, against the {beforeMatches} before', { nowMatches: map.nowMatches, date: new Date(map.since).toLocaleDateString(getLocale()), beforeMatches: map.beforeMatches }) : tr(', last {nowMatches} matches, against the {beforeMatches} before', { nowMatches: map.nowMatches, beforeMatches: map.beforeMatches })}
          </p>
          <ul className="divide-y divide-line">
            {map.changes.map((change) => (
              <Change
                key={describeComparison(change)}
                change={change}
                onShow={(title, rounds, seconds) => setShown({ title, rounds: rounds.map((index) => map.rounds[index]), seconds })}
              />
            ))}
          </ul>
        </div>
      ))}
      {compared.length > changed.length && (
        <p className="px-4 py-3 text-body">
          {tr('No clear change on {list}.', { list: compared
            .filter((map) => map.changes.length === 0)
            .map((map) => formatMapName(map.mapName))
            .join(', ') })}
        </p>
      )}
      {short.length > 0 && (
        <p className="px-4 py-3 text-xs text-muted">
          {tr('Too few matches to compare on {list}: it takes {WANTED_MATCHES} on the same map.', { list: short.map((map) => `${formatMapName(map.mapName)} (${map.beforeMatches})`).join(', '), WANTED_MATCHES })}
        </p>
      )}
      {shown && <RoundsDialog title={shown.title} rounds={shown.rounds} seconds={shown.seconds} onClose={() => setShown(null)} />}
    </section>
  )
}
