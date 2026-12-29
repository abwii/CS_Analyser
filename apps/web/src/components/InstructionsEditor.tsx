import { useState } from 'react'
import { SIDE_LABELS } from '../lib/rounds'
import type { MatchInstruction, Side } from '../types'
import { tr } from '../lib/i18n'

const SIDES: Side[] = ['t', 'ct']
const PER_SIDE = 3
const MAX_LENGTH = 200

const PLACEHOLDERS: Record<Side, string[]> = {
  t: [tr('Default for 30 seconds, then hit the site they rotate from'), tr('Smoke their AWP before taking mid'), ''],
  ct: [tr('Two players on the site they hit on full buys'), tr('Keep a flash for the retake'), ''],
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
      .catch((err: unknown) => setError(err instanceof Error ? err.message : tr('failed to save the instructions')))
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div className="grid gap-4 sm:grid-cols-2">
        {SIDES.map((side) => (
          <fieldset key={side} className="space-y-2">
            <legend className="font-medium text-ink">{tr('{side} side', { side: SIDE_LABELS[side] })}</legend>
            {draft[side].map((text, index) => (
              <input
                key={index}
                aria-label={tr('{side} instruction {index}', { side: SIDE_LABELS[side], index: index + 1 })}
                value={text}
                maxLength={MAX_LENGTH}
                placeholder={PLACEHOLDERS[side][index]}
                onChange={(event) => {
                  setSaved(false)
                  setDraft({ ...draft, [side]: draft[side].map((other, position) => (position === index ? event.target.value : other)) })
                }}
                className="block w-full field"
              />
            ))}
          </fieldset>
        ))}
      </div>
      {error && <p className="text-bad">{error}</p>}
      <button type="submit" className="btn btn-primary">
        {saved ? tr('Saved') : tr('Share with the team')}
      </button>
    </form>
  )
}
