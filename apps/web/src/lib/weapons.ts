export type WeaponClass = 'rifle' | 'sniper' | 'smg' | 'heavy' | 'pistol' | 'other'

export const WEAPON_CLASS_LABELS: Record<WeaponClass, string> = {
  rifle: 'Rifles',
  sniper: 'Snipers',
  smg: 'SMGs',
  heavy: 'Shotguns and machine guns',
  pistol: 'Pistols',
  other: 'Knife, grenades and the rest',
}

/** Weapons as a kill names them. */
const WEAPONS: Record<string, [label: string, kind: WeaponClass]> = {
  ak47: ['AK-47', 'rifle'],
  m4a1: ['M4A4', 'rifle'],
  m4a1_silencer: ['M4A1-S', 'rifle'],
  galilar: ['Galil AR', 'rifle'],
  famas: ['FAMAS', 'rifle'],
  aug: ['AUG', 'rifle'],
  sg556: ['SG 553', 'rifle'],
  awp: ['AWP', 'sniper'],
  ssg08: ['SSG 08', 'sniper'],
  scar20: ['SCAR-20', 'sniper'],
  g3sg1: ['G3SG1', 'sniper'],
  mac10: ['MAC-10', 'smg'],
  mp9: ['MP9', 'smg'],
  mp7: ['MP7', 'smg'],
  mp5sd: ['MP5-SD', 'smg'],
  ump45: ['UMP-45', 'smg'],
  p90: ['P90', 'smg'],
  bizon: ['PP-Bizon', 'smg'],
  nova: ['Nova', 'heavy'],
  xm1014: ['XM1014', 'heavy'],
  mag7: ['MAG-7', 'heavy'],
  sawedoff: ['Sawed-Off', 'heavy'],
  negev: ['Negev', 'heavy'],
  m249: ['M249', 'heavy'],
  glock: ['Glock-18', 'pistol'],
  usp_silencer: ['USP-S', 'pistol'],
  hkp2000: ['P2000', 'pistol'],
  p250: ['P250', 'pistol'],
  elite: ['Dual Berettas', 'pistol'],
  fiveseven: ['Five-SeveN', 'pistol'],
  tec9: ['Tec-9', 'pistol'],
  cz75a: ['CZ75-Auto', 'pistol'],
  deagle: ['Desert Eagle', 'pistol'],
  revolver: ['R8 Revolver', 'pistol'],
  hegrenade: ['HE grenade', 'other'],
  inferno: ['Fire', 'other'],
  molotov: ['Molotov', 'other'],
  incgrenade: ['Incendiary', 'other'],
  flashbang: ['Flashbang', 'other'],
  smokegrenade: ['Smoke', 'other'],
  decoy: ['Decoy', 'other'],
  taser: ['Zeus', 'other'],
  planted_c4: ['Bomb', 'other'],
  c4: ['Bomb', 'other'],
}

export function weaponLabel(weapon: string): string {
  if (weapon === '') {
    return 'Unknown weapon'
  }
  return /^(knife|bayonet)/.test(weapon) ? 'Knife' : (WEAPONS[weapon]?.[0] ?? weapon)
}

export function weaponClass(weapon: string): WeaponClass {
  return WEAPONS[weapon]?.[1] ?? 'other'
}
