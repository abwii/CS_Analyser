import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { confirmStrat, fetchRecognition, fetchStratBook } from '../api/strats'
import { checkpointAt, describeReason } from '../lib/recognition'
import { formatClock } from '../lib/rounds'
import type { DemoReview, Recognition, Strat } from '../types'
import { percent, tr } from '../lib/i18n'

const NONE = 'none'

interface StratPanelProps {
  demoId: string
  mapName: string
  /** Where the replay stands. */
  round: number
  seconds: number
  /** Length of the round, in seconds. */
  end: number
  /** Book of a team that played the demo. */
  book: DemoReview['books'][number]
}

/** Names the strat a team is playing, as far as it can be told at this point of the round. */
export function StratPanel({ demoId, mapName, round, seconds, end, book }: StratPanelProps) {
  const { teamId } = book
  const [loaded, setLoaded] = useState<{ recognition: Recognition; strats: Strat[] } | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(
    () =>
      Promise.all([fetchRecognition(teamId, demoId), fetchStratBook(teamId)]).then(([recognition, { strats }]) => {
        setLoaded({ recognition, strats })
        setError(null)
      }),
    [teamId, demoId],
  )

  const fail = (err: unknown) => setError(err instanceof Error ? err.message : tr('failed to recognise the strat'))
  useEffect(() => {
    load().catch(fail)
  }, [load])

  const names = useMemo(() => Object.fromEntries(loaded?.strats.map((strat) => [strat.id, strat.name]) ?? []), [loaded])
  const recognised = loaded?.recognition.rounds.find((candidate) => candidate.round === round)
  const checkpoint = recognised && checkpointAt(recognised, seconds, end)
  const choices = loaded?.strats.filter((strat) => strat.mapName === mapName && strat.side === recognised?.side) ?? []

  function confirm(stratId: string) {
    confirmStrat(teamId, { demoId, round, stratId }).then(load).catch(fail)
  }

  const correction = book.canManage && choices.length > 0 && (
    <select
      aria-label={tr('Say which strat it is')}
      value={recognised?.confirmed ?? ''}
      onChange={(event) => confirm(event.target.value)}
      className="w-full field"
    >
      <option value="">{recognised?.confirmed ? tr('Take it back') : tr('It is...')}</option>
      {choices.map((strat) => (
        <option key={strat.id} value={strat.id}>
          {strat.name}
        </option>
      ))}
      <option value={NONE}>{tr('None of the book')}</option>
    </select>
  )

  return (
    <section className="space-y-2 card px-3 py-2 text-xs text-body">
      <h2 className="font-semibold text-muted">{tr('Strat of {teamName}', { teamName: book.teamName })}</h2>
      {error && <p className="text-bad">{error}</p>}
      {loaded && choices.length === 0 && (
        <p>
          {tr('Nothing in')}{' '}
          <Link to={`/teams/${teamId}/strats?map=${mapName}`} className="underline">
            {tr('their book')}
          </Link>{' '}
          {tr('for this map and side yet.')}
        </p>
      )}
      {recognised && choices.length > 0 && (
        <>
          {recognised.confirmed ? (
            <p>
              <span className="text-sm font-medium text-ink">
                {recognised.confirmed === NONE ? tr('None of the book') : names[recognised.confirmed]}
              </span>
              {tr(', said your team')}
            </p>
          ) : !checkpoint ? (
            <p>{tr('Too early to tell. A first idea comes at 0:10.')}</p>
          ) : (
            <>
              <p>
                <span className="text-sm font-medium text-ink">{checkpoint.stratId ? names[checkpoint.stratId] : tr('Unknown strat')}</span>{tr(', after {time}', { time: formatClock(Math.min(checkpoint.seconds, end)) })}
              </p>
              <ol className="space-y-1">
                {checkpoint.guesses.map((guess) => (
                  <li key={guess.stratId} className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate">{names[guess.stratId]}</span>
                    <span className="h-1.5 w-12 rounded bg-line" aria-hidden>
                      <span className="block h-1.5 rounded bg-ink" style={{ width: `${guess.confidence * 100}%` }} />
                    </span>
                    <span className="w-10 text-right tabular-nums">{percent(guess.confidence * 100)}</span>
                    {book.canManage && (
                      <button type="button" onClick={() => confirm(guess.stratId)} className="underline" title={tr('Remember that this round is this strat')}>
                        {tr('Yes')}
                      </button>
                    )}
                  </li>
                ))}
              </ol>
              {checkpoint.guesses[0]?.confidence > 0 && checkpoint.guesses[0].reasons.length > 0 && (
                <details>
                  <summary className="cursor-pointer text-muted">{tr('Why {team}', { team: names[checkpoint.guesses[0].stratId] })}</summary>
                  <ul className="list-inside list-disc">
                    {checkpoint.guesses[0].reasons.map((reason, index) => (
                      <li key={index}>{describeReason(reason)}</li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          )}
          {correction}
        </>
      )}
    </section>
  )
}
