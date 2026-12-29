import { apiDelete, apiGet, apiSend } from './client'
import type { DiscordSettings } from '../types'

export type DiscordChoice = Pick<DiscordSettings, 'demos' | 'matches' | 'notes'>

export function fetchDiscord(teamId: string): Promise<DiscordSettings> {
  return apiGet<DiscordSettings>(`/teams/${teamId}/discord`)
}

/** An empty address keeps the one already there. */
export function saveDiscord(teamId: string, webhookUrl: string, choice: DiscordChoice): Promise<void> {
  return apiSend<void>(`/teams/${teamId}/discord`, 'PUT', { webhookUrl, ...choice })
}

export function testDiscord(teamId: string): Promise<void> {
  return apiSend<void>(`/teams/${teamId}/discord/test`, 'POST', {})
}

export function deleteDiscord(teamId: string): Promise<void> {
  return apiDelete(`/teams/${teamId}/discord`)
}
