import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { saveGrenade } from '../api/grenades'
import { consoleCommand, describeThrow, lineupName } from '../lib/lineups'
import { replayPath } from '../lib/replay'
import { SIDE_LABELS, formatCallout, formatClock } from '../lib/rounds'
import type { FoundLineup } from '../types'
import { CopyCommand } from './CopyCommand'
import { tr, trCount } from '../lib/i18n'

/** How many of its throwers are named. */
const NAMED = 3

interface LineupCardProps {
  lineup: FoundLineup
  names: Record<string, string>
  open: boolean
  onOpen: () => void
  /** Team whose book it can be added to, if any. */
  bookTeamId: string
  onSaved: (message: string) => void
}

/** One way to throw a grenade: who does it, how, and the command to try it. */
export function LineupCard({ lineup, names, open, onOpen, bookTeamId, onSaved }: LineupCardProps) {
  const [name, setName] = useState(() => lineupName(lineup))
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [latest] = lineup.examples
  const others = lineup.players.length - NAMED

  async function submit(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await saveGrenade(bookTeamId, { demoId: lineup.demoId, number: lineup.number, name, note })
      onSaved(tr('{name} added to the grenade book.', { name: name.trim() }))
    } catch (err) {
      setError(err instanceof Error ? err.message : tr('failed to save the grenade'))
    }
    setSaving(false)
  }

  return (
    <li className="border-b border-line last:border-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={onOpen}
        className={`flex w-full items-start gap-3 px-4 py-2 text-left text-sm hover:bg-sunken ${open ? 'bg-accent-soft' : ''}`}
      >
        <span className="min-w-0 flex-1">
          <span className="block text-ink">{tr('From {place}', { place: lineup.fromCallout ? formatCallout(lineup.fromCallout) : tr('an unnamed place') })}</span>
          <span className="block text-xs text-muted">
            {describeThrow(lineup)}
            {!lineup.steady && tr(', on the move')}
          </span>
        </span>
        <span className="shrink-0 text-muted">{trCount(lineup.count, 'once', '{count} times')}</span>
      </button>
      {open && (
        <div className="space-y-3 px-4 pt-2 pb-4 text-sm text-body">
          <p>
            {lineup.players
              .slice(0, NAMED)
              .map(({ playerId, count }) => `${names[playerId] ?? tr('Unknown player')}${count > 1 ? ` (${count})` : ''}`)
              .join(', ')}
            {others > 0 && tr(' and {others} more', { others })}
            <span className="block text-xs text-muted">
              {tr('{side} side, around {time}', { side: SIDE_LABELS[lineup.side], time: formatClock(lineup.seconds) })}
            </span>
          </p>
          {lineup.steady ? (
            <div className="space-y-1">
              <p className="text-xs text-muted">
                {tr('On a local server with cheats on, this puts you in place with the right angle.')}{(lineup.style === 'run' || lineup.style === 'run_jump') && ` ${tr('Then run forward and throw as in the replay.')}`}
              </p>
              <CopyCommand command={consoleCommand(lineup)} />
            </div>
          ) : (
            <p className="text-xs text-warn">{tr('Nobody stood still before this throw: watch it, there is no exact place to stand on.')}</p>
          )}
          <Link to={replayPath(latest.demoId, latest.round, latest.seconds - 5)} className="inline-block text-xs underline">
            {tr('Watch the latest one')}
          </Link>
          {bookTeamId && (
            <form onSubmit={(event) => void submit(event)} className="space-y-2 rounded bg-sunken p-3 text-xs text-muted">
              <label className="block">
                {tr('Name in your grenade book')}
                <input required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} className="field field-sm mt-1 block w-full" />
              </label>
              <label className="block">
                {tr('What to aim at, or anything to remember')}
                <input maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} className="field field-sm mt-1 block w-full" />
              </label>
              {error && <p className="text-bad">{error}</p>}
              <button type="submit" disabled={saving} className="btn btn-sm btn-primary">
                {tr('Add to the grenade book')}
              </button>
            </form>
          )}
        </div>
      )}
    </li>
  )
}
