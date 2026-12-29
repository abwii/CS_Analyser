import type { TeamRole } from '../types'
import { tr } from './i18n'

export const TEAM_ROLES: TeamRole[] = ['player', 'coach', 'captain']

export const ROLE_LABELS: Record<TeamRole, string> = {
  captain: tr('Captain'),
  coach: tr('Coach'),
  player: tr('Player'),
  visitor: tr('Visitor'),
}

/** Captains and coaches change things, players read. */
export function canManage(role: TeamRole): boolean {
  return role === 'captain' || role === 'coach'
}
