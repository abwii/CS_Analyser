import { useState } from 'react'
import { GRENADE_LABELS, SIDE_LABELS, formatCallout, formatClock, formatMapName } from '../lib/rounds'
import type { MatchComparison, MatchInstruction, MatchPreparation, PlayedMap, RoundReference } from '../types'
import { ShareFigure } from './RoundFigure'
import { RoundsDialog } from './RoundsDialog'

function describe(comparison: MatchComparison): string {
  switch (comparison.topic) {
    case 'site':
      return `Attacks on ${comparison.site}`
    case 'utility':
      return `${GRENADE_LABELS[comparison.kind]} on ${formatCallout(comparison.zone)} (${SIDE_LABELS[comparison.side]}, ${formatClock(comparison.earliestSeconds)} to ${formatClock(comparison.latestSeconds)})`
    case 'setup':
      return `${comparison.player} starts at ${formatCallout(comparison.zone)}`
  }
}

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
        <p className="text-slate-400">
          Too few earlier rounds of {match.opponentName} on this map to compare. The next match against them will have this one.
        </p>
      )
    }
    return (
      <table className="w-full text-left">
        <thead className="border-b border-slate-200 text-slate-500">
          <tr>
            <th className="py-1.5 font-medium">{match.opponentName}</th>
            <th className="py-1.5 font-medium">Before</th>
            <th className="py-1.5 font-medium">In this match</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {report.comparisons.map((comparison) => {
            const title = describe(comparison)
            const seconds = comparison.topic === 'utility' ? comparison.earliestSeconds - 3 : undefined
            return (
              <tr key={title}>
                <td className="py-1.5 text-slate-900">{title}</td>
                <td className="py-1.5">
                  <ShareFigure
                    share={comparison.expected}
                    seconds={seconds}
                    title={`${title}, before`}
                    onShow={(name, rounds) => setShown({ title: name, rounds: rounds.map((index) => report.expectedRounds[index]), seconds })}
                  />
                </td>
                <td className="py-1.5">
                  <ShareFigure
                    share={comparison.played}
                    seconds={seconds}
                    title={`${title}, in this match`}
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
        <p className="text-amber-800">
          Planned {match.maps.map(formatMapName).join(', ')}, played {playedMaps.map(formatMapName).join(', ')}.
        </p>
      )}

      {match.instructions.length > 0 && match.played.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-medium text-slate-800">Were the instructions followed?</h3>
          {match.instructions.map((instruction, index) => (
            <div key={`${instruction.side}-${instruction.text}`} className="flex flex-wrap items-center justify-between gap-3">
              <span>
                <span className="mr-2 text-xs text-slate-400">{SIDE_LABELS[instruction.side]}</span>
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
                      instruction.followed === followed ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 text-slate-700 disabled:opacity-40'
                    }`}
                  >
                    {followed ? 'Yes' : 'No'}
                  </button>
                ))}
              </span>
            </div>
          ))}
        </div>
      )}

      {match.played.map((played) => (
        <div key={played.demoId} className="space-y-2">
          <h3 className="font-medium text-slate-800">
            {formatMapName(played.mapName)}: {played.ownScore} to {played.opponentScore}
          </h3>
          {renderComparisons(played)}
        </div>
      ))}

      {shown && <RoundsDialog title={shown.title} rounds={shown.rounds} seconds={shown.seconds} onClose={() => setShown(null)} />}
    </div>
  )
}
