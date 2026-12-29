import { useState } from 'react'
import { useVetoSocket } from '../hooks/useVetoSocket'
import { formatMapName } from '../lib/rounds'
import { mapOutcome, mapsToPlay, outcomeText } from '../lib/veto'
import type { VetoActionType, VetoState } from '../types'
import { MapPhoto } from './MapPhoto'
import { PageLoading } from './PageState'
import { tr } from '../lib/i18n'

interface VetoBoardProps {
  wsUrl: string
  localTeam: string
}

/** A cross or a tick, so that a ban and a pick differ by more than their colour. */
function ActionMark({ action }: { action: VetoActionType }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className="h-[0.8em] w-[0.8em] shrink-0" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round">
      {action === 'ban' ? <path d="M3 3l10 10M13 3L3 13" /> : <path d="M2.5 8.5l4 4 7-9" />}
    </svg>
  )
}

function Moves({ state }: { state: VetoState }) {
  return (
    <ol aria-label={tr('Steps of the veto')} className="flex gap-1.5 overflow-x-auto pb-1">
      {state.moves.map((move, index) => {
        const done = state.history[index]
        const current = index === state.history.length
        const tone = move.action === 'ban' ? 'text-bad' : 'text-good'
        return (
          <li
            key={index}
            aria-current={current ? 'step' : undefined}
            className={`min-w-24 flex-1 rounded-md border px-2 py-1.5 text-xs ${current ? 'border-current bg-surface' : 'border-line'} ${tone}`}
          >
            <span className="flex items-center gap-1 font-semibold">
              <ActionMark action={move.action} />
              {move.action === 'ban' ? tr('Ban') : tr('Pick')}
            </span>
            <span className={`block truncate ${current ? 'text-ink' : 'text-muted'}`}>{move.team}</span>
            <span className="block truncate font-medium text-ink">{done ? formatMapName(done.map) : current ? tr('Now') : '\u00a0'}</span>
          </li>
        )
      })}
    </ol>
  )
}

function Turn({ state, localTeam, connected }: { state: VetoState; localTeam: string; connected: boolean }) {
  if (state.completed) {
    return (
      <div role="status" className="card p-5">
        <p className="font-display text-2xl font-semibold text-ink">{tr('Veto complete')}</p>
        <ol className="mt-3 grid gap-3 sm:grid-cols-3">
          {mapsToPlay(state).map((map) => (
            <li key={map} className="overflow-hidden rounded-lg border-2 border-good">
              <MapPhoto mapName={map} className="h-28 w-full" />
              <p className="px-3 pt-2 font-display text-xl font-semibold text-ink">{formatMapName(map)}</p>
              <p className="px-3 pb-2 text-sm text-body">{outcomeText(mapOutcome(state, map), state.format)}</p>
            </li>
          ))}
        </ol>
      </div>
    )
  }

  const mine = state.currentTurn === localTeam
  const ban = state.nextAction === 'ban'
  const tone = ban ? 'border-bad bg-bad-soft text-bad' : 'border-good bg-good-soft text-good'
  return (
    <div role="status" className={`rounded-lg border p-4 ${tone}`}>
      <p className="flex items-center gap-2 font-display text-3xl font-semibold">
        {state.nextAction && <ActionMark action={state.nextAction} />}
        {mine ? tr(ban ? 'Your turn: ban a map' : 'Your turn: pick a map') : tr(ban ? '{team} bans a map' : '{team} picks a map', { team: state.currentTurn })}
      </p>
      <p className="text-sm text-body">
        {!connected
          ? tr('Disconnected, trying again.')
          : !mine
            ? tr('Wait for their choice, it shows here at once.')
            : ban
              ? tr('The map you choose will not be played.')
              : tr('The map you choose will be played.')}
      </p>
    </div>
  )
}

export function VetoBoard({ wsUrl, localTeam }: VetoBoardProps) {
  const { state, error, connected, sendAction } = useVetoSocket(wsUrl)
  /** A choice is dropped once a move is made: it may have been a ban, and the next one a pick. */
  const [choice, setChoice] = useState<{ map: string; move: number } | null>(null)

  if (!state) {
    return error ? <p className="p-8 text-sm text-bad">{error}</p> : <PageLoading label={tr('Connecting to the veto')} />
  }

  const action = state.nextAction
  const canPlay = connected && !state.completed && state.currentTurn === localTeam && action !== undefined
  const move = state.history.length
  const selected = canPlay && choice?.move === move ? choice.map : null
  const verb = action === 'ban' ? tr('Ban') : tr('Pick')

  function confirm() {
    if (selected && action) {
      sendAction({ action, map: selected })
      setChoice(null)
    }
  }

  return (
    <div className="min-h-screen p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-5">
        <header>
          <h1>
            {tr('{teamA} vs {teamB}', { teamA: state.teamA, teamB: state.teamB })}
          </h1>
          <p className="text-sm text-muted">
            {tr('{format} map veto. You play for', { format: state.format })}{' '}<strong className="text-ink">{localTeam}</strong>.
          </p>
        </header>

        <Turn state={state} localTeam={localTeam} connected={connected} />
        <Moves state={state} />
        {error && <p className="text-sm text-bad">{error}</p>}

        <div className={`rounded-xl p-3 ${canPlay ? (action === 'ban' ? 'veto-halo-ban' : 'veto-halo-pick') : ''}`}>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {state.maps.map((map) => {
              const outcome = mapOutcome(state, map)
              const banned = outcome.kind === 'banned'
              const played = outcome.kind === 'picked' || outcome.kind === 'decider'
              const ring =
                selected === map
                  ? action === 'ban'
                    ? 'border-bad ring-2 ring-bad'
                    : 'border-good ring-2 ring-good'
                  : played
                    ? 'border-good'
                    : 'border-line'
              return (
                <li key={map}>
                  <button
                    type="button"
                    disabled={!canPlay || outcome.kind !== 'open'}
                    aria-pressed={selected === map}
                    onClick={() => setChoice(selected === map ? null : { map, move })}
                    className={`block w-full overflow-hidden rounded-lg border-2 bg-surface text-left transition-transform enabled:hover:-translate-y-0.5 disabled:cursor-default ${ring}`}
                  >
                    <span className="relative block bg-radar">
                      <MapPhoto mapName={map} className={`h-24 w-full sm:h-28 ${banned ? 'opacity-35 grayscale' : ''}`} />
                      {banned && (
                        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden className="absolute inset-0 h-full w-full text-bad">
                          <path d="M0 0L100 100M100 0L0 100" stroke="currentColor" strokeWidth={3} vectorEffect="non-scaling-stroke" />
                        </svg>
                      )}
                    </span>
                    <span className={`block px-3 pt-2 font-display text-lg leading-tight font-semibold ${banned ? 'text-muted line-through' : 'text-ink'}`}>
                      {formatMapName(map)}
                    </span>
                    <span className={`block min-h-6 truncate px-3 pb-2 text-xs ${banned ? 'text-bad' : 'text-good'}`}>{outcomeText(outcome, state.format)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </div>

        {selected && (
          <div className="card sticky bottom-3 flex flex-wrap items-center justify-between gap-3 p-3 shadow-lg">
            <p className="text-sm text-body">
              {verb} <strong className="text-ink">{formatMapName(selected)}</strong>{tr('? This cannot be undone.')}
            </p>
            <p className="flex gap-2">
              <button type="button" onClick={() => setChoice(null)} className="btn">
                {tr('Choose another')}
              </button>
              <button
                type="button"
                onClick={confirm}
                className={`btn border-transparent text-surface ${action === 'ban' ? 'bg-bad enabled:hover:bg-bad/85' : 'bg-good enabled:hover:bg-good/85'}`}
              >
                {verb} {formatMapName(selected)}
              </button>
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
