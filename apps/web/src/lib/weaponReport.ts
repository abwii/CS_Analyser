import type { WeaponGroupId, WeaponLine, WeaponReport, WeaponTally } from '../types'
import { weaponLabel } from './weapons'

export const GROUP_LABELS: Record<WeaponGroupId, string> = {
  all: 'All guns',
  rifle: 'Rifles',
  awp: 'AWP',
  pistol: 'Pistols',
  smg: 'SMGs',
  other: 'Other guns',
  none: 'No gun in hand',
}

export const DISTANCE_LABELS: Record<string, string> = {
  close: 'Under 12 m',
  medium: '12 to 22 m',
  long: 'Over 22 m',
}

export function duelsOf(tally: WeaponTally): number {
  return tally.won + tally.lost
}

/** A share, or null when it comes from too little to be read as one. */
export function shareOf(count: number, of: number, minSample: number): number | null {
  return of < minSample || of === 0 ? null : count / of
}

export function formatShare(count: number, of: number, minSample: number): string {
  const share = shareOf(count, of, minSample)
  return share === null ? `${count} of ${of}` : `${Math.round(share * 100)}%`
}

/** What the figures say, in plain words. */
export function describeWeapons(report: WeaponReport): string[] {
  const all = report.groups.find((group) => group.id === 'all')
  if (!all || report.duelMatches === 0) {
    return []
  }
  const line = (id: string) => all.weapons.find((weapon) => weapon.id === id) as WeaponLine
  const share = (tally: WeaponTally) => `${Math.round((tally.won / duelsOf(tally)) * 100)}% of ${duelsOf(tally)}`
  const sentences: string[] = []
  if (report.mostLost) {
    const { now } = line(report.mostLost)
    sentences.push(`Most duels are lost with the ${weaponLabel(report.mostLost)}: ${now.lost} lost and ${now.won} won.`)
  } else {
    sentences.push(`No weapon has the ${report.minSample} duels it takes to tell. Add matches or look further back.`)
  }
  if (report.weakest) {
    sentences.push(`The ${weaponLabel(report.weakest)} is the weak point: ${share(line(report.weakest).now)} duels won, clearly less than with the rest.`)
  }
  for (const group of report.groups) {
    if (group.id === 'all' || group.id === 'none') {
      continue
    }
    if (group.vsBefore) {
      sentences.push(`${GROUP_LABELS[group.id]}: ${group.vsBefore} than before (${share(group.now)} duels won, against ${share(group.before)}).`)
    }
    if (group.vsMates) {
      sentences.push(`${GROUP_LABELS[group.id]}: ${group.vsMates} than teammates (${share(group.now)} duels won, against ${share(group.mates)}).`)
    }
  }
  const unarmed = report.groups.find((group) => group.id === 'none')
  if (unarmed && unarmed.now.lost >= 5) {
    sentences.push(`${unarmed.now.lost} deaths with a knife, a grenade or the bomb in hand.`)
  }
  return sentences
}
