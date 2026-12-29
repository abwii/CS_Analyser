import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { createPractice, fetchPractices } from '../api/practices'
import { fetchStratBook } from '../api/strats'
import { planProgram, practiceName, practicePlace, stratsToReview } from '../lib/practices'
import type { SessionBlock } from '../lib/training'
import type { PlannedPractice, StratBook, TeamMeasureId, TeamResults } from '../types'
import { PracticeForm } from './PracticeForm'
import type { PracticeFormValues } from './PracticeForm'
import { getLocale, tr } from '../lib/i18n'

const SHOWN = 5

interface PracticePlannerProps {
  teamId: string
  canManage: boolean
  blocks: SessionBlock[]
  /** What the team does worst, to work on by default. */
  weakness: TeamMeasureId | ''
  strats: TeamResults[]
}

function tomorrowEvening(): string {
  const date = new Date()
  date.setDate(date.getDate() + 1)
  date.setHours(20, 0, 0, 0)
  return date.toISOString()
}

/** The practices of a team, and the form to plan the next one from the proposed session. */
export function PracticePlanner({ teamId, canManage, blocks, weakness, strats }: PracticePlannerProps) {
  const navigate = useNavigate()
  const [practices, setPractices] = useState<PlannedPractice[]>([])
  const [book, setBook] = useState<StratBook | null>(null)
  const [planning, setPlanning] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([fetchPractices(), fetchStratBook(teamId)]).then(
      ([all, loaded]) => {
        if (!cancelled) {
          setPractices(all.filter((practice) => practice.teamId === teamId))
          setBook(loaded)
        }
      },
      (err: unknown) => !cancelled && setError(err instanceof Error ? err.message : tr('failed to load the practices')),
    )
    return () => {
      cancelled = true
    }
  }, [teamId])

  async function handleCreate(values: PracticeFormValues) {
    const program = planProgram(blocks, stratsToReview(book?.strats ?? [], strats, values.mapName))
    const { id } = await createPractice(teamId, { ...values, program })
    navigate(`/teams/${teamId}/training/${id}`)
  }

  if (!canManage && practices.length === 0) {
    return null
  }
  const now = Date.now()
  const maps = [...new Set([...Object.keys(book?.places ?? {}), ...(book?.strats ?? []).map((strat) => strat.mapName)])].sort()

  return (
    <section className="card text-sm text-body print:hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div>
          <h2 className="block-title">{tr('Practices')}</h2>
          <p className="text-xs text-muted">{tr('Who comes, what is planned, and what came out of it.')}</p>
        </div>
        {canManage && !planning && (
          <button type="button" disabled={!book} onClick={() => setPlanning(true)} className="btn btn-primary">
            {tr('Plan a practice')}
          </button>
        )}
      </header>
      {error && <p className="px-4 pb-3 text-bad">{error}</p>}
      {planning && (
        <div className="space-y-3 border-t border-line p-4">
          <p className="text-xs text-muted">{tr('The program starts from the session below, and from the strats of the map that need work. You can change it next.')}</p>
          <PracticeForm
            maps={maps}
            initial={{ scheduledAt: tomorrowEvening(), opponent: '', mapName: '', goal: '', measure: weakness }}
            submitLabel={tr('Plan it')}
            onSubmit={handleCreate}
            onCancel={() => setPlanning(false)}
          />
        </div>
      )}
      {practices.length > 0 && (
        <ul className="divide-y divide-line border-t border-line">
          {practices.slice(0, SHOWN).map((practice) => {
            const coming = new Date(practice.scheduledAt).getTime() > now
            return (
              <li key={practice.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2">
                <Link to={`/teams/${teamId}/training/${practice.id}`} className="text-ink underline">
                  {practiceName(practice)}
                </Link>
                <span>
                  {practicePlace(practice)}, {new Date(practice.scheduledAt).toLocaleString(getLocale(), { dateStyle: 'medium', timeStyle: 'short' })}
                  {coming ? tr(', {coming} coming', { coming: practice.coming }) : tr(', done')}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
