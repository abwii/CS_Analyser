import { useState } from 'react'
import { tr } from '../lib/i18n'

/** A console command with the button that copies it. */
export function CopyCommand({ command, className = '' }: { command: string; className?: string }) {
  const [copied, setCopied] = useState<boolean | null>(null)

  function copy() {
    navigator.clipboard.writeText(command).then(
      () => setCopied(true),
      () => setCopied(false),
    )
  }

  return (
    <span className={`flex items-center gap-2 ${className}`}>
      <code className="min-w-0 flex-1 rounded bg-sunken px-2 py-1 text-xs break-words text-ink select-all">{command}</code>
      <button type="button" onClick={copy} className="btn btn-sm shrink-0">
        {copied ? tr('Copied') : copied === false ? tr('Select it') : tr('Copy')}
      </button>
    </span>
  )
}
