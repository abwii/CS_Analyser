import { Link } from 'react-router-dom'
import { teamName } from '../lib/matchReport'
import type { MatchReport } from '../types'
import { percent, tr } from '../lib/i18n'

const COLUMNS = [
  { label: 'K', help: tr('Kills') },
  { label: 'D', help: tr('Deaths') },
  { label: 'A', help: tr('Assists') },
  { label: '+/-', help: tr('Kills minus deaths') },
  { label: 'ADR', help: tr('Damage per round. Usually 75, good at 87 or more') },
  { label: 'KAST', help: tr('Rounds with a kill, an assist, a survival or a traded death. Usually 74%') },
  { label: tr('First duels'), help: tr('First duels of a round, won and lost') },
  { label: tr('Rating'), help: tr('Overall level in this match, close to the HLTV 2.0 rating. 1.00 is average') },
]

function dash(value: number | null, format: (value: number) => string): string {
  return value === null ? '-' : format(value)
}

export function Scoreboard({ side, won }: { side: MatchReport['sides'][number]; won: boolean }) {
  return (
    <section className="card overflow-hidden">
      <header className="flex items-baseline justify-between gap-3 border-b border-line px-4 py-3">
        <h2 className="block-title">{teamName(side)}</h2>
        <p className={`text-sm font-medium ${won ? 'text-good' : 'text-muted'}`}>
          {won ? tr('Won, {score}', { score: side.score }) : side.score}
        </p>
      </header>
      <div className="overflow-x-auto">
        <table className="w-full text-right text-sm">
          <thead className="border-b border-line text-xs text-muted">
            <tr>
              <th className="w-full px-4 py-2 text-left font-medium">{tr('Player')}</th>
              {COLUMNS.map((column) => (
                <th key={column.label} className="min-w-16 whitespace-nowrap px-3 py-2 font-medium">
                  <abbr title={column.help} className="no-underline">
                    {column.label}
                  </abbr>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {side.players.map((player) => {
              const difference = player.kills - player.deaths
              return (
                <tr key={player.id}>
                  <th scope="row" className="px-4 py-2 text-left font-medium">
                    <Link to={`/players/${player.id}`} className="text-ink hover:underline">
                      {player.name}
                    </Link>
                  </th>
                  <td className="px-3 py-2 text-ink">{player.kills}</td>
                  <td className="px-3 py-2">{player.deaths}</td>
                  <td className="px-3 py-2">{player.assists}</td>
                  <td className={`px-3 py-2 ${difference > 0 ? 'text-good' : difference < 0 ? 'text-bad' : ''}`}>
                    {difference > 0 ? '+' : ''}
                    {difference}
                  </td>
                  <td className="px-3 py-2">{dash(player.adr, (value) => value.toFixed(0))}</td>
                  <td className="px-3 py-2">{dash(player.kast, (value) => percent(value))}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {player.openingKills} - {player.openingDeaths}
                  </td>
                  <td className="px-3 py-2 font-medium text-ink">{dash(player.rating, (value) => value.toFixed(2))}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function ScoreboardHelp() {
  return (
    <details className="text-xs text-body">
      <summary className="text-muted">{tr('What these numbers mean')}</summary>
      <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]">
        {COLUMNS.map((column) => (
          <div key={column.label} className="contents">
            <dt className="font-medium text-ink">{column.label}</dt>
            <dd>{column.help}.</dd>
          </div>
        ))}
      </dl>
    </details>
  )
}
