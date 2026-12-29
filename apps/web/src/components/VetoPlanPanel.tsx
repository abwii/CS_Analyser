import { describeMap } from '../lib/preparation'
import { formatMapName } from '../lib/rounds'
import { MapPhoto } from './MapPhoto'
import type { MatchPreparation } from '../types'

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
        <p className="text-xs text-amber-800">
          Only {match.ownMatches} of your own matches are in. Add yours too: the plan compares both teams.
        </p>
      )}
      {match.veto ? (
        <ol className="divide-y divide-slate-100 rounded border border-slate-200">
          {match.veto.steps.map((step, index) => (
            <li key={step.mapName} className={`flex flex-wrap items-baseline gap-x-3 px-3 py-1.5 ${step.ours ? 'bg-sky-50' : ''}`}>
              <span className="w-4 text-slate-400">{index + 1}</span>
              <span className="w-52 text-slate-900">
                {step.ours ? `You ${step.action}` : `${match.opponentName} should ${step.action}`}{' '}
                <span className="font-medium">{formatMapName(step.mapName)}</span>
              </span>
              <span className="text-xs text-slate-500">{describeMap(match, step.mapName)}</span>
            </li>
          ))}
          <li className="flex flex-wrap items-baseline gap-x-3 px-3 py-1.5">
            <span className="w-4 text-slate-400">{match.veto.steps.length + 1}</span>
            <span className="w-52 text-slate-900">
              {match.format === 'BO1' ? 'Left to play' : 'Third map'} <span className="font-medium">{formatMapName(match.veto.remaining)}</span>
            </span>
            <span className="text-xs text-slate-500">{describeMap(match, match.veto.remaining)}</span>
          </li>
        </ol>
      ) : (
        <p className="text-sm text-amber-800">This order of bans needs exactly 7 maps in the pool. Change the order in the match details.</p>
      )}
      <p className="text-xs text-slate-400">
        If they ban something else, keep to the same idea: ban the lowest map of the list below, pick the highest.
      </p>

      <table className="w-full text-left text-sm">
        <thead className="border-b border-slate-200 text-slate-500">
          <tr>
            <th className="py-1.5 font-medium">Map</th>
            <th className="py-1.5 font-medium">{match.teamName}</th>
            <th className="py-1.5 font-medium">{match.opponentName}</th>
            <th className="py-1.5 font-medium">In your favour</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {match.mapPlans.map((plan) => (
            <tr key={plan.mapName}>
              <td className="py-1.5 text-slate-900">
                <MapPhoto mapName={plan.mapName} className="mr-3 inline-block h-8 w-14 rounded align-middle" />
                {formatMapName(plan.mapName)}
              </td>
              {[plan.own, plan.opponent].map((record, index) => (
                <td key={index} className="py-1.5">
                  {record.matches === 0 ? <span className="text-slate-400">Never played</span> : `${record.wins} of ${record.matches} won`}
                </td>
              ))}
              <td className={`py-1.5 ${plan.edge > 0 ? 'text-emerald-700' : plan.edge < 0 ? 'text-red-700' : 'text-slate-500'}`}>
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
              {slots === 1 ? 'Map to play' : `Map ${slot + 1}`}
              <select
                value={match.maps[slot] ?? ''}
                // Maps are kept in order, without a gap.
                disabled={slot > match.maps.length}
                onChange={(event) => choose(slot, event.target.value)}
                className="ml-2 rounded border border-slate-300 bg-white px-2 py-1 disabled:opacity-40"
              >
                <option value="">Not known yet</option>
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
