import { useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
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
      className="m-auto w-full max-w-2xl rounded-lg border border-slate-200 p-0 shadow-xl backdrop:bg-slate-900/40"
    >
      <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        <button type="button" onClick={() => dialog.current?.close()} className="text-sm text-slate-500 hover:text-slate-900">
          Close
        </button>
      </div>
      {note.length > 0 && (
        <ul className="space-y-1 border-b border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-700">
          {note.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <table className="w-full text-left text-sm text-slate-600">
        <thead className="border-b border-slate-200 text-slate-500">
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
            <tr key={`${round.demoId}-${round.round}`} className="border-b border-slate-100 last:border-0">
              <td className="px-4 py-2">
                {new Date(round.playedAt).toLocaleDateString()} <span className="text-slate-400">{MATCH_TYPE_LABELS[round.matchType]}</span>
              </td>
              <td className="px-4 py-2 text-slate-900">{round.round}</td>
              <td className="px-4 py-2">{SIDE_LABELS[round.side]}</td>
              <td className="px-4 py-2">{BUY_LABELS[round.buy]}</td>
              <td className="px-4 py-2">{BUY_LABELS[round.enemyBuy]}</td>
              <td className={`px-4 py-2 ${round.won ? 'text-emerald-700' : 'text-red-700'}`}>{round.won ? 'Won' : 'Lost'}</td>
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
