import type { TeamMeasure, TeamMeasureId } from '../types'
import { tr } from './i18n'

/** What each measure counts, and the same thing said when it goes well or not. */
export const MEASURES: Record<TeamMeasureId, { label: string; help: string; good: string; bad: string }> = {
  openings: { label: tr('First kill'), help: tr('Rounds where the team gets the first kill'), good: tr('Gets the first kill'), bad: tr('Loses the first player') },
  advantage: { label: tr('5 against 4'), help: tr('Rounds won after the first kill'), good: tr('Turns a first kill into a round'), bad: tr('Wastes its 5 against 4') },
  disadvantage: { label: tr('4 against 5'), help: tr('Rounds won after losing the first player'), good: tr('Comes back from 4 against 5'), bad: tr('Folds after losing the first player') },
  trades: { label: tr('Deaths traded'), help: tr('Killer killed within 5 seconds'), good: tr('Trades its deaths'), bad: tr('Does not trade its deaths') },
  support: { label: tr('Deaths with a teammate near'), help: tr('Closest teammate within 25 metres'), good: tr('Stays together'), bad: tr('Dies alone, far from teammates') },
  after_plant_a: { label: tr('After the plant on A'), help: tr('Rounds won once the bomb is planted'), good: tr('Holds the bomb on A'), bad: tr('Loses after planting on A') },
  after_plant_b: { label: tr('After the plant on B'), help: tr('Rounds won once the bomb is planted'), good: tr('Holds the bomb on B'), bad: tr('Loses after planting on B') },
  retake_a: { label: tr('Retakes of A'), help: tr('CT rounds won after a plant'), good: tr('Retakes A'), bad: tr('Fails to retake A') },
  retake_b: { label: tr('Retakes of B'), help: tr('CT rounds won after a plant'), good: tr('Retakes B'), bad: tr('Fails to retake B') },
  clutch_a: { label: tr('Clutches, bomb on A'), help: tr('Rounds won with one player left'), good: tr('Wins clutches on A'), bad: tr('Loses clutches on A') },
  clutch_b: { label: tr('Clutches, bomb on B'), help: tr('Rounds won with one player left'), good: tr('Wins clutches on B'), bad: tr('Loses clutches on B') },
  clutch_no_bomb: { label: tr('Clutches, no plant'), help: tr('Rounds won with one player left'), good: tr('Wins clutches without a plant'), bad: tr('Loses clutches without a plant') },
  pistols: { label: tr('Pistols'), help: tr('Pistol rounds won'), good: tr('Wins pistols'), bad: tr('Loses pistols') },
  conversion: { label: tr('Round after a won pistol'), help: tr('Rounds won right after'), good: tr('Converts its pistols'), bad: tr('Wastes its won pistols') },
  against_ecos: { label: tr('Against ecos'), help: tr('Rounds won when only the opponent saves'), good: tr('Never loses to an eco'), bad: tr('Loses to ecos') },
  own_ecos: { label: tr('Own ecos'), help: tr('Rounds won while saving'), good: tr('Steals eco rounds'), bad: tr('Wins no eco') },
}

export function percentOf({ count, of }: Pick<TeamMeasure, 'count' | 'of'>): number {
  return of === 0 ? 0 : Math.round((100 * count) / of)
}
