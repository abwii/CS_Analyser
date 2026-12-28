import { apiGet, apiSend } from './client'
import { getSteamToken } from '../lib/auth'
import type { Account } from '../types'

export function fetchAccount(): Promise<Account> {
  return apiGet<Account>('/account')
}

// Both are about the Steam account, even for an administrator signed in with
// both: they use its token on purpose.

export function fetchPlayerAccount(): Promise<Account> {
  return apiGet<Account>('/account', getSteamToken())
}

export function setProfilePublic(profilePublic: boolean): Promise<void> {
  return apiSend<void>('/account', 'PUT', { profilePublic }, getSteamToken())
}
