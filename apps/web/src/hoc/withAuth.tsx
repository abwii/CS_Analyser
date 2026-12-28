import type { ComponentType } from 'react'
import { Navigate } from 'react-router-dom'
import { getSessionToken, isAdmin } from '../lib/auth'

export function withAuth<P extends object>(Component: ComponentType<P>, adminOnly = false): ComponentType<P> {
  return function ProtectedComponent(props: P) {
    if (adminOnly ? !isAdmin() : !getSessionToken()) {
      return <Navigate to="/login" replace />
    }
    return <Component {...props} />
  }
}
