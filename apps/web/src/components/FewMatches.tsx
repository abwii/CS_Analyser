import { tr, trCount } from '../lib/i18n'

/** From this many matches, chance weighs little enough to read the figures as they are. */
const RELIABLE_MATCHES = 5

/** Says that the figures below rest on little. Nothing once there are enough matches. */
export function FewMatches({ matches }: { matches: number }) {
  if (matches === 0 || matches >= RELIABLE_MATCHES) {
    return null
  }
  return (
    <p role="note" className="rounded-lg border border-warn-line bg-warn-soft px-4 py-3 text-sm text-warn">
      {trCount(matches, 'Approximate figures: they come from 1 match only.', 'Approximate figures: they come from {count} matches only.')}{' '}
      {tr('Use them to know which rounds to watch, not to decide. They can be trusted from {wanted} matches on. A share with ≈ comes from very few cases.', { wanted: RELIABLE_MATCHES })}
    </p>
  )
}
