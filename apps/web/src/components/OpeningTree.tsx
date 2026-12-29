import { shareOf } from '../lib/openings'
import type { Branch } from '../lib/openings'
import { ShareFigure } from './RoundFigure'
import type { ShowRounds } from './RoundFigure'
import type { ExploredRound } from '../types'
import { tr } from '../lib/i18n'

interface OpeningTreeProps {
  branches: Branch[]
  rounds: ExploredRound[]
  minSample: number
  /** Moment to watch at each step, in seconds. */
  moments: number[]
  onShow: ShowRounds
  depth?: number
  title?: string
}

/** What the team does, step by step, with how often and how well. */
export function OpeningTree({ branches, rounds, minSample, moments, onShow, depth = 0, title = '' }: OpeningTreeProps) {
  const total = branches.reduce((sum, branch) => sum + branch.rounds.length, 0)
  return (
    <ul className={depth === 0 ? 'divide-y divide-line' : 'ml-3 border-l border-line pl-3 sm:ml-4 sm:pl-4'}>
      {branches.map((branch) => {
        const name = title ? `${title}, ${branch.label.charAt(0).toLowerCase()}${branch.label.slice(1)}` : branch.label
        const won = branch.rounds.filter((position) => rounds[position].won)
        const row = (
          <span className="inline-flex w-[calc(100%-1.25rem)] flex-wrap items-center gap-x-4 gap-y-1 py-1.5 align-middle text-sm">
            <span className={`min-w-40 flex-1 ${depth === 0 ? 'font-medium text-ink' : 'text-body'}`}>{branch.label}</span>
            <span className="h-1.5 w-20 rounded bg-sunken" aria-hidden>
              <span className="block h-1.5 rounded bg-ink" style={{ width: `${(100 * branch.rounds.length) / total}%` }} />
            </span>
            <span className="w-28">
              <ShareFigure share={shareOf(branch.rounds, total, minSample)} title={name} seconds={moments[depth]} onShow={onShow} />
            </span>
            <span className="w-32 text-muted">
              {tr('Won')}{' '}<ShareFigure share={shareOf(won, branch.rounds.length, minSample)} title={tr('{name}, won', { name })} seconds={moments[depth]} onShow={onShow} />
            </span>
          </span>
        )
        return (
          <li key={branch.key}>
            {branch.next.length === 0 ? (
              <div className="pl-5 [&>span]:w-full">{row}</div>
            ) : (
              <details open={depth === 0 && branch.rounds.length >= minSample}>
                <summary className="cursor-pointer">{row}</summary>
                <OpeningTree {...{ rounds, minSample, moments, onShow }} branches={branch.next} depth={depth + 1} title={name} />
              </details>
            )}
          </li>
        )
      })}
    </ul>
  )
}
