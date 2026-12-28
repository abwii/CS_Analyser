import { METRICS } from '../lib/statHelp'
import type { MetricId } from '../lib/statHelp'
import type { PlayerMetrics } from '../types'

interface MetricsDashboardProps {
  metrics: PlayerMetrics
}

function MetricTile({ id, value }: { id: MetricId; value: string }) {
  const { label, help, usual, good } = METRICS[id]
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-slate-900">{value}</p>
      <p className="mt-1 text-xs text-slate-500">
        {help}. Usually {usual}, good at {good}.
      </p>
    </div>
  )
}

export function MetricsDashboard({ metrics }: MetricsDashboardProps) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
      <MetricTile id="kpr" value={metrics.kpr.toFixed(2)} />
      <MetricTile id="dpr" value={metrics.dpr.toFixed(2)} />
      <MetricTile id="kast" value={`${metrics.kast.toFixed(1)}%`} />
      <MetricTile id="impact" value={metrics.impact.toFixed(2)} />
      <MetricTile id="adr" value={metrics.adr.toFixed(1)} />
    </div>
  )
}
