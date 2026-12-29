import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { fetchReplay, fetchRoundReplay } from '../api/replays'
import { OverlayRadar } from '../components/OverlayRadar'
import type { PlayerMark } from '../components/OverlayRadar'
import { PageError } from '../components/PageState'
import { SpeedPicker } from '../components/SpeedPicker'
import { withAuth } from '../hoc/withAuth'
import { READABLE_ROUNDS, overlayAt, overlayGroups, overlayPlayers, parseOverlay } from '../lib/overlay'
import type { OverlaidRound } from '../lib/overlay'
import { useMapView } from '../lib/radarCanvas'
import { replayPath } from '../lib/replay'
import { SIDE_LABELS, formatClock, formatMapName, formatRounds } from '../lib/rounds'
import { JUMP_SECONDS, usePlayback } from '../lib/usePlayback'
import { getLocale, tr } from '../lib/i18n'

/** Told apart on the dark radars. The number in each dot does the rest. */
const PLAYER_COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263']
const OTHER_MARK: PlayerMark = { color: '#94a3b8', label: '+' }

/** Rounds asked for at the same time. */
const DOWNLOADS = 6

/** Many rounds played at the same time on one map. */
function OverlayPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const wanted = searchParams.get('rounds') ?? ''
  const [rounds, setRounds] = useState<OverlaidRound[]>([])
  const [progress, setProgress] = useState({ done: 0, failed: 0 })
  const [groupKey, setGroupKey] = useState('')
  const [chosenDensity, setChosenDensity] = useState<boolean | null>(null)
  const [withGrenades, setWithGrenades] = useState(true)
  const [hidden, setHidden] = useState<string[]>([])
  const [highlighted, setHighlighted] = useState<string | null>(null)

  const asked = useMemo(() => parseOverlay(wanted), [wanted])

  useEffect(() => {
    let cancelled = false
    setRounds([])
    setProgress({ done: 0, failed: 0 })
    const demos = new Map<string, ReturnType<typeof fetchReplay>>()
    const queue = [...asked]
    async function download() {
      for (let next = queue.shift(); next && !cancelled; next = queue.shift()) {
        const { demoId, round, side } = next
        try {
          const loading = demos.get(demoId) ?? fetchReplay(demoId)
          demos.set(demoId, loading)
          const [demo, replay] = await Promise.all([loading, fetchRoundReplay(demoId, round)])
          if (!cancelled) {
            setRounds((current) => [...current, { demoId, round, side, demo, replay, key: `${demoId}.${round}` }])
            setProgress(({ done, failed }) => ({ done: done + 1, failed }))
          }
        } catch {
          // An old demo has no replay. The others are still worth showing.
          if (!cancelled) {
            setProgress(({ done, failed }) => ({ done: done + 1, failed: failed + 1 }))
          }
        }
      }
    }
    for (let slot = 0; slot < DOWNLOADS; slot++) {
      void download()
    }
    return () => {
      cancelled = true
    }
  }, [asked])

  const loaded = progress.done === asked.length
  const groups = useMemo(() => overlayGroups(rounds), [rounds])
  const group = groups.find((item) => item.key === groupKey) ?? groups[0]
  const shown = useMemo(
    () => (group ? [...group.rounds].sort((a, b) => b.demo.playedAt.localeCompare(a.demo.playedAt) || a.round - b.round) : []),
    [group],
  )
  const view = useMapView(shown[0]?.demo)
  const players = useMemo(() => overlayPlayers(shown), [shown])
  const marks = useMemo(
    () => Object.fromEntries(players.map(({ steamid }, index) => [steamid, index < PLAYER_COLORS.length ? { color: PLAYER_COLORS[index], label: String(index + 1) } : OTHER_MARK])),
    [players],
  )
  const names = useMemo(() => Object.fromEntries(players.map(({ steamid, name }) => [steamid, name])), [players])

  const end = Math.max(0, ...shown.map((round) => round.replay.endSeconds))
  const start = Number(searchParams.get('t')) || 0
  const { seconds, playing, speed, setSpeed, seek, togglePlay } = usePlayback(end, start)
  const state = useMemo(() => overlayAt(shown, seconds), [shown, seconds])
  const points = useMemo(() => state.points.filter((point) => !hidden.includes(point.steamid)), [state, hidden])
  const density = chosenDensity ?? shown.length > READABLE_ROUNDS

  if (asked.length === 0) {
    return <PageError message={tr('This address names no round.')} />
  }

  const under = shown.filter((round) => seconds <= round.replay.endSeconds).length

  return (
    <div className="min-h-screen p-4 sm:p-6">
      <div className="mx-auto max-w-6xl space-y-3">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1>{searchParams.get('title') || tr('Rounds together')}</h1>
            <p className="text-sm text-muted">
              {group && `${tr('{map}, {side} side, {rounds} at the same time.', { map: formatMapName(group.mapName), side: SIDE_LABELS[group.side], rounds: formatRounds(shown.length) })} `}{tr('Click a player to watch that round.')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {groups.length > 1 && (
              <select aria-label={tr('Map and side')} value={group.key} onChange={(event) => setGroupKey(event.target.value)} className="field">
                {groups.map((item) => (
                  <option key={item.key} value={item.key}>
                    {formatMapName(item.mapName)}, {SIDE_LABELS[item.side]} ({item.rounds.length})
                  </option>
                ))}
              </select>
            )}
            <span role="group" aria-label={tr('View')} className="flex overflow-hidden rounded border border-line-strong text-sm">
              {[
                { label: tr('Players'), value: false },
                { label: tr('Density'), value: true },
              ].map((option) => (
                <button
                  key={option.label}
                  type="button"
                  aria-pressed={option.value === density}
                  onClick={() => setChosenDensity(option.value)}
                  className={`px-3 py-1.5 ${option.value === density ? 'bg-accent text-on-accent' : 'bg-surface text-body'}`}
                >
                  {option.label}
                </button>
              ))}
            </span>
            <label className="flex items-center gap-1.5 text-sm text-body">
              <input type="checkbox" checked={withGrenades} onChange={(event) => setWithGrenades(event.target.checked)} />
              {tr('Grenades')}
            </label>
          </div>
        </header>

        {!loaded && (
          <p role="status" className="text-sm text-muted">
            {tr('Loading the rounds, {done} of {count}', { done: progress.done, count: asked.length })}
          </p>
        )}
        {loaded && progress.failed > 0 && (
          <p className="rounded-lg border border-warn-line bg-warn-soft px-4 py-2 text-sm text-warn">
            {tr('{rounds} could not be shown. Reprocess the demos added before replays existed from the', { rounds: formatRounds(progress.failed) })}{' '}
            <Link to="/demos" className="underline">
              {tr('demos page')}
            </Link>
            .
          </p>
        )}

        {view && (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
            <div className="space-y-3">
              <div className={view.levels.length > 1 ? 'grid gap-2 sm:grid-cols-2' : 'mx-auto max-w-[70vh]'}>
                {view.levels.map((level) => (
                  <figure key={level.name}>
                    <OverlayRadar
                      points={points}
                      grenades={withGrenades ? state.grenades : []}
                      view={view}
                      level={level}
                      marks={marks}
                      names={names}
                      density={density}
                      seconds={seconds}
                      highlighted={highlighted}
                      onHover={(point) => setHighlighted(point?.round.key ?? null)}
                      onOpen={({ round }) => navigate(replayPath(round.demoId, round.round, seconds))}
                    />
                    {level.name && <figcaption className="text-center text-xs text-muted">{level.name}</figcaption>}
                  </figure>
                ))}
              </div>

              <div className="space-y-2 card p-3">
                <input
                  type="range"
                  aria-label={tr('Time in the rounds')}
                  aria-valuetext={formatClock(seconds)}
                  min={0}
                  max={end}
                  step={0.1}
                  value={Math.min(seconds, end)}
                  onChange={(event) => seek(Number(event.target.value))}
                  className="w-full accent-accent"
                />
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" onClick={togglePlay} className="btn btn-primary w-20">
                    {playing ? tr('Pause') : tr('Play')}
                  </button>
                  <span className="w-24 text-center text-sm tabular-nums text-ink">
                    {formatClock(seconds)} / {formatClock(end)}
                  </span>
                  <SpeedPicker speed={speed} onChange={setSpeed} />
                  <span className="text-sm text-muted">
                    {tr('{under} of {rounds} still going', { under, rounds: formatRounds(shown.length) })}
                  </span>
                </div>
                <p className="text-xs text-muted">{tr('Space plays and pauses, the arrows move by {JUMP_SECONDS} seconds.', { JUMP_SECONDS })}</p>
              </div>
            </div>

            <aside className="space-y-3">
              <section className="card py-2">
                <h2 className="px-3 pb-1 text-xs font-semibold text-muted">{tr('Players, click to hide')}</h2>
                {players.map(({ steamid, name, rounds: played }) => {
                  const off = hidden.includes(steamid)
                  return (
                    <button
                      key={steamid}
                      type="button"
                      aria-pressed={!off}
                      onClick={() => setHidden((current) => (off ? current.filter((id) => id !== steamid) : [...current, steamid]))}
                      className={`flex w-full items-center gap-2 px-3 py-1 text-left text-sm hover:bg-sunken ${off ? 'opacity-40' : ''}`}
                    >
                      <span
                        aria-hidden
                        className="flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-[#0b1220]"
                        style={{ backgroundColor: marks[steamid].color }}
                      >
                        {marks[steamid].label}
                      </span>
                      <span className={`min-w-0 flex-1 truncate text-ink ${off ? 'line-through' : ''}`}>{name}</span>
                      <span className="text-xs text-muted">{formatRounds(played)}</span>
                    </button>
                  )
                })}
              </section>
              <section className="card py-2">
                <h2 className="px-3 pb-1 text-xs font-semibold text-muted">{tr('Rounds, watch one from {time}', { time: formatClock(seconds) })}</h2>
                <ul className="max-h-80 overflow-y-auto text-sm">
                  {shown.map((round) => {
                    const won = round.demo.rounds.find((item) => item.round === round.round)?.winner === round.side
                    return (
                      <li key={round.key}>
                        <Link
                          to={replayPath(round.demoId, round.round, seconds)}
                          onPointerEnter={() => setHighlighted(round.key)}
                          onPointerLeave={() => setHighlighted(null)}
                          onFocus={() => setHighlighted(round.key)}
                          onBlur={() => setHighlighted(null)}
                          className={`flex justify-between gap-2 px-3 py-1 hover:bg-sunken ${highlighted === round.key ? 'bg-sunken' : ''}`}
                        >
                          <span className="text-body">
                            {tr('{date}, round {round}', { date: new Date(round.demo.playedAt).toLocaleDateString(getLocale()), round: round.round })}
                          </span>
                          <span className={won ? 'text-good' : 'text-bad'}>{won ? tr('Won') : tr('Lost')}</span>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </section>
            </aside>
          </div>
        )}
      </div>
    </div>
  )
}

const ProtectedOverlayPage = withAuth(OverlayPage)

export default ProtectedOverlayPage
