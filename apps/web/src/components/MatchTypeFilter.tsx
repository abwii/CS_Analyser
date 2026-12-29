import { MATCH_TYPE_FILTERS } from '../lib/matchTypes'
import { tr } from '../lib/i18n'

export function MatchTypeFilter({ value, onChange }: { value: string; onChange: (types: string) => void }) {
  return (
    <select
      aria-label={tr('Match type')}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="field"
    >
      {MATCH_TYPE_FILTERS.map((filter) => (
        <option key={filter.value} value={filter.value}>
          {filter.label}
        </option>
      ))}
    </select>
  )
}
