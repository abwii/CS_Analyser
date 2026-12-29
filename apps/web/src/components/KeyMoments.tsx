import { useState } from 'react'
import { describeMoment, MOMENT_LABELS } from '../lib/review'
import { formatClock } from '../lib/rounds'
import type { KeyMoment, KeyMomentKind } from '../types'
import { tr } from '../lib/i18n'

interface KeyMomentsProps {
  moments: KeyMoment[]
  /** Round being watched. */
  round: number
  names: Record<string, string>
  onOpen: (moment: KeyMoment) => void
  /** Starts a note from a moment, when the viewer can leave one. */
  onNote?: (moment: KeyMoment) => void
}

export function KeyMoments({ moments, round, names, onOpen, onNote }: KeyMomentsProps) {
  const [wholeMatch, setWholeMatch] = useState(false)
  const [kind, setKind] = useState<KeyMomentKind | ''>('')

  const shown = moments.filter((moment) => (wholeMatch || moment.round === round) && (kind === '' || moment.kind === kind))

  return (
    <section className="card text-sm">
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <h2 className="mr-auto font-medium text-ink">{tr('Key moments')}</h2>
        <select
          aria-label={tr('Kind of moment')}
          value={kind}
          onChange={(event) => setKind(event.target.value as KeyMomentKind | '')}
          className="field field-sm"
        >
          <option value="">{tr('All kinds')}</option>
          {Object.entries(MOMENT_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1 text-xs text-body">
          <input type="checkbox" checked={wholeMatch} onChange={(event) => setWholeMatch(event.target.checked)} />
          {tr('Whole match')}
        </label>
      </header>
      {shown.length === 0 ? (
        <p className="px-3 py-3 text-xs text-muted">{tr(wholeMatch ? 'Nothing stands out in this match.' : 'Nothing stands out in this round.')}</p>
      ) : (
        <ul className="max-h-64 divide-y divide-line overflow-y-auto">
          {shown.map((moment, index) => (
            <li key={index} className="flex items-center gap-2 px-3 py-1.5">
              <button type="button" onClick={() => onOpen(moment)} className="flex min-w-0 flex-1 gap-2 text-left hover:underline">
                <span className="whitespace-nowrap tabular-nums text-muted">
                  {wholeMatch && `R${moment.round} `}
                  {formatClock(moment.seconds)}
                </span>
                <span className="min-w-0 text-body wrap-anywhere">{describeMoment(moment, names)}</span>
              </button>
              {onNote && (
                <button type="button" onClick={() => onNote(moment)} className="text-xs text-muted underline hover:text-ink">
                  {tr('Note')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
