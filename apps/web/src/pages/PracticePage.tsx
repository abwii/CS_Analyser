import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { answerPractice, deletePractice, fetchPractice, updatePractice } from '../api/practices'
import { fetchStratBook } from '../api/strats'
import { PageError, PageLoading } from '../components/PageState'
import { PracticeForm } from '../components/PracticeForm'
import { PracticeReview } from '../components/PracticeReview'
import { withAuth } from '../hoc/withAuth'
import { getSteamId } from '../lib/auth'
import { ANSWERS, practiceName, practicePlace, stratPart } from '../lib/practices'
import { MEASURES } from '../lib/teamwork'
import { canManage } from '../lib/teamRoles'
import type { PracticeDetails, PracticeInput, PracticePart, PresenceAnswer, StratBook } from '../types'

const TONES: Record<PresenceAnswer, string> = {
  yes: 'border-good-line bg-good-soft text-good',
  maybe: 'border-warn-line bg-warn-soft text-warn',
  no: 'border-bad-line bg-bad-soft text-bad',
}
const SAID: Record<PresenceAnswer, string> = { yes: 'Comes', maybe: 'Maybe', no: 'Cannot' }

function Presence({ practice, onAnswer }: { practice: PracticeDetails; onAnswer: (answer: PresenceAnswer, playerId: string) => void }) {
  const steamId = getSteamId()
  const manages = canManage(practice.role)
  const isMember = practice.players.some((player) => player.playerId === steamId)
  const count = (answer: PresenceAnswer) => practice.players.filter((player) => player.answer === answer).length
  return (
    <section className="card text-sm text-body print:hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div>
          <h2 className="block-title">Who comes</h2>
          <p className="text-xs text-muted">
            {count('yes')} coming, {count('maybe')} maybe, {count('no')} cannot
          </p>
        </div>
        {isMember && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Your answer">
            {ANSWERS.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={practice.answer === value}
                onClick={() => onAnswer(value, '')}
                className={`btn ${practice.answer === value ? TONES[value] : ''}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </header>
      <ul className="divide-y divide-line border-t border-line">
        {practice.players.map((player) => (
          <li key={player.playerId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2">
            <span className="text-ink">{player.name || player.playerId}</span>
            {manages && player.playerId !== steamId ? (
              <select
                aria-label={`Answer of ${player.name || player.playerId}`}
                value={player.answer}
                onChange={(event) => onAnswer(event.target.value as PresenceAnswer, player.playerId)}
                className="field field-sm"
              >
                <option value="" disabled>
                  No answer yet
                </option>
                {ANSWERS.map(({ value }) => (
                  <option key={value} value={value}>
                    {SAID[value]}
                  </option>
                ))}
              </select>
            ) : (
              <span className={player.answer ? `rounded border px-2 py-0.5 text-xs ${TONES[player.answer]}` : 'text-xs text-muted'}>
                {player.answer ? SAID[player.answer] : 'No answer yet'}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Program({ practice, book, onChange }: { practice: PracticeDetails; book: StratBook | null; onChange?: (program: PracticePart[]) => void }) {
  const [title, setTitle] = useState('')
  const { program } = practice
  const total = program.reduce((sum, part) => sum + part.minutes, 0)
  const strats = (book?.strats ?? []).filter(
    (strat) => (!practice.mapName || strat.mapName === practice.mapName) && !program.some((part) => part.stratId === strat.id),
  )
  return (
    <section className="card text-sm text-body">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <h2 className="block-title">Program{total > 0 && `, ${total} minutes`}</h2>
        <button type="button" onClick={() => window.print()} className="btn print:hidden">
          Print
        </button>
      </header>
      {program.length === 0 && <p className="border-t border-line px-4 py-3 text-muted">Nothing planned yet.</p>}
      <ol className="divide-y divide-line border-t border-line">
        {program.map((part, index) => (
          <li key={`${index}-${part.title}`} className="flex gap-4 px-4 py-3 print:break-inside-avoid">
            <span className="w-14 shrink-0 tabular-nums text-muted">{part.minutes > 0 && `${part.minutes} min`}</span>
            <div className="min-w-0 flex-1 space-y-1">
              <h3 className="font-medium text-ink">
                {part.stratId && book?.strats.some((strat) => strat.id === part.stratId) ? (
                  <Link to={`/teams/${practice.teamId}/strats/${part.stratId}`} className="underline print:no-underline">
                    {part.title}
                  </Link>
                ) : (
                  part.title
                )}
              </h3>
              {part.detail && <p className="whitespace-pre-line">{part.detail}</p>}
            </div>
            {onChange && (
              <button
                type="button"
                aria-label={`Remove ${part.title}`}
                onClick={() => onChange(program.filter((_, position) => position !== index))}
                className="self-start text-xs text-bad underline print:hidden"
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ol>
      {onChange && (
        <div className="flex flex-wrap gap-3 border-t border-line px-4 py-3 print:hidden">
          {strats.length > 0 && (
            <select
              aria-label="Add a strat of the book"
              value=""
              onChange={(event) => {
                const strat = strats.find((candidate) => candidate.id === event.target.value)
                if (strat) {
                  onChange([...program, stratPart(strat, '')])
                }
              }}
              className="field"
            >
              <option value="">Add a strat of the book</option>
              {strats.map((strat) => (
                <option key={strat.id} value={strat.id}>
                  {strat.name}
                </option>
              ))}
            </select>
          )}
          <form
            className="flex flex-1 gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              onChange([...program, { title: title.trim(), detail: '', minutes: 0, stratId: '' }])
              setTitle('')
            }}
          >
            <input
              aria-label="Something else to work on"
              placeholder="Something else to work on"
              value={title}
              maxLength={100}
              onChange={(event) => setTitle(event.target.value)}
              className="min-w-40 flex-1 field"
            />
            <button type="submit" disabled={!title.trim()} className="btn">
              Add
            </button>
          </form>
        </div>
      )}
    </section>
  )
}

function PracticePage() {
  const { teamId = '', practiceId = '' } = useParams<{ teamId: string; practiceId: string }>()
  const navigate = useNavigate()
  const [practice, setPractice] = useState<PracticeDetails | null>(null)
  const [book, setBook] = useState<StratBook | null>(null)
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(() => fetchPractice(teamId, practiceId), [teamId, practiceId])

  useEffect(() => {
    let cancelled = false
    Promise.all([load(), fetchStratBook(teamId)]).then(
      ([details, loaded]) => {
        if (!cancelled) {
          setPractice(details)
          setBook(loaded)
        }
      },
      (err: unknown) => !cancelled && setError(err instanceof Error ? err.message : 'failed to load the practice'),
    )
    return () => {
      cancelled = true
    }
  }, [load, teamId])

  if (!practice) {
    return error ? <PageError message={error} /> : <PageLoading label="Loading the practice" />
  }

  async function change(action: Promise<void>) {
    try {
      await action
      setPractice(await load())
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'something went wrong')
    }
  }

  const { scheduledAt, opponent, mapName, goal, measure, program } = practice
  const save = (values: Partial<PracticeInput>) => updatePractice(teamId, practiceId, { scheduledAt, opponent, mapName, goal, measure, program, ...values })
  const manages = canManage(practice.role)
  const past = new Date(scheduledAt).getTime() < Date.now()

  function handleDelete() {
    if (window.confirm(`${past ? 'Delete' : 'Cancel'} this practice? Its program and the answers are deleted.`)) {
      deletePractice(teamId, practiceId).then(
        () => navigate(`/teams/${teamId}/training`),
        (err: unknown) => setError(err instanceof Error ? err.message : 'failed to delete the practice'),
      )
    }
  }

  const review = <PracticeReview practice={practice} past={past} />
  return (
    <div className="min-h-screen p-4 sm:p-8 print:p-0">
      <div className="mx-auto max-w-5xl space-y-4">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <Link to={`/teams/${teamId}/training`} className="text-sm text-body underline print:hidden">
              Training
            </Link>
            <h1>{practiceName(practice)}</h1>
            <p className="text-sm text-muted">
              {practicePlace(practice)}, {new Date(scheduledAt).toLocaleString([], { dateStyle: 'full', timeStyle: 'short' })}
            </p>
            {(goal || measure) && (
              <p className="text-sm text-body">
                <span className="font-medium text-ink">Goal:</span> {goal || MEASURES[measure as keyof typeof MEASURES].label}
                {goal && measure && <span className="text-muted"> ({MEASURES[measure].label})</span>}
              </p>
            )}
          </div>
          {manages && !editing && (
            <div className="flex gap-2 print:hidden">
              <button type="button" onClick={() => setEditing(true)} className="btn">
                Change
              </button>
              <button type="button" onClick={handleDelete} className="btn btn-danger">
                {past ? 'Delete' : 'Cancel it'}
              </button>
            </div>
          )}
        </header>

        {error && (
          <p role="alert" className="text-sm text-bad">
            {error}
          </p>
        )}
        {editing && (
          <section className="card p-4">
            <PracticeForm
              maps={[...new Set([...Object.keys(book?.places ?? {}), ...(book?.strats ?? []).map((strat) => strat.mapName), ...(mapName ? [mapName] : [])])].sort()}
              initial={{ scheduledAt, opponent, mapName, goal, measure }}
              submitLabel="Save"
              onSubmit={async (values) => {
                await save(values)
                setPractice(await load())
                setEditing(false)
              }}
              onCancel={() => setEditing(false)}
            />
          </section>
        )}

        {past && review}
        <Presence practice={practice} onAnswer={(answer, playerId) => void change(answerPractice(teamId, practiceId, answer, playerId))} />
        <Program practice={practice} book={book} onChange={manages ? (next) => void change(save({ program: next })) : undefined} />
        {!past && review}
      </div>
    </div>
  )
}

const ProtectedPracticePage = withAuth(PracticePage)

export default ProtectedPracticePage
