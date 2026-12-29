import { readFileSync } from 'node:fs'
import { expect } from '@playwright/test'
import { HOME, RIVALS } from './data.ts'
import { COMPUTER, PHONE, expectToFit, settled, signInAsAdmin, signInAsCaptain, test } from './site.ts'

type Viewer = 'visitor' | 'captain' | 'admin'

/** Every route of the site, with a page that has something to show. */
const PAGES: { route: string; path: string; viewer: Viewer }[] = [
  { route: '/', path: '/', viewer: 'visitor' },
  { route: '/', path: '/', viewer: 'captain' },
  { route: '/login', path: '/login', viewer: 'visitor' },
  { route: '/admin', path: '/admin', viewer: 'admin' },
  { route: '/demos', path: '/demos', viewer: 'captain' },
  { route: '/demos', path: '/demos', viewer: 'admin' },
  { route: '/veto', path: '/veto', viewer: 'visitor' },
  { route: '/teams', path: '/teams', viewer: 'captain' },
  { route: '/join/:token', path: '/join/anything', viewer: 'captain' },
  { route: '/teams/:teamId', path: '/teams/1', viewer: 'captain' },
  { route: '/teams/:teamId', path: '/teams/2', viewer: 'captain' },
  { route: '/teams/:teamId/scouting', path: '/teams/2/scouting', viewer: 'captain' },
  { route: '/teams/:teamId/dossier/:mapName', path: '/teams/2/dossier/de_mirage', viewer: 'captain' },
  { route: '/teams/:teamId/dossier/:mapName', path: '/teams/2/dossier/de_nuke', viewer: 'captain' },
  { route: '/teams/:teamId/training', path: '/teams/1/training', viewer: 'captain' },
  { route: '/teams/:teamId/training/:practiceId', path: '/teams/1/training/1', viewer: 'captain' },
  { route: '/teams/:teamId/seasons', path: '/teams/1/seasons', viewer: 'captain' },
  { route: '/teams/:teamId/openings/:mapName', path: '/teams/1/openings/de_mirage', viewer: 'captain' },
  { route: '/teams/:teamId/duels/:mapName', path: '/teams/1/duels/de_mirage', viewer: 'captain' },
  { route: '/teams/:teamId/grenades/:mapName?', path: '/teams/1/grenades/de_mirage', viewer: 'captain' },
  { route: '/teams/:teamId/quiz/:mapName?', path: '/teams/2/quiz/de_mirage', viewer: 'captain' },
  { route: '/teams/:teamId/strats', path: '/teams/1/strats?map=de_mirage', viewer: 'captain' },
  { route: '/teams/:teamId/strats/sheet', path: '/teams/1/strats/sheet?map=de_mirage', viewer: 'captain' },
  { route: '/teams/:teamId/strats/new', path: '/teams/1/strats/new?map=de_mirage', viewer: 'captain' },
  { route: '/teams/:teamId/strats/:stratId', path: '/teams/1/strats/1', viewer: 'captain' },
  { route: '/matches', path: '/matches', viewer: 'captain' },
  { route: '/teams/:teamId/matches/:matchId', path: '/teams/1/matches/1', viewer: 'captain' },
  { route: '/review', path: '/review', viewer: 'captain' },
  { route: '/demos/:demoId', path: '/demos/1', viewer: 'captain' },
  { route: '/demos/:demoId/replay', path: '/demos/1/replay?round=2', viewer: 'captain' },
  { route: '/overlay', path: '/overlay?rounds=1.1.t+1.2.t+2.3.t', viewer: 'captain' },
  { route: '/players/:playerId', path: `/players/${HOME[0]}`, viewer: 'captain' },
  { route: '/compare/:playerAId/:playerBId', path: `/compare/${HOME[0]}/${RIVALS[0]}`, viewer: 'captain' },
  { route: '/legal', path: '/legal', viewer: 'visitor' },
  { route: '*', path: '/nothing-here', viewer: 'visitor' },
]

/** Measured along the journeys, since they need a link that was just made. */
const ELSEWHERE = ['/auth/steam/callback', '/veto/:sessionId']

test('every route of the site is measured', () => {
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
  const routes = [...app.matchAll(/<Route path="([^"]+)"/g)].map((match) => match[1])
  expect(routes.length).toBeGreaterThan(20)
  expect(new Set([...PAGES.map((page) => page.route), ...ELSEWHERE])).toEqual(new Set(routes))
})

for (const { path, viewer } of PAGES) {
  test(`${path} fits a phone and a computer (${viewer})`, async ({ page }) => {
    if (viewer === 'captain') {
      await signInAsCaptain(page)
    } else if (viewer === 'admin') {
      await signInAsAdmin(page)
    }
    for (const size of [PHONE, COMPUTER]) {
      await page.setViewportSize(size)
      await page.goto(path)
      await settled(page)
      await expectToFit(page)
    }
  })
}
