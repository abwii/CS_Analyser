import { MATCH_TYPE_FILTERS } from '../lib/matchTypes'

export function MatchTypeFilter({ value, onChange }: { value: string; onChange: (types: string) => void }) {
  return (
    <select
      aria-label="Match type"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      className="rounded border border-slate-300 bg-white px-2 py-1 text-sm text-slate-700"
    >
      {MATCH_TYPE_FILTERS.map((filter) => (
        <option key={filter.value} value={filter.value}>
          {filter.label}
        </option>
      ))}
    </select>
  )
}
