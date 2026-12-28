import { useState } from 'react'
import { Link } from 'react-router-dom'
import { shareOf, suggestName } from '../lib/openings'
import { replayPath } from '../lib/replay'
import { formatRounds } from '../lib/rounds'
import type { ExploredRound, RoundGroup, Strat } from '../types'
import { ShareFigure } from './RoundFigure'
import type { ShowRounds } from './RoundFigure'

interface RoundGroupsProps {
  groups: RoundGroup[]
  rounds: ExploredRound[]
  /** Rounds the groups were looked for in. */
  of: number
  minSample: number
  strats: Strat[]
  onShow: ShowRounds
  /** Without it, groups cannot be named. */
  onName?: (group: RoundGroup, name: string) => Promise<void>
}

function NameGroup({ suggestion, onSave }: { suggestion: string; onSave: (name: string) => Promise<void> }) {
  const [name, setName] = useState(suggestion)
  const [saving, setSaving] = useState(false)
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        setSaving(true)
        void onSave(name).finally(() => setSaving(false))
      }}
    >
      <input
        aria-label="Name of the strat"
        required
        maxLength={80}
        value={name}
        onChange={(event) => setName(event.target.value)}
        className="min-w-0 flex-1 rounded border border-slate-300 px-2 py-1 text-sm text-slate-900"
      />
      <button type="submit" disabled={saving} className="rounded bg-slate-900 px-3 py-1 text-sm text-white disabled:opacity-50">
        Add to the book
      </button>
    </form>
  )
}

/** Rounds that look alike: what the team plays again and again. */
export function RoundGroups({ groups, rounds, of, minSample, strats, onShow, onName }: RoundGroupsProps) {
  if (groups.length === 0) {
    return <p className="px-4 pb-3 text-sm text-slate-500">No start seen three times yet. It takes a few matches on the same map.</p>
  }
  return (
    <ul className="grid gap-3 px-4 pb-4 sm:grid-cols-2">
      {groups.map((group) => {
        const typical = rounds[group.typical]
        const name = suggestName(group, typical)
        const known = strats.find((strat) => strat.id === group.stratId)
        const won = group.rounds.filter((position) => rounds[position].won)
        return (
          <li key={group.typical} className="space-y-2 rounded border border-slate-200 p-3 text-sm text-slate-600">
            <h3 className="font-medium text-slate-900">{known?.name ?? name}</h3>
            <p className="flex flex-wrap gap-x-4">
              <ShareFigure share={shareOf(group.rounds, of, minSample)} title={known?.name ?? name} onShow={onShow} />
              <span>
                Won <ShareFigure share={shareOf(won, group.rounds.length, minSample)} title={`${known?.name ?? name}, won`} onShow={onShow} />
              </span>
              <Link to={replayPath(typical.demoId, typical.round)} className="underline">
                Watch the typical round
              </Link>
            </p>
            {group.rounds.length < minSample && <p className="text-xs text-amber-700">Seen {formatRounds(group.rounds.length)} only: check it before counting on it.</p>}
            {known ? <p className="text-xs text-slate-500">Already in the book.</p> : onName && <NameGroup suggestion={name} onSave={(chosen) => onName(group, chosen)} />}
          </li>
        )
      })}
    </ul>
  )
}
