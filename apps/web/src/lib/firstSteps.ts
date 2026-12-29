import type { Team } from '../types'
import { tr } from './i18n'

export interface Step {
  title: string
  text: string
  /** What the link says, and where it goes. */
  action: string
  path: string
  done: boolean
}

/** Players of a side in a match. */
const LINEUP = 5

/** The way from a new account to a first analysis. */
export function firstSteps({ teams, canCreateTeams, demoCount }: { teams: Team[]; canCreateTeams: boolean; demoCount: number }): Step[] {
  const team = ownTeam(teams)
  return [
    {
      title: canCreateTeams ? tr('Create your team') : tr('Join your team'),
      text: canCreateTeams
        ? tr('Its demos and opponents stay between its members. If your captain already made it, ask for the invitation link instead.')
        : tr('Open the invitation link your captain sends you. Without a team, ask the administrator of this site to create it.'),
      action: tr('Teams'),
      path: '/teams',
      done: team !== undefined,
    },
    {
      title: tr('Add your players'),
      text: tr('Paste their SteamIDs or Steam profile links with "Edit". Three of them on a side are enough to recognise the team in a demo.'),
      action: tr('Edit the roster'),
      path: '/teams',
      done: team !== undefined && team.members.length >= LINEUP,
    },
    {
      title: tr('Send a demo'),
      text: tr('Download it from the match page of your competition or FACEIT, or in the game from Watch, Your Matches. It is ready within a few minutes.'),
      action: tr('Send demos'),
      path: '/demos',
      done: demoCount > 0,
    },
    {
      title: tr('Read the result'),
      text: tr('The team page shows three strengths and three things to work on, each with the rounds to watch.'),
      action: tr('Open the team'),
      path: team ? `/teams/${team.id}` : '/teams',
      done: false,
    },
  ]
}

/** The team the home page is about: the first one the person belongs to. */
export function ownTeam(teams: Team[]): Team | undefined {
  return teams.find((team) => !team.ownerTeamId && team.role !== 'visitor')
}
