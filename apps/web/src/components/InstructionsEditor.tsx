import { useState } from 'react'
import { SIDE_LABELS } from '../lib/rounds'
import type { MatchInstruction, Side } from '../types'

const SIDES: Side[] = ['t', 'ct']
const PER_SIDE = 3
const MAX_LENGTH = 200

const PLACEHOLDERS: Record<Side, string[]> = {
  t: ['Default for 30 seconds, then hit the site they rotate from', 'Smoke their AWP before taking mid', ''],
  ct: ['Two players on the site they hit on full buys', 'Keep a flash for the retake', ''],
}

function toDraft(instructions: MatchInstruction[]): Record<Side, string[]> {
  const draft = (side: Side) => {
    const texts = instructions.filter((instruction) => instruction.side === side).map((instruction) => instruction.text)
    return Array.from({ length: PER_SIDE }, (_, index) => texts[index] ?? '')
  }
  return { t: draft('t'), ct: draft('ct') }
}

interface InstructionsEditorProps {
  instructions: MatchInstruction[]
  onSave: (instructions: MatchInstruction[]) => Promise<void>
}

export function InstructionsEditor({ instructions, onSave }: InstructionsEditorProps) {
  const [draft, setDraft] = useState(() => toDraft(instructions))
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    const next = SIDES.flatMap((side) =>
      draft[side]
        .map((text) => text.trim())
        .filter((text) => text !== '')
        // An instruction left as it was keeps its review.
        .map((text) => ({
          side,
          text,
          followed: instructions.find((instruction) => instruction.side === side && instruction.text === text)?.followed ?? null,
        })),
    )
    onSave(next)
      .then(() => {
        setSaved(true)
        setError(null)
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'failed to save the instructions'))
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="grid gap-4 sm:grid-cols-2">
        {SIDES.map((side) => (
          <fieldset key={side} className="space-y-2">
            <legend className="font-medium text-slate-800">{SIDE_LABELS[side]} side</legend>
            {draft[side].map((text, index) => (
              <input
                key={index}
                aria-label={`${SIDE_LABELS[side]} instruction ${index + 1}`}
                value={text}
                maxLength={MAX_LENGTH}
                placeholder={PLACEHOLDERS[side][index]}
                onChange={(event) => {
                  setSaved(false)
                  setDraft({ ...draft, [side]: draft[side].map((other, position) => (position === index ? event.target.value : other)) })
                }}
                className="block w-full rounded border border-slate-300 px-3 py-1.5 placeholder:text-slate-300"
              />
            ))}
          </fieldset>
        ))}
      </div>
      {error && <p className="text-red-600">{error}</p>}
      <button type="submit" className="rounded bg-slate-900 px-4 py-1.5 font-medium text-white">
        {saved ? 'Saved' : 'Share with the team'}
      </button>
    </form>
  )
}
