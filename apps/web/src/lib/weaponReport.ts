import type { WeaponGroupId, WeaponLine, WeaponReport, WeaponTally } from '../types'
import { weaponLabel } from './weapons'
import { approximately, percent, tr } from './i18n'

export const GROUP_LABELS: Record<WeaponGroupId, string> = {
  all: tr('All guns'),
  rifle: tr('Rifles'),
  awp: 'AWP',
  pistol: tr('Pistols'),
  smg: tr('SMGs'),
  other: tr('Other guns'),
  none: tr('No gun in hand'),
}

export const DISTANCE_LABELS: Record<string, string> = {
  close: tr('Under 12 m'),
  medium: tr('12 to 22 m'),
  long: tr('Over 22 m'),
}

export function duelsOf(tally: WeaponTally): number {
  return tally.won + tally.lost
}

/** A share, or null when it comes from too little to be read as one. */
export function shareOf(count: number, of: number, minSample: number): number | null {
  return of < minSample || of === 0 ? null : count / of
}

/** Approximate when it comes from too little. A single case is only counted. */
export function formatShare(count: number, of: number, minSample: number): string {
  const share = shareOf(count, of, minSample)
  if (share !== null) {
    return percent(share * 100)
  }
  return of > 1 ? approximately((100 * count) / of) : tr('{count} of {of}', { count, of })
}

/** What the figures say, in plain words. */
export function describeWeapons(report: WeaponReport): string[] {
  const all = report.groups.find((group) => group.id === 'all')
  if (!all || report.duelMatches === 0) {
    return []
  }
  const line = (id: string) => all.weapons.find((weapon) => weapon.id === id) as WeaponLine
  const share = (tally: WeaponTally) => tr('{won}% of {tally}', { won: Math.round((tally.won / duelsOf(tally)) * 100), tally: duelsOf(tally) })
  const sentences: string[] = []
  if (report.mostLost) {
    const { now } = line(report.mostLost)
    sentences.push(tr('Most duels are lost with the {mostLost}: {lost} lost and {won} won.', { mostLost: weaponLabel(report.mostLost), lost: now.lost, won: now.won }))
  } else {
    sentences.push(tr('No weapon has the {minSample} duels it takes to tell. Add matches or look further back.', { minSample: report.minSample }))
  }
  if (report.weakest) {
    sentences.push(tr('The {weakest} is the weak point: {share} duels won, clearly less than with the rest.', { weakest: weaponLabel(report.weakest), share: share(line(report.weakest).now) }))
  }
  for (const group of report.groups) {
    if (group.id === 'all' || group.id === 'none') {
      continue
    }
    if (group.vsBefore) {
      sentences.push(tr(group.vsBefore === 'better' ? '{weapons}: better than before ({now} duels won, against {before}).' : '{weapons}: worse than before ({now} duels won, against {before}).', { weapons: GROUP_LABELS[group.id], now: share(group.now), before: share(group.before) }))
    }
    if (group.vsMates) {
      sentences.push(tr(group.vsMates === 'better' ? '{weapons}: better than teammates ({now} duels won, against {mates}).' : '{weapons}: worse than teammates ({now} duels won, against {mates}).', { weapons: GROUP_LABELS[group.id], now: share(group.now), mates: share(group.mates) }))
    }
  }
  const unarmed = report.groups.find((group) => group.id === 'none')
  if (unarmed && unarmed.now.lost >= 5) {
    sentences.push(tr('{lost} deaths with a knife, a grenade or the bomb in hand.', { lost: unarmed.now.lost }))
  }
  return sentences
}
