import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { MAX_OVERLAID, overlayPath } from '../lib/overlay'
import { replayPath } from '../lib/replay'
import { BUY_LABELS, SIDE_LABELS, formatClock } from '../lib/rounds'
import { MATCH_TYPE_LABELS } from '../lib/matchTypes'
import type { RoundReference } from '../types'

interface RoundsDialogProps {
  title: string
  rounds: RoundReference[]
  /** Moment of the round to watch, in seconds. Defaults to its start. */
  seconds?: number
  /** What to know about these rounds. */
  note?: string[]
  onClose: () => void
}

/** The rounds a figure comes from. */
export function RoundsDialog({ title, rounds, seconds, note = [], onClose }: RoundsDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(event) => {
        // Only the backdrop belongs to the dialog itself.
        if (event.target === dialog.current) {
          dialog.current.close()
        }
      }}
      className="m-auto w-full max-w-2xl rounded-lg border border-line p-0 shadow-xl bg-surface text-body backdrop:bg-black/50"
    >
      <div className="flex items-center justify-between gap-4 border-b border-line px-4 py-3">
        <h2 className="text-sm font-semibold text-ink">{title}</h2>
        <button type="button" onClick={() => dialog.current?.close()} className="text-sm text-muted hover:text-ink">
          Close
        </button>
      </div>
      {note.length > 0 && (
        <ul className="space-y-1 border-b border-line bg-sunken px-4 py-2 text-sm text-body">
          {note.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {rounds.length > 1 && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-3 text-sm text-body">
          <Link to={overlayPath(rounds, title, seconds)} className="btn btn-primary btn-sm">
            See them together on the map
          </Link>
          {rounds.length > MAX_OVERLAID && <span className="text-xs text-muted">The last {MAX_OVERLAID} of the {rounds.length}.</span>}
        </p>
      )}
      <table className="w-full text-left text-sm text-body">
        <thead className="border-b border-line text-muted">
          <tr>
            <th className="px-4 py-2 font-medium">Match</th>
            <th className="px-4 py-2 font-medium">Round</th>
            <th className="px-4 py-2 font-medium">Side</th>
            <th className="px-4 py-2 font-medium">Buy</th>
            <th className="px-4 py-2 font-medium">Against</th>
            <th className="px-4 py-2 font-medium">Result</th>
            <th className="px-4 py-2 font-medium">Length</th>
            <th className="px-4 py-2 font-medium">Replay</th>
          </tr>
        </thead>
        <tbody>
          {rounds.map((round) => (
            <tr key={`${round.demoId}-${round.round}`} className="border-b border-line last:border-0">
              <td className="px-4 py-2">
                {new Date(round.playedAt).toLocaleDateString()} <span className="text-muted">{MATCH_TYPE_LABELS[round.matchType]}</span>
              </td>
              <td className="px-4 py-2 text-ink">{round.round}</td>
              <td className="px-4 py-2">{SIDE_LABELS[round.side]}</td>
              <td className="px-4 py-2">{BUY_LABELS[round.buy]}</td>
              <td className="px-4 py-2">{BUY_LABELS[round.enemyBuy]}</td>
              <td className={`px-4 py-2 ${round.won ? 'text-good' : 'text-bad'}`}>{round.won ? 'Won' : 'Lost'}</td>
              <td className="px-4 py-2">{formatClock(round.durationSeconds)}</td>
              <td className="px-4 py-2">
                <Link to={replayPath(round.demoId, round.round, seconds)} className="underline">
                  Watch
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </dialog>
  )
}
