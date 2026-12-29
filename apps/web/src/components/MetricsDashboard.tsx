import { METRICS } from '../lib/statHelp'
import type { MetricId } from '../lib/statHelp'
import type { PlayerMetrics } from '../types'

interface MetricsDashboardProps {
  metrics: PlayerMetrics
}

function MetricTile({ id, value }: { id: MetricId; value: string }) {
  const { label, help, usual, good } = METRICS[id]
  return (
    <div className="card p-4">
      <p className="block-title">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-ink">{value}</p>
      <p className="mt-1 text-xs text-muted">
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
