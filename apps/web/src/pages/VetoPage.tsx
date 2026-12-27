import { useLocation, useParams } from 'react-router-dom'
import { VetoBoard } from '../components/VetoBoard'
import { getVetoTeam } from '../lib/auth'
import { buildWebSocketUrl } from '../lib/ws'

export function VetoPage() {
  const { sessionId } = useParams<{ sessionId: string }>()
  const token = useLocation().hash.slice(1)
  const localTeam = getVetoTeam(token)

  if (!sessionId || !localTeam) {
    return <div className="p-8 text-sm text-red-600">This veto link is incomplete. Ask for the full link again.</div>
  }

  const query = new URLSearchParams({ sessionId, token })
  return <VetoBoard wsUrl={buildWebSocketUrl(`/veto/ws?${query}`)} localTeam={localTeam} />
}
