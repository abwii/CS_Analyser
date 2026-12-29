import { useEffect, useRef, useState } from 'react'
import type { VetoActionType, VetoState } from '../types'
import { tr } from '../lib/i18n'

const RECONNECT_DELAY_MS = 3000

interface ActionPayload {
  action: VetoActionType
  map: string
}

interface ErrorMessage {
  error: string
}

function isErrorMessage(data: VetoState | ErrorMessage): data is ErrorMessage {
  return 'error' in data
}

export function useVetoSocket(wsUrl: string) {
  const [state, setState] = useState<VetoState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [connected, setConnected] = useState(false)
  const socketRef = useRef<WebSocket | null>(null)

  useEffect(() => {
    let stopped = false
    let retryTimer: ReturnType<typeof setTimeout> | undefined

    // The server sends the full state on every connection, so reconnecting
    // after a drop is enough to catch up on whatever was missed.
    function connect() {
      const socket = new WebSocket(wsUrl)
      socketRef.current = socket

      socket.onopen = () => {
        if (!stopped) {
          setConnected(true)
          setError(null)
        }
      }
      socket.onclose = () => {
        if (stopped) {
          return
        }
        setConnected(false)
        setError(tr('Not connected, retrying. If this lasts, the veto has expired: create a new one.'))
        retryTimer = setTimeout(connect, RECONNECT_DELAY_MS)
      }
      socket.onmessage = (event) => {
        if (stopped) {
          return
        }
        const data = JSON.parse(event.data as string) as VetoState | ErrorMessage
        if (isErrorMessage(data)) {
          setError(data.error)
          return
        }
        setError(null)
        setState(data)
      }
    }

    connect()

    return () => {
      stopped = true
      clearTimeout(retryTimer)
      socketRef.current?.close()
      socketRef.current = null
    }
  }, [wsUrl])

  function sendAction(action: ActionPayload) {
    const socket = socketRef.current
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(action))
    }
  }

  return { state, error, connected, sendAction }
}
