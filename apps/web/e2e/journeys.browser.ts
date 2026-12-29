import { expect } from '@playwright/test'
import { TEAM_NAMES } from './data.ts'
import { COMPUTER, PHONE, expectToFit, settled, signInAsAdmin, signInAsCaptain, test } from './site.ts'

for (const [device, viewport] of Object.entries({ phone: PHONE, computer: COMPUTER })) {
  test.describe(`on a ${device}`, () => {
    test.use({ viewport })

    test('someone who is not signed in is asked to, then an administrator gets in', async ({ page }) => {
      await page.goto('/teams/1')
      await expect(page.getByRole('link', { name: /Steam/ }).first()).toBeVisible()
      await expect(page.getByRole('heading', { name: TEAM_NAMES.home })).toHaveCount(0)
      await signInAsAdmin(page)
      await page.goto('/teams/1')
      await expect(page.getByRole('heading', { name: TEAM_NAMES.home })).toBeVisible()
    })

    test('a captain goes from the teams to the plan of an opponent', async ({ page }) => {
      await signInAsCaptain(page)
      await expectToFit(page)
      await page.goto('/teams')
      await page.getByRole('link', { name: TEAM_NAMES.home }).first().click()
      await expect(page.getByRole('heading', { name: TEAM_NAMES.home })).toBeVisible()
      await settled(page)
      await page.goto('/teams/2/scouting')
      await page.locator('a[href*="/teams/2/dossier/de_mirage"]').first().click()
      await settled(page)
      await expect(page.locator('h1')).toContainText('Mirage')
      await expectToFit(page)
    })

    test('a round plays on the radar, and the next one opens', async ({ page }) => {
      await signInAsCaptain(page)
      await page.goto('/demos/1/replay?round=1')
      await settled(page)
      const clock = page.getByRole('slider').first()
      const before = await clock.inputValue()
      await page.getByRole('button', { name: 'Play', exact: true }).click()
      await expect.poll(() => clock.inputValue()).not.toBe(before)
      await page.getByRole('button', { name: 'Pause', exact: true }).click()
      await page.goto('/demos/1/replay?round=2')
      await settled(page)
      await expectToFit(page)
    })

    test('two captains go through a veto', async ({ page, browser }) => {
      await page.goto('/veto')
      await page.getByLabel('Your team (starts)').fill('First')
      await page.getByLabel('Opponent').fill('Second')
      await page.getByRole('button', { name: 'Create veto' }).click()
      const invite = await page.getByLabel('Link for Second').inputValue()
      await page.getByRole('link', { name: 'Enter as First' }).click()
      const other = await browser.newPage({ viewport })
      await other.goto(invite)

      await expect(other.getByText('First bans a map')).toBeVisible()
      const captains = [page, other]
      const maps = await page.getByRole('list').last().getByRole('button').count()
      // Seven maps leave one to play: each turn, the captain whose turn it is bans one.
      for (let bans = 0; bans < maps - 1; bans++) {
        for (const captain of captains) {
          await expect(captain.getByRole('list', { name: 'Steps of the veto' }).getByRole('listitem').nth(bans)).toHaveAttribute('aria-current', 'step')
        }
        const turn = (await page.getByText('Your turn: ban a map').count()) ? page : other
        await expectToFit(turn)
        await turn.locator('button[aria-pressed="false"]:enabled').first().click()
        await turn.getByRole('button', { name: /^Ban / }).click()
      }
      for (const captain of captains) {
        await expect(captain.getByText('Your turn')).toHaveCount(0)
        await expectToFit(captain)
      }
      await other.close()
    })
  })
}
