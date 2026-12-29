import { useNavigate } from 'react-router-dom'
import { SIDE_LABELS } from '../lib/rounds'
import type { DemoReview, Side } from '../types'
import { tr } from '../lib/i18n'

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
      aria-label={tr('Save this round as a strat')}
      value=""
      onChange={(event) => {
        const { teamId, side } = options[Number(event.target.value)]
        navigate(`/teams/${teamId}/strats/new?${new URLSearchParams({ demo: demoId, round: String(round), side })}`)
      }}
      className="field"
    >
      <option value="" disabled>
        {tr('Save as a strat')}
      </option>
      {options.map((option, index) => (
        <option key={`${option.teamId}-${option.side}`} value={index}>
          {tr(option.opponent ? '{side} side, in the book on {team}' : '{side} side, in the book of {team}', { side: SIDE_LABELS[option.side], team: option.teamName })}
        </option>
      ))}
    </select>
  )
}
