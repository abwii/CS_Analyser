import type { MatchType, UploadToken } from '../types'
import { API_BASE_URL, apiGet, apiSend } from './client'

export function fetchUploadTokens(): Promise<UploadToken[]> {
  return apiGet<UploadToken[]>('/account/upload-tokens')
}

/** Returns the connection code of the program: where to send, and the token. */
export async function createUploadToken(name: string, teamId: string, matchType: MatchType): Promise<string> {
  const { token } = await apiSend<{ token: string }>('/account/upload-tokens', 'POST', { name, teamId, matchType })
  return `${new URL(API_BASE_URL || '/', window.location.origin).href}#${token}`
}

export function deleteUploadToken(id: string): Promise<void> {
  return apiSend<void>(`/account/upload-tokens/${id}`, 'DELETE', undefined)
}
