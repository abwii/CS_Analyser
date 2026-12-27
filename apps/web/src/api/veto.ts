import { apiSend } from './client'
import type { VetoChallenge, VetoChallengeInput } from '../types'

export function createVetoChallenge(input: VetoChallengeInput): Promise<VetoChallenge> {
  return apiSend<VetoChallenge>('/veto/challenges', 'POST', input)
}

/**
 * The token goes in the URL fragment, which browsers never send to a server:
 * it stays out of access logs and Referer headers.
 */
export function vetoPath(sessionId: string, token: string): string {
  return `/veto/${sessionId}#${token}`
}
