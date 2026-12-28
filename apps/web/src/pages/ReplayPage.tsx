import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { fetchReplay, fetchRoundReplay } from '../api/replays'
import { fetchDemoReview, fetchNotes } from '../api/review'
import { KeyMoments } from '../components/KeyMoments'
import { ReplayRadar } from '../components/ReplayRadar'
import { SaveStrat } from '../components/SaveStrat'
import { ReviewNotes } from '../components/ReviewNotes'
import type { NoteDraft } from '../components/ReviewNotes'
import { StratPanel } from '../components/StratPanel'
import { withAuth } from '../hoc/withAuth'
import { MATCH_TYPE_LABELS } from '../lib/matchTypes'
import { replayPath, roundStateAt } from '../lib/replay'
import type { PlayerState, RoundReplay } from '../lib/replay'
import { SIDE_LABELS, formatClock, formatMapName } from '../lib/rounds'
import { describeMoment } from '../lib/review'
import type { DemoReplay, DemoReview, KeyMoment, Point2D, ReviewNote, ReviewShape, Side } from '../types'

const SPEEDS = [0.5, 1, 2, 4]
const JUMP_SECONDS = 5
/** Shown before a kill picked in the list, to see how it came about. */
const LEAD_SECONDS = 4
/** How far from its instant a note still shows its drawing. */
const NOTE_SECONDS = 2
/** Shorter than this, in game units, a shape is a mere click. */
const MIN_SHAPE_LENGTH = 40

const SIDE_TEXT: Record<Side, string> = { t: 'text-amber-700', ct: 'text-sky-700' }
const SIDE_FILL: Record<Side, string> = { t: 'bg-amber-500', ct: 'bg-sky-400' }

const BUTTON = 'rounded border border-slate-300 bg-white px-3 py-1 text-sm text-slate-700 disabled:opacity-40'

function PlayerRow({ player, name, highlighted, onSelect }: { player: PlayerState; name: string; highlighted: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={highlighted}
      className={`block w-full px-3 py-1 text-left ${highlighted ? 'bg-slate-100' : ''} ${player.alive ? '' : 'opacity-40'}`}
    >
      <span className="flex justify-between gap-2 text-xs">
        <span className="truncate font-medium text-slate-800">{name}</span>
        <span className="whitespace-nowrap text-slate-500">{player.alive ? `${player.weapon} ${player.health}` : 'Dead'}</span>
      </span>
      <span className="mt-0.5 block h-1 rounded bg-slate-200">
        <span className={`block h-1 rounded ${SIDE_FILL[player.side]}`} style={{ width: `${player.health}%` }} />
      </span>
    </button>
  )
}

function ReplayPage() {
  const { demoId = '' } = useParams<{ demoId: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const [replay, setReplay] = useState<DemoReplay | null>(null)
  const [loadedRound, setLoadedRound] = useState<RoundReplay | null>(null)
  const [seconds, setSeconds] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [highlighted, setHighlighted] = useState<string>()
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [review, setReview] = useState<DemoReview | null>(null)
  const [notes, setNotes] = useState<ReviewNote[]>([])
  const [draft, setDraft] = useState<NoteDraft | null>(null)
  const [tool, setTool] = useState<ReviewShape['kind'] | null>(null)
  const [drawing, setDrawing] = useState<ReviewShape | null>(null)
  const loaded = useRef(new Map<string, Promise<RoundReplay>>())

  const number = Number(searchParams.get('round')) || (replay?.rounds[0]?.round ?? 0)
  const linkedSeconds = Number(searchParams.get('t')) || 0

  const loadRound = useCallback(
    (wanted: number) => {
      const key = `${demoId}/${wanted}`
      const known = loaded.current.get(key) ?? fetchRoundReplay(demoId, wanted)
      loaded.current.set(key, known)
      known.catch(() => loaded.current.delete(key))
      return known
    },
    [demoId],
  )

  const fail = (err: unknown) => setError(err instanceof Error ? err.message : 'failed to load the replay')

  useEffect(() => {
    let cancelled = false
    fetchReplay(demoId)
      .then((data) => !cancelled && setReplay(data))
      .catch((err: unknown) => !cancelled && fail(err))
    return () => {
      cancelled = true
    }
  }, [demoId])

  const loadNotes = useCallback(() => {
    fetchNotes(demoId).then(setNotes, fail)
  }, [demoId])

  useEffect(() => {
    let cancelled = false
    loadNotes()
    fetchDemoReview(demoId)
      .then((data) => !cancelled && setReview(data))
      .catch((err: unknown) => !cancelled && fail(err))
    return () => {
      cancelled = true
    }
  }, [demoId, loadNotes])

  useEffect(() => {
    if (!replay?.available || !number) {
      return
    }
    let cancelled = false
    loadRound(number)
      .then((data) => {
        if (cancelled) {
          return
        }
        setLoadedRound(data)
        setError(null)
        // The next one starts at once.
        if (replay.rounds.some((other) => other.round === number + 1)) {
          loadRound(number + 1).catch(() => undefined)
        }
      })
      .catch((err: unknown) => !cancelled && fail(err))
    return () => {
      cancelled = true
    }
  }, [replay, number, loadRound])

  // The address names an instant: follow it, whether it came from a link or from here.
  useEffect(() => {
    setSeconds(linkedSeconds)
  }, [number, linkedSeconds])

  const round = loadedRound?.round === number ? loadedRound : null
  const end = round?.endSeconds ?? 0

  // A link can point after the end.
  useEffect(() => {
    if (round) {
      setSeconds((current) => Math.min(current, end))
    }
  }, [round, end])

  useEffect(() => {
    if (!playing || !round) {
      return
    }
    let previous = performance.now()
    let request = requestAnimationFrame(function step(now) {
      const elapsed = ((now - previous) / 1000) * speed
      previous = now
      setSeconds((current) => Math.min(current + elapsed, end))
      request = requestAnimationFrame(step)
    })
    return () => cancelAnimationFrame(request)
  }, [playing, round, speed, end])

  useEffect(() => {
    if (playing && round && seconds >= end) {
      setPlaying(false)
    }
  }, [playing, round, seconds, end])

  const seek = useCallback((to: number) => setSeconds(Math.min(Math.max(to, 0), end)), [end])

  const togglePlay = useCallback(() => {
    if (!playing && seconds >= end) {
      setSeconds(0)
    }
    setPlaying(!playing)
  }, [playing, seconds, end])

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement
      // The time bar moves with the arrows by itself, and a button is pressed with the space bar.
      if (['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes(target.tagName)) {
        return
      }
      if (event.key === ' ') {
        event.preventDefault()
        togglePlay()
      } else if (event.key === 'ArrowLeft') {
        seek(seconds - JUMP_SECONDS)
      } else if (event.key === 'ArrowRight') {
        seek(seconds + JUMP_SECONDS)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [togglePlay, seek, seconds])

  const state = useMemo(() => (round ? roundStateAt(round, seconds) : null), [round, seconds])
  const names = useMemo(() => Object.fromEntries(replay?.players.map((player) => [player.steamid, player.name]) ?? []), [replay])

  const bounds = useMemo(() => {
    if (!replay) {
      return null
    }
    if (replay.map.bounds) {
      return replay.map.bounds
    }
    // Unknown map: a square around where players walked.
    const xs = replay.ground.map(([x]) => x)
    const ys = replay.ground.map(([, y]) => y)
    const [minX, minY] = [Math.min(...xs) - 200, Math.min(...ys) - 200]
    const side = Math.max(Math.max(...xs) - minX, Math.max(...ys) - minY) + 200
    return { minX, maxX: minX + side, minY, maxY: minY + side }
  }, [replay])

  const levels = useMemo(() => {
    const lower = replay?.map.lower
    if (!replay || !lower) {
      return [{ name: '', imageUrl: replay?.map.imageUrl ?? '', isOnLevel: () => true, isLower: false }]
    }
    return [
      { name: 'Upper level', imageUrl: replay.map.imageUrl, isOnLevel: (z: number) => z >= lower.belowZ, isLower: false },
      { name: 'Lower level', imageUrl: lower.imageUrl, isOnLevel: (z: number) => z < lower.belowZ, isLower: true },
    ]
  }, [replay])

  // The drawing under way, or else those of the notes left around this instant.
  const shapes = useMemo(() => {
    if (draft) {
      return drawing ? [...draft.shapes, drawing] : draft.shapes
    }
    return notes.filter((note) => note.round === number && Math.abs(note.seconds - seconds) <= NOTE_SECONDS).flatMap((note) => note.shapes)
  }, [draft, drawing, notes, number, seconds])

  if (!replay || !bounds) {
    return <div className={`p-8 text-sm ${error ? 'text-red-600' : 'text-slate-400'}`}>{error ?? 'Loading the replay'}</div>
  }

  if (!replay.available) {
    return (
      <div className="p-8 text-sm text-slate-600">
        This demo was processed before replays existed. Reprocess it from the{' '}
        <Link to="/demos" className="underline">
          demos page
        </Link>{' '}
        to watch it.
      </div>
    )
  }

  function openRound(wanted: number, at = 0) {
    setSearchParams(new URLSearchParams(replayPath(demoId, wanted, at || undefined).split('?')[1]))
    // The address may be the same as before: nothing would change then.
    setSeconds(at)
    setDraft(null)
    setTool(null)
  }

  function startNote(text = '', playerId = '') {
    setPlaying(false)
    setDraft({ text, playerId, shapes: [] })
  }

  function noteMoment(moment: KeyMoment) {
    openRound(moment.round, moment.seconds)
    const isOurs = review?.teams.some((team) => team.players.some((player) => player.id === moment.playerId))
    startNote(describeMoment(moment, names), isOurs ? moment.playerId : '')
  }

  function draw(isLower: boolean, from: Point2D, to: Point2D, done: boolean) {
    if (!tool) {
      return
    }
    const shape: ReviewShape = { kind: tool, x: from.x, y: from.y, toX: to.x, toY: to.y, lower: isLower }
    if (!done) {
      setDrawing(shape)
      return
    }
    setDrawing(null)
    if (Math.hypot(to.x - from.x, to.y - from.y) >= MIN_SHAPE_LENGTH) {
      setDraft((current) => current && { ...current, shapes: [...current.shapes, shape] })
    }
  }

  function copyLink() {
    const path = replayPath(demoId, number, seconds)
    setPlaying(false)
    setSearchParams(new URLSearchParams(path.split('?')[1]), { replace: true })
    void navigator.clipboard.writeText(`${window.location.origin}${path}`).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    })
  }

  const index = replay.rounds.findIndex((other) => other.round === number)
  const summary = replay.rounds[index]
  const planted = round?.bomb.find((event) => event.state === 'planted')
  const share = (at: number) => `${(100 * at) / end}%`

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6">
      <div className="mx-auto max-w-6xl space-y-3">
        <header className="flex flex-wrap items-baseline justify-between gap-3">
          <h1 className="text-xl font-semibold text-slate-900">
            {formatMapName(replay.map.name)}, round {number}
          </h1>
          <p className="text-sm text-slate-500">
            {new Date(replay.playedAt).toLocaleDateString()}, {MATCH_TYPE_LABELS[replay.matchType]}
          </p>
        </header>

        <nav aria-label="Rounds" className="flex flex-wrap gap-1">
          {replay.rounds.map((other) => (
            <button
              key={other.round}
              type="button"
              onClick={() => openRound(other.round)}
              aria-current={other.round === number}
              title={other.winner ? `Won by ${SIDE_LABELS[other.winner]}` : undefined}
              className={`w-8 rounded border-b-4 py-0.5 text-xs ${
                other.winner === 't' ? 'border-amber-500' : other.winner === 'ct' ? 'border-sky-400' : 'border-slate-300'
              } ${other.round === number ? 'bg-slate-900 text-white' : 'bg-white text-slate-700'}`}
            >
              {other.round}
            </button>
          ))}
        </nav>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="space-y-3">
            {state ? (
              <div className={levels.length > 1 ? 'grid gap-2 sm:grid-cols-2' : 'mx-auto max-w-[70vh]'}>
                {levels.map((level) => (
                  <figure key={level.name}>
                    <ReplayRadar
                      state={state}
                      bounds={bounds}
                      imageUrl={level.imageUrl}
                      ground={replay.ground}
                      isOnLevel={level.isOnLevel}
                      names={names}
                      highlighted={highlighted}
                      shapes={shapes.filter((shape) => shape.lower === level.isLower)}
                      onDraw={draft && tool ? (from, to, done) => draw(level.isLower, from, to, done) : undefined}
                    />
                    {level.name && <figcaption className="text-center text-xs text-slate-500">{level.name}</figcaption>}
                  </figure>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-400">Loading the round</p>
            )}

            <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
              <div className="relative">
                <input
                  type="range"
                  aria-label="Time in the round"
                  aria-valuetext={formatClock(seconds)}
                  min={0}
                  max={end}
                  step={0.1}
                  value={Math.min(seconds, end)}
                  disabled={!round}
                  onChange={(event) => seek(Number(event.target.value))}
                  className="w-full accent-slate-900"
                />
                {round && (
                  <div className="relative mx-2 h-2" aria-hidden>
                    {round.kills.map((kill, position) => {
                      const side = round.players.find((player) => player.steamid === kill.victim)?.side ?? 't'
                      return <span key={position} className={`absolute h-2 w-1 ${SIDE_FILL[side]}`} style={{ left: share(kill.seconds) }} />
                    })}
                    {planted && <span className="absolute h-2 w-2 bg-red-500" style={{ left: share(planted.seconds) }} />}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button type="button" disabled={index <= 0} onClick={() => openRound(replay.rounds[index - 1].round)} className={BUTTON}>
                  Previous round
                </button>
                <button
                  type="button"
                  disabled={!round}
                  onClick={togglePlay}
                  className="w-20 rounded bg-slate-900 px-3 py-1 text-sm font-medium text-white disabled:opacity-40"
                >
                  {playing ? 'Pause' : 'Play'}
                </button>
                <button
                  type="button"
                  disabled={index < 0 || index === replay.rounds.length - 1}
                  onClick={() => openRound(replay.rounds[index + 1].round)}
                  className={BUTTON}
                >
                  Next round
                </button>
                <span className="w-24 text-center text-sm tabular-nums text-slate-900">
                  {formatClock(seconds)} / {formatClock(end)}
                </span>
                <span role="group" aria-label="Speed" className="flex overflow-hidden rounded border border-slate-300 text-sm">
                  {SPEEDS.map((option) => (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={option === speed}
                      onClick={() => setSpeed(option)}
                      className={`px-2 py-1 ${option === speed ? 'bg-slate-900 text-white' : 'bg-white text-slate-700'}`}
                    >
                      {option}x
                    </button>
                  ))}
                </span>
                <button type="button" onClick={copyLink} className={BUTTON}>
                  {copied ? 'Link copied' : 'Copy link to this moment'}
                </button>
                {review && <SaveStrat demoId={demoId} round={number} books={review.books} />}
              </div>
              <p className="text-xs text-slate-400">Space plays and pauses, the arrows move by {JUMP_SECONDS} seconds.</p>
            </div>

            {review && (
              <div className="grid gap-3 md:grid-cols-2">
                <ReviewNotes
                  demoId={demoId}
                  teams={review.teams}
                  notes={notes}
                  instant={{ round: number, seconds }}
                  draft={draft}
                  onDraft={(next) => (next && !draft ? startNote() : setDraft(next))}
                  tool={tool}
                  onTool={setTool}
                  onOpen={(note) => openRound(note.round, note.seconds)}
                  onChange={loadNotes}
                />
                <KeyMoments
                  moments={review.moments}
                  round={number}
                  names={names}
                  onOpen={(moment) => openRound(moment.round, Math.max(moment.seconds - LEAD_SECONDS, 0))}
                  onNote={review.teams.length > 0 ? noteMoment : undefined}
                />
              </div>
            )}
          </div>

          <aside className="space-y-3">
            {state?.bomb?.secondsLeft != null && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                Bomb planted{summary?.bomb?.site ? ` on ${summary.bomb.site}` : ''}, {Math.ceil(state.bomb.secondsLeft)} seconds left
              </p>
            )}
            {round &&
              review?.books
                .filter((book) => book.played)
                .map((book) => (
                  <StratPanel key={book.teamId} demoId={demoId} mapName={replay.map.name} round={number} seconds={seconds} end={end} book={book} />
                ))}
            {state &&
              (['t', 'ct'] as const).map((side) => (
                <section key={side} className="rounded-lg border border-slate-200 bg-white py-2">
                  <h2 className={`px-3 pb-1 text-xs font-semibold ${SIDE_TEXT[side]}`}>
                    {SIDE_LABELS[side]}, {state.players.filter((player) => player.side === side && player.alive).length} alive
                  </h2>
                  {state.players
                    .filter((player) => player.side === side)
                    .map((player) => (
                      <PlayerRow
                        key={player.steamid}
                        player={player}
                        name={names[player.steamid] ?? player.steamid}
                        highlighted={player.steamid === highlighted}
                        onSelect={() => setHighlighted(player.steamid === highlighted ? undefined : player.steamid)}
                      />
                    ))}
                </section>
              ))}
            {round && (
              <section className="rounded-lg border border-slate-200 bg-white py-2 text-xs">
                <h2 className="px-3 pb-1 font-semibold text-slate-500">Kills</h2>
                <ol>
                  {round.kills.map((kill, position) => {
                    const victimSide = round.players.find((player) => player.steamid === kill.victim)?.side ?? 't'
                    const killerSide = round.players.find((player) => player.steamid === kill.attacker)?.side
                    return (
                      <li key={position}>
                        <button
                          type="button"
                          onClick={() => seek(kill.seconds - LEAD_SECONDS)}
                          className={`flex w-full gap-2 px-3 py-0.5 text-left hover:bg-slate-50 ${kill.seconds > seconds ? 'opacity-40' : ''}`}
                        >
                          <span className="tabular-nums text-slate-400">{formatClock(kill.seconds)}</span>
                          <span className="min-w-0 truncate">
                            {kill.attacker && killerSide && (
                              <span className={SIDE_TEXT[killerSide]}>{names[kill.attacker] ?? kill.attacker} </span>
                            )}
                            <span className="text-slate-400">{kill.weapon ?? 'fall'} </span>
                            <span className={SIDE_TEXT[victimSide]}>{names[kill.victim] ?? kill.victim}</span>
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ol>
              </section>
            )}
          </aside>
        </div>
      </div>
    </div>
  )
}

const ProtectedReplayPage = withAuth(ReplayPage)

export default ProtectedReplayPage
