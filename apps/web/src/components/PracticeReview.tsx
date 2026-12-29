import { useState } from 'react'
import { Link } from 'react-router-dom'
import { reviewGoal, reviewStrats } from '../lib/practices'
import { formatMapName, formatRounds, SIDE_LABELS } from '../lib/rounds'
import type { PracticeDetails } from '../types'
import { ShareFigure } from './RoundFigure'
import { RoundsDialog } from './RoundsDialog'
import { tr } from '../lib/i18n'

const TONES = {
  good: 'border-good-line bg-good-soft text-good',
  bad: 'border-bad-line bg-bad-soft text-bad',
  neutral: 'border-line bg-sunken text-body',
}

/** What came out of a practice, once one of its demos is in. */
export function PracticeReview({ practice, past }: { practice: PracticeDetails; past: boolean }) {
  const [shown, setShown] = useState<{ title: string; rounds: number[] } | null>(null)
  const { demos, rounds, strats, goal } = practice.review

  if (demos.length === 0) {
    return (
      <section className="card px-4 py-3 text-sm text-body print:hidden">
        <h2 className="block-title">{tr('What came out of it')}</h2>
        <p className="mt-1">
          {past ? tr('No demo of this practice yet. ') : tr('After the practice, ')}
          <Link to="/demos" className="underline">
            {past ? tr('Add it') : tr('add its demo')}
          </Link>{' '}
          {tr('with the type Scrim and the date of the practice, to see whether the planned strats were played and whether the goal moved.')}
        </p>
      </section>
    )
  }

  const verdict = goal && reviewGoal(goal)
  return (
    <section className="card text-sm text-body">
      <header className="px-4 py-3">
        <h2 className="block-title">{tr('What came out of it')}</h2>
        <ul className="flex flex-wrap gap-x-4 text-xs text-muted">
          {demos.map((demo) => (
            <li key={demo.id}>
              <Link to={`/demos/${demo.id}`} className="underline">
                {formatMapName(demo.mapName)} {demo.ownScore} - {demo.opponentScore}
              </Link>
            </li>
          ))}
        </ul>
      </header>
      <div className="space-y-4 border-t border-line px-4 py-3">
        {practice.measure && (
          <div className={`rounded border p-3 ${TONES[verdict?.tone ?? 'neutral']}`}>
            <p className="font-medium">{verdict?.title ?? tr('It never came up')}</p>
            <p>{verdict?.text ?? tr('Nothing in this practice tells about the goal.')}</p>
            {goal && (
              <p className="flex flex-wrap gap-x-4">
                {goal.now.good.length > 0 && (
                  <button type="button" onClick={() => setShown({ title: tr('Went well'), rounds: goal.now.good })} className="underline">
                    {tr('Watch {rounds} that went well', { rounds: formatRounds(goal.now.good.length) })}
                  </button>
                )}
                {goal.now.bad.length > 0 && (
                  <button type="button" onClick={() => setShown({ title: tr('Did not'), rounds: goal.now.bad })} className="underline">
                    {tr('Watch {rounds} that did not', { rounds: formatRounds(goal.now.bad.length) })}
                  </button>
                )}
              </p>
            )}
          </div>
        )}
        <div>
          <h3 className="font-medium text-ink">{reviewStrats(strats)}</h3>
          <p className="text-xs text-muted">{tr('Strats are recognised from how the rounds start. Confirm the names on the page of the demo when one is wrong.')}</p>
          {strats.length > 0 && (
            <table className="mt-2 w-full text-left">
              <thead className="border-b border-line text-muted">
                <tr>
                  {[tr('Strat'), tr('Planned'), tr('Played'), tr('Won')].map((heading) => (
                    <th key={heading} className="py-1.5 pr-3 font-medium">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {strats.map((strat) => (
                  <tr key={strat.id}>
                    <td className="py-1.5 pr-3 text-ink">
                      {strat.name} <span className="text-xs text-muted">{SIDE_LABELS[strat.side]}</span>
                    </td>
                    <td className="py-1.5 pr-3">{strat.planned ? tr('Yes') : tr('No')}</td>
                    <td className="py-1.5 pr-3">
                      {strat.rounds.length > 0 ? (
                        <button type="button" onClick={() => setShown({ title: strat.name, rounds: strat.rounds })} className="whitespace-nowrap underline">
                          {formatRounds(strat.rounds.length)}
                        </button>
                      ) : (
                        <span className="text-muted">{tr('Never')}</span>
                      )}
                    </td>
                    <td className="py-1.5">
                      {strat.rounds.length > 0 && (
                        <ShareFigure share={strat.won} title={tr('{name}, won', { name: strat.name })} onShow={(title, positions) => setShown({ title, rounds: positions })} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      {shown && <RoundsDialog title={shown.title} rounds={shown.rounds.map((index) => rounds[index])} onClose={() => setShown(null)} />}
    </section>
  )
}
