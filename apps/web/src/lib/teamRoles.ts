import type { TeamRole } from '../types'

export const TEAM_ROLES: TeamRole[] = ['player', 'coach', 'captain']

export const ROLE_LABELS: Record<TeamRole, string> = {
  captain: 'Captain',
  coach: 'Coach',
  player: 'Player',
  visitor: 'Visitor',
}

/** Captains and coaches change things, players read. */
export function canManage(role: TeamRole): boolean {
  return role === 'captain' || role === 'coach'
}
