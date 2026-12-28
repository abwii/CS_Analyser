import { useNavigate } from 'react-router-dom'
import { SIDE_LABELS } from '../lib/rounds'
import type { DemoReview, Side } from '../types'

interface SaveStratProps {
  demoId: string
  round: number
  books: DemoReview['books']
}

/** Sends the round being watched to the strat book of a team. */
export function SaveStrat({ demoId, round, books }: SaveStratProps) {
  const navigate = useNavigate()

  // The teams that played come first, on the side they had.
  const options = books.filter((book) => book.canManage).flatMap((book) => {
    const sides: Side[] = book.played ? [book.tRounds.includes(round) ? 't' : 'ct'] : ['t', 'ct']
    return sides.map((side) => ({ ...book, side }))
  })
  if (options.length === 0) {
    return null
  }

  return (
    <select
      aria-label="Save this round as a strat"
      value=""
      onChange={(event) => {
        const { teamId, side } = options[Number(event.target.value)]
        navigate(`/teams/${teamId}/strats/new?${new URLSearchParams({ demo: demoId, round: String(round), side })}`)
      }}
      className="rounded border border-slate-300 bg-white px-2 py-1 text-sm text-slate-700"
    >
      <option value="" disabled>
        Save as a strat
      </option>
      {options.map((option, index) => (
        <option key={`${option.teamId}-${option.side}`} value={index}>
          {SIDE_LABELS[option.side]} side, in the book {option.opponent ? 'on' : 'of'} {option.teamName}
        </option>
      ))}
    </select>
  )
}
