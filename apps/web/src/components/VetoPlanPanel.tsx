import { describeMap } from '../lib/preparation'
import { formatMapName } from '../lib/rounds'
import { MapPhoto } from './MapPhoto'
import type { MatchPreparation } from '../types'
import { tr } from '../lib/i18n'

interface VetoPlanPanelProps {
  match: MatchPreparation
  /** Saves the maps to play. Absent for someone who can only read. */
  onChooseMaps?: (maps: string[]) => void
}

export function VetoPlanPanel({ match, onChooseMaps }: VetoPlanPanelProps) {
  const slots = match.format === 'BO1' ? 1 : 3

  function choose(slot: number, map: string) {
    const maps = Array.from({ length: slots }, (_, index) => (index === slot ? map : (match.maps[index] ?? '')))
    onChooseMaps?.(maps.filter((name) => name !== ''))
  }

  return (
    <div className="space-y-4">
      {match.ownMatches < match.wantedMatches && (
        <p className="text-xs text-warn">
          {tr('Only {ownMatches} of your own matches are in. Add yours too: the plan compares both teams.', { ownMatches: match.ownMatches })}
        </p>
      )}
      {match.veto ? (
        <ol className="divide-y divide-line rounded border border-line">
          {match.veto.steps.map((step, index) => (
            <li key={step.mapName} className={`flex flex-wrap items-baseline gap-x-3 px-3 py-1.5 ${step.ours ? 'bg-side-ct-soft' : ''}`}>
              <span className="w-4 text-muted">{index + 1}</span>
              <span className="w-52 text-ink">
                {step.ours ? tr(step.action === 'ban' ? 'You ban' : 'You pick') : tr(step.action === 'ban' ? '{opponentName} should ban' : '{opponentName} should pick', { opponentName: match.opponentName })}{' '}
                <span className="font-medium">{formatMapName(step.mapName)}</span>
              </span>
              <span className="text-xs text-muted">{describeMap(match, step.mapName)}</span>
            </li>
          ))}
          <li className="flex flex-wrap items-baseline gap-x-3 px-3 py-1.5">
            <span className="w-4 text-muted">{match.veto.steps.length + 1}</span>
            <span className="w-52 text-ink">
              {match.format === 'BO1' ? tr('Left to play') : tr('Third map')} <span className="font-medium">{formatMapName(match.veto.remaining)}</span>
            </span>
            <span className="text-xs text-muted">{describeMap(match, match.veto.remaining)}</span>
          </li>
        </ol>
      ) : (
        <p className="text-sm text-warn">{tr('This order of bans needs exactly 7 maps in the pool. Change the order in the match details.')}</p>
      )}
      <p className="text-xs text-muted">
        {tr('If they ban something else, keep to the same idea: ban the lowest map of the list below, pick the highest.')}
      </p>

      <table className="w-full text-left text-sm">
        <thead className="border-b border-line text-muted">
          <tr>
            <th className="py-1.5 font-medium">{tr('Map')}</th>
            <th className="py-1.5 font-medium">{match.teamName}</th>
            <th className="py-1.5 font-medium">{match.opponentName}</th>
            <th className="py-1.5 font-medium">{tr('In your favour')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {match.mapPlans.map((plan) => (
            <tr key={plan.mapName}>
              <td className="py-1.5 text-ink">
                <MapPhoto mapName={plan.mapName} className="mr-3 inline-block h-8 w-14 rounded align-middle" />
                {formatMapName(plan.mapName)}
              </td>
              {[plan.own, plan.opponent].map((record, index) => (
                <td key={index} className="py-1.5">
                  {record.matches === 0 ? <span className="text-muted">{tr('Never played')}</span> : tr('{wins} of {matches} won', { wins: record.wins, matches: record.matches })}
                </td>
              ))}
              <td className={`py-1.5 ${plan.edge > 0 ? 'text-good' : plan.edge < 0 ? 'text-bad' : 'text-muted'}`}>
                {plan.edge > 0 ? `+${plan.edge}` : plan.edge}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {onChooseMaps && (
        <div className="flex flex-wrap gap-3">
          {Array.from({ length: slots }, (_, slot) => (
            <label key={slot}>
              {slots === 1 ? tr('Map to play') : tr('Map {slot}', { slot: slot + 1 })}
              <select
                value={match.maps[slot] ?? ''}
                // Maps are kept in order, without a gap.
                disabled={slot > match.maps.length}
                onChange={(event) => choose(slot, event.target.value)}
                className="ml-2 field"
              >
                <option value="">{tr('Not known yet')}</option>
                {match.maps[slot] && !match.mapPlans.some((plan) => plan.mapName === match.maps[slot]) && (
                  <option value={match.maps[slot]}>{formatMapName(match.maps[slot])}</option>
                )}
                {match.mapPlans
                  .filter((plan) => plan.mapName === match.maps[slot] || !match.maps.includes(plan.mapName))
                  .map((plan) => (
                    <option key={plan.mapName} value={plan.mapName}>
                      {formatMapName(plan.mapName)}
                    </option>
                  ))}
              </select>
            </label>
          ))}
        </div>
      )}
    </div>
  )
}
