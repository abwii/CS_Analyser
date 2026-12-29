import type { Team } from '../types'
import { tr } from './i18n'

export interface TeamTab {
  label: string
  path: string
  active: boolean
}

/** Pages of a team, in the order they are useful. An opponent has no training. */
export function teamTabs(team: Pick<Team, 'id' | 'ownerTeamId'>, pathname: string): TeamTab[] {
  const root = `/teams/${team.id}`
  const pages = team.ownerTeamId
    ? [
        { label: tr('What to expect'), page: 'scouting' },
        { label: tr('Their strats'), page: 'strats' },
        { label: tr('Their numbers'), page: '' },
      ]
    : [
        { label: tr('Our game'), page: '' },
        { label: tr('Strat book'), page: 'strats' },
        { label: tr('Grenades'), page: 'grenades' },
        { label: tr('Training'), page: 'training' },
        { label: tr('Seasons'), page: 'seasons' },
        { label: tr('What opponents see'), page: 'scouting' },
      ]
  // A dossier, the openings and the duels are details of the scouting page, and so are the grenades and the quiz of an opponent.
  const details = team.ownerTeamId ? /^(dossier|openings|duels|grenades|quiz)$/ : /^(dossier|openings|duels)$/
  const section = pathname.slice(root.length + 1).split('/')[0].replace(details, 'scouting').replace(/^quiz$/, 'training')
  return pages.map(({ label, page }) => ({ label, path: page ? `${root}/${page}` : root, active: page === section }))
}
