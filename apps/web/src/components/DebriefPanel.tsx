import { useState } from 'react'
import { Link } from 'react-router-dom'
import { comparisonSeconds, describeComparison } from '../lib/comparisons'
import { SIDE_LABELS, formatMapName } from '../lib/rounds'
import type { MatchInstruction, MatchPreparation, PlayedMap, RoundReference } from '../types'
import { ShareFigure } from './RoundFigure'
import { RoundsDialog } from './RoundsDialog'
import { tr } from '../lib/i18n'

interface DebriefPanelProps {
  match: MatchPreparation
  /** Saves the review of the instructions. Absent for someone who can only read. */
  onReview?: (instructions: MatchInstruction[]) => void
}

export function DebriefPanel({ match, onReview }: DebriefPanelProps) {
  const [shown, setShown] = useState<{ title: string; rounds: RoundReference[]; seconds?: number } | null>(null)

  const playedMaps = match.played.map((played) => played.mapName)
  const surprise = match.maps.length > 0 && playedMaps.some((map) => !match.maps.includes(map))

  function review(index: number, followed: boolean) {
    onReview?.(match.instructions.map((instruction, position) => (position === index ? { ...instruction, followed } : instruction)))
  }

  function renderComparisons({ report }: PlayedMap) {
    if (report.comparisons.length === 0) {
      return (
        <p className="text-muted">
          {tr('Too few earlier rounds of {opponentName} on this map to compare. The next match against them will have this one.', { opponentName: match.opponentName })}
        </p>
      )
    }
    return (
      <table className="w-full text-left">
        <thead className="border-b border-line text-muted">
          <tr>
            <th className="py-1.5 font-medium">{match.opponentName}</th>
            <th className="py-1.5 font-medium">{tr('Before')}</th>
            <th className="py-1.5 font-medium">{tr('In this match')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {report.comparisons.map((comparison) => {
            const title = describeComparison(comparison)
            const seconds = comparisonSeconds(comparison)
            return (
              <tr key={title}>
                <td className="py-1.5 text-ink">{title}</td>
                <td className="py-1.5">
                  <ShareFigure
                    share={comparison.expected}
                    seconds={seconds}
                    title={tr('{title}, before', { title })}
                    onShow={(name, rounds) => setShown({ title: name, rounds: rounds.map((index) => report.expectedRounds[index]), seconds })}
                  />
                </td>
                <td className="py-1.5">
                  <ShareFigure
                    share={comparison.played}
                    seconds={seconds}
                    title={tr('{title}, in this match', { title })}
                    onShow={(name, rounds) => setShown({ title: name, rounds: rounds.map((index) => report.playedRounds[index]), seconds })}
                  />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    )
  }

  return (
    <div className="space-y-4">
      {surprise && (
        <p className="text-warn">
          {tr('Planned {list}, played {played}.', { list: match.maps.map(formatMapName).join(', '), played: playedMaps.map(formatMapName).join(', ') })}
        </p>
      )}

      {match.instructions.length > 0 && match.played.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-medium text-ink">{tr('Were the instructions followed?')}</h3>
          {match.instructions.map((instruction, index) => (
            <div key={`${instruction.side}-${instruction.text}`} className="flex flex-wrap items-center justify-between gap-3">
              <span>
                <span className="mr-2 text-xs text-muted">{SIDE_LABELS[instruction.side]}</span>
                {instruction.text}
              </span>
              <span className="flex gap-2">
                {[true, false].map((followed) => (
                  <button
                    key={String(followed)}
                    type="button"
                    disabled={!onReview}
                    aria-pressed={instruction.followed === followed}
                    onClick={() => review(index, followed)}
                    className={`rounded border px-3 py-1 text-xs ${
                      instruction.followed === followed ? 'border-accent bg-accent text-on-accent' : 'border-line-strong text-body disabled:opacity-40'
                    }`}
                  >
                    {followed ? tr('Yes') : tr('No')}
                  </button>
                ))}
              </span>
            </div>
          ))}
        </div>
      )}

      {match.played.map((played) => (
        <div key={played.demoId} className="space-y-2">
          <h3 className="font-medium text-ink">
            {tr('{map}: {ownScore} to {opponentScore}', { map: formatMapName(played.mapName), ownScore: played.ownScore, opponentScore: played.opponentScore })}
            <Link to={`/demos/${played.demoId}`} className="ml-3 text-sm font-normal underline">
              {tr('Round by round')}
            </Link>
          </h3>
          {renderComparisons(played)}
        </div>
      ))}

      {shown && <RoundsDialog title={shown.title} rounds={shown.rounds} seconds={shown.seconds} onClose={() => setShown(null)} />}
    </div>
  )
}
