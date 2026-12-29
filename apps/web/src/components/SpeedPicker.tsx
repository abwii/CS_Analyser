import { tr } from '../lib/i18n'

const SPEEDS = [0.5, 1, 2, 4]

export function SpeedPicker({ speed, onChange }: { speed: number; onChange: (speed: number) => void }) {
  return (
    <span role="group" aria-label={tr('Speed')} className="flex overflow-hidden rounded border border-line-strong text-sm">
      {SPEEDS.map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={option === speed}
          onClick={() => onChange(option)}
          className={`px-2 py-1 ${option === speed ? 'bg-accent text-on-accent' : 'bg-surface text-body'}`}
        >
          {option}x
        </button>
      ))}
    </span>
  )
}
