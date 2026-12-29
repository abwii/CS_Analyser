import { useLocation, useParams } from 'react-router-dom'
import { PageError } from '../components/PageState'
import { VetoBoard } from '../components/VetoBoard'
import { getVetoTeam } from '../lib/auth'
import { buildWebSocketUrl } from '../lib/ws'
import { tr } from '../lib/i18n'

export function VetoPage() {
  const { sessionId } = useParams<{ sessionId: string }>()
  const token = useLocation().hash.slice(1)
  const localTeam = getVetoTeam(token)

  if (!sessionId || !localTeam) {
    return <PageError message={tr('This veto link is incomplete. Ask for the full link again.')} />
  }

  const query = new URLSearchParams({ sessionId, token })
  return <VetoBoard wsUrl={buildWebSocketUrl(`/veto/ws?${query}`)} localTeam={localTeam} />
}
