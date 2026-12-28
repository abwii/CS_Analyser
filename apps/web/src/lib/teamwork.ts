import type { TeamMeasure, TeamMeasureId } from '../types'

/** What each measure counts, and the same thing said when it goes well or not. */
export const MEASURES: Record<TeamMeasureId, { label: string; help: string; good: string; bad: string }> = {
  openings: { label: 'First kill', help: 'Rounds where the team gets the first kill', good: 'Gets the first kill', bad: 'Loses the first player' },
  advantage: { label: '5 against 4', help: 'Rounds won after the first kill', good: 'Turns a first kill into a round', bad: 'Wastes its 5 against 4' },
  disadvantage: { label: '4 against 5', help: 'Rounds won after losing the first player', good: 'Comes back from 4 against 5', bad: 'Folds after losing the first player' },
  trades: { label: 'Deaths traded', help: 'Killer killed within 5 seconds', good: 'Trades its deaths', bad: 'Does not trade its deaths' },
  support: { label: 'Deaths with a teammate near', help: 'Closest teammate within 25 metres', good: 'Stays together', bad: 'Dies alone, far from teammates' },
  after_plant_a: { label: 'After the plant on A', help: 'Rounds won once the bomb is planted', good: 'Holds the bomb on A', bad: 'Loses after planting on A' },
  after_plant_b: { label: 'After the plant on B', help: 'Rounds won once the bomb is planted', good: 'Holds the bomb on B', bad: 'Loses after planting on B' },
  retake_a: { label: 'Retakes of A', help: 'CT rounds won after a plant', good: 'Retakes A', bad: 'Fails to retake A' },
  retake_b: { label: 'Retakes of B', help: 'CT rounds won after a plant', good: 'Retakes B', bad: 'Fails to retake B' },
  clutch_a: { label: 'Clutches, bomb on A', help: 'Rounds won with one player left', good: 'Wins clutches on A', bad: 'Loses clutches on A' },
  clutch_b: { label: 'Clutches, bomb on B', help: 'Rounds won with one player left', good: 'Wins clutches on B', bad: 'Loses clutches on B' },
  clutch_no_bomb: { label: 'Clutches, no plant', help: 'Rounds won with one player left', good: 'Wins clutches without a plant', bad: 'Loses clutches without a plant' },
  pistols: { label: 'Pistols', help: 'Pistol rounds won', good: 'Wins pistols', bad: 'Loses pistols' },
  conversion: { label: 'Round after a won pistol', help: 'Rounds won right after', good: 'Converts its pistols', bad: 'Wastes its won pistols' },
  against_ecos: { label: 'Against ecos', help: 'Rounds won when only the opponent saves', good: 'Never loses to an eco', bad: 'Loses to ecos' },
  own_ecos: { label: 'Own ecos', help: 'Rounds won while saving', good: 'Steals eco rounds', bad: 'Wins no eco' },
}

export function percentOf({ count, of }: Pick<TeamMeasure, 'count' | 'of'>): number {
  return of === 0 ? 0 : Math.round((100 * count) / of)
}
