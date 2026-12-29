import { gzipSync } from 'node:zlib'

/**
 * Made-up matches between two made-up teams. The same numbers come out every
 * time, and no real demo or player is involved: Steam never gave IDs this low.
 */
export const HOME = ['76561190000000101', '76561190000000102', '76561190000000103', '76561190000000104', '76561190000000105']
export const RIVALS = ['76561190000000201', '76561190000000202', '76561190000000203', '76561190000000204', '76561190000000205']
export const SEASON = { competition: 'A league with a long name', name: 'Season 1' }
export const NOTE = 'Look at the timing of this peek'
export const PRACTICE = { goal: 'Trade the first death', title: 'Opening duels', detail: 'In pairs' }
export const GRENADE = { name: 'A grenade with a name that says everything', note: 'Aim at the corner' }
export const TEAM_NAMES = { home: 'The Quite Long Name Of A Home Team', rivals: 'Rivals With A Rather Long Name Too' }

// Steam allows 32 characters, and nothing forces a space in them.
const NICKNAMES = ['ThirtyTwoCharactersWithoutSpaces', 'Ace', 'A name with several short words', 'Echo', 'WWWWWWWWWWWWWWWW']
export const nameOf = (id: string) => (HOME.includes(id) ? NICKNAMES[HOME.indexOf(id)] : `Rival ${RIVALS.indexOf(id) + 1}`)

interface Spot {
  callout: string
  x: number
  y: number
  z: number
}

const spot = (callout: string, x: number, y: number, z = 0): Spot => ({ callout, x, y, z })

/** Where the radar of the game puts its corner, and the places used in the matches. */
export const MAPS = {
  de_mirage: {
    calibration: { x: -3230, y: 1713, scale: 5 },
    spots: [spot('TSpawn', 1200, -200), spot('Mid', -300, -700), spot('PalaceAlley', 300, -2000), spot('BombsiteA', -500, -2100), spot('BombsiteB', -2100, 250), spot('CTSpawn', -1700, -1700)],
  },
  de_nuke: {
    calibration: { x: -3453, y: 2887, scale: 7 },
    spots: [spot('TSpawn', -1900, -1000, -400), spot('Outside', 700, -2000, -400), spot('Lobby', -600, -900, -400), spot('BombsiteA', 600, -700, -400), spot('BombsiteB', 600, -900, -760), spot('CTSpawn', 2500, -400, -350)],
  },
}
export type MapName = keyof typeof MAPS

const ROUNDS = 20
const HALF = 12
const TICKS_PER_SECOND = 64
const FRAMES_PER_SECOND = 8
const WEAPONS = ['ak47', 'm4a1_silencer', 'awp', 'glock', 'usp_silencer', 'mp9']
const GRENADES = ['smoke', 'flash', 'he', 'molotov']

/** Numbers that look random, from a seed. */
function generator(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Row = Record<string, unknown>

export interface DemoData {
  demo: Row
  tables: Record<string, Row[]>
  replayKey: string
  replay: Buffer
}

/** The IDs are too large for the numbers of JavaScript, so they are written as text first. */
const withNumericIds = (value: unknown) => JSON.stringify(value).replace(/"(\w*steamid)":"(\d+)"/g, '"$1":$2')

const differences = (values: number[]) => values.map((value, index) => Math.round(value) - (index ? Math.round(values[index - 1]) : 0))

export function makeDemo(id: number, map: MapName, playedAt: string, matchType: string): DemoData {
  const random = generator(id)
  const pick = <T>(list: T[]): T => list[Math.floor(random() * list.length)]
  const between = (low: number, high: number) => low + random() * (high - low)
  const { spots } = MAPS[map]
  const near = (place: Spot) => ({ x: place.x + between(-120, 120), y: place.y + between(-120, 120), z: place.z })
  const everyone = [...HOME, ...RIVALS]
  const tables: Record<string, Row[]> = {
    demo_rounds: [], demo_kills: [], demo_grenades: [], demo_grenade_blinds: [], demo_player_rounds: [], player_positions: [], player_stats: [],
  }
  const shownKills: Row[] = []
  const parts: Buffer[] = []
  let killNumber = 0
  let grenadeNumber = 0
  let offset = 0
  const score = { home: 0, rivals: 0 }

  for (let round = 1; round <= ROUNDS; round++) {
    const homeAttacks = round <= HALF
    const attackers = homeAttacks ? HOME : RIVALS
    const defenders = homeAttacks ? RIVALS : HOME
    const sideOf = (player: string) => (attackers.includes(player) ? 'attack' : 'defense')
    const attackWins = random() < 0.5
    const planted = attackWins || random() < 0.3
    const site = pick(['A', 'B'])
    const duration = between(50, 100)
    const pistol = round === 1 || round === HALF + 1
    const buy = () => (pistol ? 'pistol' : pick(['eco', 'force', 'full', 'full', 'full']))
    const replayKills: Row[] = []
    const replayGrenades: Row[] = []
    const died = new Map<string, number>()
    const winners = attackWins ? attackers : defenders
    const losers = attackWins ? defenders : attackers

    // The losers fall one after the other, and sometimes take someone along.
    let seconds = between(15, 25)
    for (const [index, loser] of losers.entries()) {
      const duels: [string, string][] = []
      let alive = winners.filter((player) => !died.has(player))
      if (index < 3 && random() < 0.5 && alive.length > 2) {
        const victim = pick(alive)
        duels.push([loser, victim])
        alive = alive.filter((player) => player !== victim)
      }
      duels.push([pick(alive), loser])
      for (const [attacker, victim] of duels) {
        const weapon = pick(WEAPONS)
        const headshot = random() < 0.4
        const from = pick(spots)
        const to = pick(spots)
        const [a, v] = [near(from), near(to)]
        const helpers = [...HOME, ...RIVALS].filter((player) => sideOf(player) === sideOf(attacker) && player !== attacker)
        const assister = random() < 0.3 ? pick(helpers) : null
        died.set(victim, seconds)
        killNumber++
        tables.demo_kills.push({
          demo_id: id, number: killNumber, round, seconds, weapon, headshot, flash_assist: false, assister_steamid: assister, victim_weapon: pick(WEAPONS),
          attacker_steamid: attacker, attacker_team: sideOf(attacker), attacker_x: a.x, attacker_y: a.y, attacker_z: a.z, attacker_callout: from.callout,
          victim_steamid: victim, victim_team: sideOf(victim), victim_x: v.x, victim_y: v.y, victim_z: v.z, victim_callout: to.callout,
        })
        shownKills.push({
          tick: Math.round((round * 120 + seconds) * TICKS_PER_SECOND), round, weapon, headshot,
          attacker_name: nameOf(attacker), attacker_steamid: attacker, victim_name: nameOf(victim), victim_steamid: victim,
        })
        replayKills.push({ seconds, attacker, victim, assister, flashAssist: false, weapon, headshot })
        seconds += between(2, 7)
      }
    }

    for (const player of [...HOME, ...RIVALS]) {
      const equipment = pistol ? 800 : Math.round(between(1500, 6000))
      tables.demo_player_rounds.push({
        demo_id: id, round, steamid: player, team: sideOf(player), equipment, money: Math.round(between(0, 4000)), unused_utility: Math.floor(random() * 3),
        primary_weapon: pistol ? null : pick(['AK-47', 'M4A1-S', 'AWP', 'MP9']), bursts: 6, still_bursts: 4, sights: 5, level_sights: 3,
      })
      const from = pick(spots)
      const to = pick(spots)
      const thrown = between(5, 14)
      const kind = pick(GRENADES)
      grenadeNumber++
      tables.demo_grenades.push({
        demo_id: id, number: grenadeNumber, round, kind, steamid: player, team: sideOf(player), damage: kind === 'he' ? 30 : 0,
        thrown_seconds: thrown, thrown_x: from.x, thrown_y: from.y, thrown_z: from.z, thrown_callout: from.callout,
        landed_seconds: thrown + 3, landed_x: to.x, landed_y: to.y, landed_z: to.z, landed_callout: to.callout,
        throw_style: 'stand', throw_strength: 'full', crouched: false, steady: true, from_x: from.x, from_y: from.y, from_z: from.z, pitch: -20, yaw: 90,
      })
      if (kind === 'flash') {
        tables.demo_grenade_blinds.push({ demo_id: id, number: grenadeNumber, steamid: pick(everyone.filter((other) => sideOf(other) !== sideOf(player))), seconds: 2, enemy: true })
      }
      replayGrenades.push({
        kind, thrower: player, side: sideOf(player) === 'attack' ? 't' : 'ct', blinds: [], path: null, endedSeconds: kind === 'smoke' ? thrown + 21 : null,
        thrown: { seconds: thrown, x: from.x, y: from.y, z: from.z }, landed: { seconds: thrown + 3, x: to.x, y: to.y, z: to.z },
      })
    }

    const frameCount = Math.floor(duration * FRAMES_PER_SECOND)
    const tracks = everyone.map((player) => {
      const start = near(sideOf(player) === 'attack' ? spots[0] : spots[5])
      const end = near(sideOf(player) === 'attack' ? spots[site === 'A' ? 3 : 4] : pick(spots))
      const frames = Math.min(frameCount, Math.floor((died.get(player) ?? duration) * FRAMES_PER_SECOND))
      const along = (from: number, to: number) => Array.from({ length: frames }, (_, frame) => from + ((to - from) * frame) / frameCount)
      const path = { x: along(start.x, end.x), y: along(start.y, end.y), z: along(start.z, end.z) }
      for (let frame = 0; frame < frames; frame += 5 * FRAMES_PER_SECOND) {
        const position = { x: path.x[frame], y: path.y[frame], z: path.z[frame] }
        const distance = (place: Spot) => Math.hypot(place.x - position.x, place.y - position.y)
        const callout = spots.reduce((best, place) => (distance(place) < distance(best) ? place : best)).callout
        const at = frame / FRAMES_PER_SECOND
        tables.player_positions.push({ demo_id: id, steamid: player, round, tick: Math.round((round * 120 + at) * TICKS_PER_SECOND), team: sideOf(player), ...position, round_seconds: at, callout })
      }
      return {
        steamid: player, side: sideOf(player) === 'attack' ? 't' : 'ct', from: 0, x: differences(path.x), y: differences(path.y), z: differences(path.z),
        yaw: differences(along(0, 180)), health: differences(along(100, 60)), weapon: differences(along(0, 0)),
      }
    })
    const plantedAt = planted ? duration * 0.6 : null
    const reason = attackWins ? pick(['bomb_exploded', 'ct_killed']) : planted ? 'bomb_defused' : pick(['t_killed', 'time_ran_out'])
    const content = gzipSync(JSON.stringify({
      round, framesPerSecond: FRAMES_PER_SECOND, frameCount, weapons: ['AK-47'], players: tracks, kills: replayKills, grenades: replayGrenades,
      bomb: plantedAt ? [{ seconds: plantedAt, state: 'planted', steamid: attackers[0], position: [spots[3].x, spots[3].y, spots[3].z] }] : [],
    }))
    tables.demo_rounds.push({
      demo_id: id, round, duration_seconds: duration, winner: attackWins ? 'attack' : 'defense', end_reason: reason, t_team_number: homeAttacks ? 2 : 3,
      bomb_site: planted ? site : null, bomb_planted_seconds: plantedAt, bomb_defused_seconds: reason === 'bomb_defused' ? duration : null,
      t_equipment: 20000, t_money: 5000, t_buy: buy(), ct_equipment: 21000, ct_money: 6000, ct_buy: buy(), replay_offset: offset, replay_length: content.length,
    })
    parts.push(content)
    offset += content.length
    score[homeAttacks === attackWins ? 'home' : 'rivals']++
  }

  for (const player of everyone) {
    const count = (key: string) => tables.demo_kills.filter((kill) => kill[key] === player).length
    const deaths = count('victim_steamid')
    tables.player_stats.push({
      demo_id: id, steamid: player, kpr: count('attacker_steamid') / ROUNDS, dpr: deaths / ROUNDS, kast: between(50, 85), impact: between(0.5, 1.5), adr: between(50, 110),
      rounds: ROUNDS, deaths, traded_deaths: Math.floor(deaths / 3), opening_kills: 2, opening_deaths: 2,
    })
  }

  const replayKey = `replays/${id}`
  return {
    demo: {
      id, s3_bucket: 'demos', s3_key: `uploads/${id}`, team_t_score: score.home, team_ct_score: score.rivals, winner: score.home > score.rivals ? 'T' : 'CT', map_name: map,
      players: withNumericIds(everyone.map((player) => ({ name: nameOf(player), steamid: player, team_number: HOME.includes(player) ? 2 : 3 }))),
      kills: withNumericIds(shownKills), played_at: playedAt, match_type: matchType, fingerprint: `made-up-${id}`, replay_key: replayKey,
    },
    tables,
    replayKey,
    replay: Buffer.concat(parts),
  }
}
