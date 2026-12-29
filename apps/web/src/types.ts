export interface User {
  id: string
  email: string
  role: string
  createdAt: string
}

export interface PaginatedUsers {
  users: User[]
  total: number
  page: number
  pageSize: number
}

export interface CompetitiveMap {
  id: string
  name: string
  active: boolean
  imageUrl?: string
  bounds?: WorldBounds
  /** Such a map needs a second radar image. */
  hasLowerLevel: boolean
  lowerImageUrl?: string
  /** Nobody uploaded an image: this one comes from the game. */
  imageFromGame: boolean
}

export interface Team {
  id: string
  name: string
  members: string[]
  /** Team that follows this one as an opponent. */
  ownerTeamId: string | null
  /** What the signed-in person can do with it. */
  role: TeamRole
  /** Anyone signed in can look at it. */
  example: boolean
}

/** A visitor only looks at the example team. */
export type TeamRole = 'captain' | 'coach' | 'player' | 'visitor'

export interface TeamMember {
  playerId: string
  name: string
  /** Null for someone who is only in the roster. */
  role: TeamRole | null
}

export interface TeamInvite {
  token: string
  expiresAt: string
}

export interface JoinedTeam {
  id: string
  name: string
  role: TeamRole
}

export interface Account {
  admin: boolean
  playerId: string | null
  profilePublic: boolean
  canCreateTeams: boolean
  /** The player erased their data: the demos sent since then hide them. */
  erased: boolean
}

export interface PlayerSearchResult {
  playerId: string
  name: string
}

export interface TeamRecord {
  matches: number
  wins: number
  losses: number
  draws: number
}

export interface TeamMapRecord extends TeamRecord {
  mapName: string
}

export interface TeamPlayerLine extends RadarPlayerData {
  member: boolean
  matches: number
}

export interface TeamDashboard {
  id: string
  name: string
  record: TeamRecord
  averages: PlayerMetrics | null
  maps: TeamMapRecord[]
  players: TeamPlayerLine[]
}

export interface MapScouting extends TeamMapRecord {
  tendency: 'preferred' | 'avoided' | 'neutral' | 'unknown'
  pickProbability: number
}

export interface TeamScouting {
  id: string
  name: string
  matches: number
  reliable: boolean
  maps: MapScouting[]
  players: TeamPlayerLine[]
}

export interface QueueSize {
  size: number
}

export type VetoFormat = 'BO1' | 'BO3'

export type VetoActionType = 'ban' | 'pick'

export interface VetoEntry {
  team: string
  map: string
  action: VetoActionType
}

/** Who bans when in a best of one. */
export type VetoOrder = 'alternate' | 'esl' | 'major'

export interface VetoChallengeInput {
  format: VetoFormat
  order: VetoOrder
  teamA: string
  teamB: string
}

export interface VetoChallenge {
  sessionId: string
  teamAToken: string
  teamBToken: string
}

export interface VetoMove {
  team: string
  action: VetoActionType
}

export interface VetoState {
  sessionId: string
  format: VetoFormat
  teamA: string
  teamB: string
  /** The whole pool, in an order that never changes. */
  maps: string[]
  availableMaps: string[]
  /** Every move of the veto, those already made included. */
  moves: VetoMove[]
  currentTurn: string
  nextAction?: VetoActionType
  history: VetoEntry[]
  deciderMap?: string
  completed: boolean
}

export interface Point2D {
  x: number
  y: number
  z?: number
}

export interface WorldBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

export interface CanvasSize {
  width: number
  height: number
}

export interface PlayerMetrics {
  kpr: number
  dpr: number
  kast: number
  impact: number
  adr: number
}

export interface PlayerMap {
  name: string
  imageUrl: string
  bounds: WorldBounds
}

export interface PlayerProfile {
  playerId: string
  playerName: string
  metrics: PlayerMetrics
}

export type Side = 't' | 'ct'

/** Part of a round, in seconds since the end of the freeze time. */
export interface RoundPeriod {
  from?: number
  to?: number
}

export interface PlayerPositions {
  maps: string[]
  map: PlayerMap
  points: Point2D[]
}

export type HabitRule =
  | 'kast'
  | 'damage'
  | 'survival'
  | 'trades'
  | 'openings'
  | 'setups'
  | 'flashes'
  | 'flash_kills'
  | 'team_flashes'
  | 'utility_damage'
  | 'unused_utility'
  | 'buys'
  | 'stopping'

export interface HabitVerdict {
  rule: HabitRule
  kind: 'good' | 'bad'
  label: string
  value: number
  threshold: number
  unit: string
  /** It comes from less than what it takes to conclude. */
  approximate: boolean
  /** Rounds that explain it, by position in the list of the habits. */
  rounds: number[]
}

export interface HabitMatch {
  demoId: string
  mapName: string
  playedAt: string
  verdicts: HabitVerdict[]
}

export interface PlayerHabits {
  overall: HabitVerdict[]
  matches: HabitMatch[]
  rounds: RoundReference[]
}

/** A and B are the sites. Back is an attack that shows up on one side and ends on the other. */
export type QuizAnswer = 'A' | 'B' | 'back'

export interface QuizQuestion extends RoundReference {
  answer: QuizAnswer
  /** Where the attack ends. */
  site: 'A' | 'B'
  /** What the application says, empty when it cannot tell. */
  guess: 'A' | 'B' | ''
  /** When the outcome is known, in seconds. */
  until: number
}

export interface QuizSeries {
  stopSeconds: number
  /** Rounds the series is drawn from. */
  available: number
  questions: QuizQuestion[]
}

export type WeaponGroupId = 'all' | 'rifle' | 'awp' | 'pistol' | 'smg' | 'other' | 'none'
/** Empty when the samples are too small or luck explains the gap. */
export type WeaponComparison = 'better' | 'worse' | ''

export interface WeaponTally {
  kills: number
  headshots: number
  won: number
  lost: number
}

export interface WeaponLine {
  id: string
  now: WeaponTally
  before: WeaponTally
  mates: WeaponTally
  vsBefore: WeaponComparison
  vsMates: WeaponComparison
  /** Positions in the rounds of the report. */
  wonRounds: number[]
  lostRounds: number[]
}

export interface WeaponGroup extends WeaponLine {
  id: WeaponGroupId
  weapons: WeaponLine[]
  distances: WeaponLine[]
}

export interface WeaponReport {
  minSample: number
  matches: number
  beforeMatches: number
  /** Matches that tell what each victim held. */
  duelMatches: number
  groups: WeaponGroup[]
  mostLost: string
  weakest: string
  rounds: RoundReference[]
}

export interface MatchPerformance {
  demoId: string
  mapName: string
  playedAt: string
  winner?: string
  teamTScore: number
  teamCtScore: number
  metrics: PlayerMetrics
}

export interface PaginatedMatches {
  matches: MatchPerformance[]
  total: number
  page: number
  pageSize: number
}

export interface RadarPlayerData {
  playerId: string
  playerName: string
  metrics: PlayerMetrics
}

export interface PlayerComparison {
  playerA: RadarPlayerData
  playerB: RadarPlayerData
}

export interface RadarAxisConfig {
  key: keyof PlayerMetrics
  label: string
  min: number
  max: number
}

export interface RadarPoint {
  x: number
  y: number
}

export interface LoginCredentials {
  email: string
  password?: string
}

export interface LoginResponse {
  token: string
  expiresAt: string
}

export interface FaceitMapStats {
  map: string
  matchesPlayed: number
  wins: number
  winRate: number
  avgKills: number
  avgDeaths: number
}

export interface FaceitStats {
  available: boolean
  faceitNickname?: string
  byMap: FaceitMapStats[]
}

export interface FaceitRecentMatch {
  matchId: string
  map: string
  won: boolean
  demoAvailable: boolean
}

export interface FaceitRecentMatches {
  available: boolean
  faceitNickname?: string
  matches: FaceitRecentMatch[]
}

export interface SteamSummary {
  available: boolean
  personaName?: string
  avatarUrl?: string
}

export type MatchType = 'official' | 'scrim' | 'matchmaking'

export interface DemoDetailsInput {
  playedAt: string
  matchType: MatchType
  /** Administrators only. */
  sharedWith?: string[]
  /** Seasons of the teams the viewer manages. Left alone when missing. */
  seasonIds?: string[]
}

export interface SeasonInput {
  competition: string
  /** Tells one season of a competition from another. */
  name: string
  /** Days, such as 2026-01-31. */
  startsOn: string
  endsOn: string
  /** Files the officials already played on these dates. */
  fill?: boolean
}

export interface Season extends SeasonInput {
  id: string
  /** The team itself, never an opponent. */
  teamId: string
  /** Demos of the season, whoever played them. */
  matches: number
}

export interface SeasonMatch {
  demoId: string
  mapName: string
  playedAt: string
  ownScore: number
  opponentScore: number
  /** Empty when nobody tagged it. */
  opponent: string
}

export interface SeasonReport extends Season {
  results: SeasonMatch[]
}

export interface DemoUpload {
  id: string
  fileName: string
  status: 'queued' | 'processing' | 'processed' | 'duplicate' | 'failed'
  error: string | null
  demoId: string | null
  createdAt: string
}

export interface Demo {
  id: string
  mapName: string
  winner: string
  teamTScore: number
  teamCtScore: number
  playerCount: number
  playedAt: string
  matchType: MatchType
  /** Ids of the viewer's teams that can see the demo. */
  sharedWith: string[]
  seasons: { id: string; teamId: string; name: string }[]
  canManage: boolean
  /** When the original file was removed. Without it, the demo cannot be processed again. */
  fileDeletedAt: string | null
  t: DemoSide
  ct: DemoSide
}

export interface DemoSide {
  players: string[]
  teams: DemoTeam[]
}

export interface DemoTeam {
  id: string
  name: string
  source: 'manual' | 'roster'
}

export interface DemoTeamsInput {
  t: string | null
  ct: string | null
}

export interface PaginatedDemos {
  demos: Demo[]
  total: number
  page: number
  pageSize: number
}

export interface StorageRoom {
  files: number
  bytes: number
}

export interface StorageUsage {
  demos: StorageRoom
  replays: StorageRoom
  images: StorageRoom
  /** Demos whose original file is gone. */
  removed: number
  /** How long original files are kept, 0 for ever. */
  days: number
}

/** A computer that can send demos by itself. */
export interface UploadToken {
  id: string
  name: string
  teamId: string
  teamName: string
  matchType: MatchType
  createdAt: string
  lastUsedAt: string | null
}

export interface UploadResult {
  bucket: string
  key: string
}

export interface DemoProcessedEvent {
  status: 'processed' | 'duplicate' | 'failed'
  demoId: string | null
  bucket: string
  key: string
  mapName: string | null
  playerCount: number
}

export type Buy = 'pistol' | 'eco' | 'force' | 'full'

export type GrenadeKind = 'smoke' | 'flash' | 'he' | 'molotov'

/** A round a figure comes from, seen from the team. */
export interface RoundReference {
  demoId: string
  round: number
  playedAt: string
  matchType: MatchType
  side: Side
  buy: Buy
  enemyBuy: Buy
  won: boolean
  durationSeconds: number
}

/** How often something happened. Rounds are positions in the list of the dossier. */
export interface RoundShare {
  rounds: number[]
  of: number
  /** Null when there are too few rounds to conclude. */
  percent: number | null
}

/** When something happened, null when there are too few rounds to conclude. */
export interface RoundTiming {
  rounds: number[]
  earlySeconds: number | null
  medianSeconds: number | null
  lateSeconds: number | null
}

export interface ZoneShare {
  zone: string
  share: RoundShare
}

export interface DossierPlan {
  buy: Buy
  rounds: number[]
  won: RoundShare
  /** Empty on the CT side. */
  sites: { site: 'A' | 'B'; share: RoundShare; won: RoundShare; entry: RoundTiming; plant: RoundTiming }[]
  /** Empty on the T side. */
  zones: ZoneShare[]
}

export interface DossierHabit {
  side: Side
  kind: GrenadeKind
  zone: string
  from: string
  earliestSeconds: number
  latestSeconds: number
  share: RoundShare
  players: string[]
}

export interface DossierPlayer {
  playerId: string
  name: string
  rounds: number
  awpT: RoundShare
  awpCt: RoundShare
  openingKills: RoundShare
  openingDeaths: RoundShare
  lastAlive: RoundShare
  clutchesWon: RoundShare
}

/** How a team plays a map. */
export interface TeamDossier {
  id: string
  name: string
  mapName: string
  matches: number
  minSample: number
  rounds: RoundReference[]
  t: DossierPlan[]
  ct: DossierPlan[]
  setups: { playerId: string; name: string; rounds: number[]; zones: ZoneShare[] }[]
  rotations: { site: 'A' | 'B'; helped: RoundShare; delay: RoundTiming }[]
  utility: DossierHabit[]
  players: DossierPlayer[]
}

export interface PlannedMatchInput {
  opponentId: string
  scheduledAt: string
  format: VetoFormat
  vetoOrder: VetoOrder
  /** Whether the team makes the first move of the veto. */
  startsVeto: boolean
  /** Maps to play, in order. Empty until they are known. */
  maps: string[]
  /** Empty outside of any season. */
  seasonId: string
}

export interface PlannedMatch extends PlannedMatchInput {
  id: string
  teamId: string
  teamName: string
  opponentName: string
  /** What the signed-in person can do with it. */
  role: TeamRole
}

export interface MatchInstruction {
  side: Side
  text: string
  /** Null until the debrief. */
  followed: boolean | null
}

export interface MapPlan {
  mapName: string
  own: TeamRecord
  opponent: TeamRecord
  /** From -100 to 100, above 0 when the map suits the team more than its opponent. */
  edge: number
}

/** What a team usually does against what it did in a match. */
export type MatchComparison = {
  side: Side
  /** Rounds are positions in `expectedRounds` and `playedRounds`. */
  expected: RoundShare
  played: RoundShare
} & (
  | { topic: 'site'; site: 'A' | 'B' }
  | { topic: 'utility'; kind: GrenadeKind; zone: string; earliestSeconds: number; latestSeconds: number }
  | { topic: 'setup'; player: string; zone: string }
  | { topic: 'hold'; zone: string }
  | { topic: 'awp'; player: string }
)

/** What a team does differently on a map in its last matches. */
export interface MapChanges {
  mapName: string
  beforeMatches: number
  /** 0 when there are too few matches to compare. */
  nowMatches: number
  /** When the last matches start. */
  since: string | null
  rounds: RoundReference[]
  /** Both shares name positions in `rounds`. */
  changes: MatchComparison[]
}

/** A match with how much of the current roster played it. */
export interface Lineup {
  demoId: string
  mapName: string
  playedAt: string
  matchType: MatchType
  /** Current players who were not there. 0 when the roster is not known. */
  missing: number
  /** Players of the match who are not in the roster. */
  others: string[]
}

export interface PlayedMap {
  demoId: string
  mapName: string
  playedAt: string
  ownScore: number
  opponentScore: number
  report: { expectedRounds: RoundReference[]; playedRounds: RoundReference[]; comparisons: MatchComparison[] }
}

export interface MatchPreparation extends PlannedMatch {
  opponentRoster: number
  opponentMatches: number
  ownMatches: number
  /** Opponent matches from which its tendencies mean something. */
  wantedMatches: number
  /** Best for the team first. */
  mapPlans: MapPlan[]
  /** Null when the order of bans does not fit the map pool. */
  veto: { steps: { action: VetoActionType; ours: boolean; mapName: string }[]; remaining: string } | null
  instructions: MatchInstruction[]
  played: PlayedMap[]
}

/** How a round of a demo went. */
export interface DemoRound {
  round: number
  durationSeconds: number
  winner: Side | null
  endReason: string | null
  /** Team playing T, named by the side it ended the match on: 2 for T, 3 for CT. */
  tTeamNumber: number | null
  bomb: { site: string | null; plantedSeconds: number; defusedSeconds: number | null } | null
  t: { buy: Buy; equipment: number; money: number }
  ct: { buy: Buy; equipment: number; money: number }
}

export interface ScoreboardPlayer {
  id: string
  name: string
  kills: number
  deaths: number
  assists: number
  openingKills: number
  openingDeaths: number
  /** Null for a demo processed before they were measured. */
  adr: number | null
  kast: number | null
  rating: number | null
}

export interface MatchReport {
  mapName: string
  playedAt: string
  matchType: MatchType
  /** Whether the replay can be watched. */
  replay: boolean
  /** The team that ended on T, then the other one. */
  sides: { number: number; score: number; teams: DemoTeam[]; players: ScoreboardPlayer[] }[]
  rounds: DemoRound[]
}

export type KeyMomentKind = 'clutch' | 'lost_advantage' | 'untraded_death' | 'teamflash'

export interface KeyMoment {
  kind: KeyMomentKind
  round: number
  seconds: number
  side: Side
  /** Empty when it is about the whole team. */
  playerId: string
  otherId: string
  own: number
  against: number
  won: boolean
  blindSeconds: number
}

export interface DemoReview {
  moments: KeyMoment[]
  /** Teams of the signed-in person that can keep notes on the demo. */
  teams: { id: string; name: string; players: { id: string; name: string }[] }[]
  /** Books of the signed-in person, those of the teams that played first. */
  books: {
    teamId: string
    teamName: string
    opponent: boolean
    /** Whether they can save a strat in it. */
    canManage: boolean
    played: boolean
    /** Rounds on the T side, when the team played. */
    tRounds: number[]
  }[]
}

export type StratType = 'default' | 'execute' | 'split' | 'rush' | 'fake' | 'retake' | 'anti_eco'

export type StratStepKind = 'move' | GrenadeKind

interface GamePoint {
  x: number
  y: number
  z: number
}

/** A move to a place, or a grenade that lands there. */
export interface StratStep {
  seconds: number
  kind: StratStepKind
  place: string
  from?: GamePoint
  to?: GamePoint
  /** How to throw it from there, when the demo or the grenade book says it. */
  throw?: ThrowInfo
}

export interface ThrowInfo {
  style: 'stand' | 'run' | 'jump' | 'run_jump'
  /** Left button, both, or the right one. Empty when unknown. */
  strength: '' | 'full' | 'medium' | 'light'
  crouched: boolean
  /** The player stood still where it starts, so it can be done again. */
  steady: boolean
  pitch: number
  yaw: number
}

/** One way to throw a grenade. */
export interface GrenadeLineup extends ThrowInfo {
  kind: GrenadeKind
  from: Point3D
  fromCallout: string
  landed: Point3D
  landedCallout: string
}

/** A lineup of the demos, with everyone who threw it. */
export interface FoundLineup extends GrenadeLineup {
  /** The throw it is read from. */
  demoId: string
  number: number
  side: Side
  count: number
  players: { playerId: string; count: number }[]
  /** When it is usually thrown. */
  seconds: number
  /** The latest rounds with it. */
  examples: { demoId: string; round: number; side: Side; playedAt: string; seconds: number; playerId: string }[]
}

export interface GrenadeTarget {
  kind: GrenadeKind
  callout: string
  at: Point3D
  count: number
  lineups: FoundLineup[]
}

export interface GrenadeLibrary extends Pick<DemoReplay, 'map'> {
  matches: number
  /** Matches processed before throws were recorded. */
  outdated: number
  names: Record<string, string>
  targets: GrenadeTarget[]
}

/** A grenade a team chose to know. */
export interface SavedGrenade extends GrenadeLineup {
  id: string
  mapName: string
  side: Side
  name: string
  note: string
}

export interface StratRole {
  name: string
  /** Empty until the role is given to someone. */
  playerId: string
  zone: string
  task: string
  steps: StratStep[]
}

export interface StratInput {
  mapName: string
  side: Side
  type: StratType
  /** Empty when it goes with any. */
  buy: Buy | ''
  name: string
  description: string
  /** How to beat it, for a strat of an opponent. */
  counter: string
  roles: StratRole[]
  source: { demoId: string; round: number } | null
}

export interface Strat extends StratInput {
  id: string
  updatedAt: string
}

/** The file that sets a local server up to repeat a strat, with the keys it gives. */
export interface Practice {
  command: string
  fileName: string
  file: string
  placeKey: string
  rethrowKey: string
  roles: {
    command: string
    name: string
    /** Empty when no demo shows where it is. */
    place: string
    /** The key is empty when nobody knows where to throw it from. */
    grenades: { key: string; kind: GrenadeKind; place: string; how: string }[]
  }[]
}

/** How a team opened a round: where it started, what it took, and the site it went for. */
export interface ExploredRound extends RoundReference {
  /** A part of the map for the T side, players on A, in the middle and on B for the CT side. */
  start: string
  space: string
  finish: string
  rotated: boolean
  /** Empty when it is not one of the teams of the viewer. */
  opponent: string
  ownScore: number
  enemyScore: number
  after: '' | 'won' | 'lost'
  stratId: string
}

/** Rounds that look alike, as positions in the list of the explorer. */
export interface RoundGroup {
  side: Side
  buy: Buy
  rounds: number[]
  typical: number
  name: string
  /** Strat of the book most of them are, if any. */
  stratId: string
}

export interface OpeningExplorer {
  id: string
  name: string
  mapName: string
  matches: number
  minSample: number
  rounds: ExploredRound[]
  groups: RoundGroup[]
}

export type TeamMeasureId =
  | 'openings'
  | 'advantage'
  | 'disadvantage'
  | 'trades'
  | 'support'
  | 'after_plant_a'
  | 'after_plant_b'
  | 'retake_a'
  | 'retake_b'
  | 'clutch_a'
  | 'clutch_b'
  | 'clutch_no_bomb'
  | 'pistols'
  | 'conversion'
  | 'against_ecos'
  | 'own_ecos'

/** How often something went well. Rounds are positions in the list of the report. */
export interface TeamMeasure {
  id: TeamMeasureId
  count: number
  of: number
  good: number[]
  bad: number[]
  /** What teams get on average, in percent. */
  usual: number
  /** Whether the gap with it is too large to be luck. */
  sure: boolean
}

/** Rounds won on a map, or with a strat when it has a name. */
export interface TeamResults {
  mapName: string
  stratId: string
  name: string
  side: Side
  won: RoundShare
  rounds: number[]
}

/** A statistic in one match. */
export interface StatisticPoint {
  demoId: string
  mapName: string
  playedAt: string
  matchType: MatchType
  value: number
  /** What it was measured on, such as rounds or deaths. */
  of: number
}

/** Two periods compared. Values are null without a match. */
export interface Trend {
  before: number | null
  now: number | null
  beforeMatches: number
  nowMatches: number
  /** Unclear is a gap that luck could explain. */
  change: 'better' | 'worse' | 'unclear' | 'too_few'
}

export interface Statistic {
  id: string
  unit: string
  higherIsBetter: boolean
  minSample: number
  /** Oldest match first. */
  points: StatisticPoint[]
  official: Trend
  practice: Trend
}

export interface GoalInput {
  stat: string
  target: number
  /** A day, such as 2026-12-31. */
  dueOn: string
}

export interface Goal extends GoalInput {
  id: string
  createdAt: string
  state: 'waiting' | 'in_progress' | 'reached' | 'missed'
  trend: Trend
}

export interface Progress {
  statistics: Statistic[]
  goals: Goal[]
}

export interface Teamwork {
  id: string
  name: string
  matches: number
  minSample: number
  rounds: RoundReference[]
  measures: TeamMeasure[]
  strengths: TeamMeasureId[]
  weaknesses: TeamMeasureId[]
  tradeDelay: RoundTiming
  distance: RoundTiming
  maps: TeamResults[]
  strats: TeamResults[]
}

/** Something a round has in common with a strat. */
export interface StratReason {
  kind: 'zone' | 'fight' | GrenadeKind
  zone: string
  players: number
  seconds: number
  otherSeconds: number
}

/** What can be said after some time in the round. */
export interface StratCheckpoint {
  seconds: number
  /** Empty when nothing is close enough. */
  stratId: string
  guesses: { stratId: string; confidence: number; reasons: StratReason[] }[]
}

export interface RecognisedRound {
  round: number
  side: Side
  /** What someone said it was: a strat, "none", or empty. */
  confirmed: string
  checkpoints: StratCheckpoint[]
}

export interface Recognition {
  played: boolean
  rounds: RecognisedRound[]
}

/** How the application does on the rounds someone checked. */
export interface StratAccuracy {
  checked: number
  named: number
  right: number
}

export interface StratBook {
  strats: Strat[]
  /** Names of the areas of each map. */
  places: Record<string, string[]>
}

/** An arrow from a point to another, or a zone whose circle goes through the second one. In game coordinates. */
export interface ReviewShape {
  kind: 'arrow' | 'zone'
  x: number
  y: number
  toX: number
  toY: number
  /** Drawn on the lower level of a map that has two. */
  lower: boolean
}

export type ReviewStatus = 'to_review' | 'seen' | 'fixed'

export interface ReviewNoteInput {
  demoId: string
  round: number
  seconds: number
  /** Empty for the whole team. */
  playerId: string
  text: string
  shapes: ReviewShape[]
}

export interface ReviewNote extends ReviewNoteInput {
  id: string
  teamId: string
  teamName: string
  mapName: string
  playedAt: string
  authorName: string
  playerName: string
  status: ReviewStatus
  createdAt: string
  canReview: boolean
  canDelete: boolean
}

/** What does not change from one round of a replay to the next. */
export interface DemoReplay {
  map: {
    name: string
    imageUrl: string
    bounds: WorldBounds | null
    lower: { belowZ: number; imageUrl: string } | null
  }
  playedAt: string
  matchType: MatchType
  players: { steamid: string; name: string }[]
  rounds: DemoRound[]
  /** False for a demo processed before replays existed. */
  available: boolean
  /** Where players walked, when there is no radar image. */
  ground: [number, number, number][]
}

export interface Point3D {
  x: number
  y: number
  z: number
}

/** A kill between two teams, seen from one of them. */
export interface Duel {
  /** Position in the list of rounds. */
  round: number
  seconds: number
  won: boolean
  /** Whether it opened the round. */
  first: boolean
  /** Of the team. */
  player: string
  enemy: string
  /** Of the killer. */
  weapon: string
  headshot: boolean
  at: Point3D
  callout: string
  enemyAt: Point3D
}

/** A place held with the AWP. */
export interface AwpPost {
  player: string
  side: Side
  callout: string
  held: RoundShare
  seconds: number
  at: Point3D
}

export interface DuelReport extends Pick<DemoReplay, 'map' | 'ground'> {
  id: string
  name: string
  minSample: number
  matches: number
  rounds: RoundReference[]
  /** By Steam ID. */
  names: Record<string, string>
  duels: Duel[]
  posts: AwpPost[]
}

export interface ReplaySpot {
  seconds: number
  x: number
  y: number
  z: number
}

/** One round as the worker wrote it. Series hold the difference with the previous value. */
export interface RoundReplayFile {
  round: number
  framesPerSecond: number
  frameCount: number
  weapons: string[]
  players: {
    steamid: string
    side: Side
    /** Frame of the first value. */
    from: number
    x: number[]
    y: number[]
    z: number[]
    yaw: number[]
    health: number[]
    /** Positions in `weapons`. */
    weapon: number[]
  }[]
  kills: {
    seconds: number
    attacker: string | null
    victim: string
    assister: string | null
    flashAssist: boolean
    weapon: string | null
    headshot: boolean
  }[]
  grenades: {
    kind: GrenadeKind
    thrower: string
    side: Side
    thrown: ReplaySpot | null
    landed: ReplaySpot | null
    /** When the smoke or the fire is gone. */
    endedSeconds: number | null
    path: { from: number; x: number[]; y: number[]; z: number[] } | null
    blinds: { steamid: string; seconds: number }[]
  }[]
  bomb: {
    seconds: number
    state: 'carried' | 'dropped' | 'planted' | 'defused' | 'exploded'
    steamid: string | null
    position: [number, number, number] | null
  }[]
}

/** The messages a team gets on Discord. The address of the webhook is never sent back. */
export interface DiscordSettings {
  configured: boolean
  /** Discord no longer accepts the webhook. */
  refused: boolean
  demos: boolean
  matches: boolean
  notes: boolean
}

export type PresenceAnswer = 'yes' | 'maybe' | 'no'

/** A step of a practice. `stratId` is empty unless it is about a strat of the book. */
export interface PracticePart {
  title: string
  detail: string
  minutes: number
  stratId: string
}

export interface PracticeInput {
  scheduledAt: string
  opponent: string
  mapName: string
  goal: string
  /** What tells whether the goal was reached, or empty. */
  measure: TeamMeasureId | ''
  program: PracticePart[]
}

export interface PlannedPractice extends Omit<PracticeInput, 'program'> {
  id: string
  teamId: string
  teamName: string
  coming: number
  /** Answer of the viewer, empty until they gave it. */
  answer: PresenceAnswer | ''
  role: TeamRole
}

export interface PracticeStrat {
  id: string
  name: string
  side: Side
  planned: boolean
  rounds: number[]
  won: RoundShare
}

export interface PracticeGoal {
  now: TeamMeasure
  /** Over the matches before, without their rounds. */
  before: TeamMeasure
  matches: number
}

export interface PracticeDetails extends PlannedPractice {
  program: PracticePart[]
  players: { playerId: string; name: string; answer: PresenceAnswer | '' }[]
  review: {
    demos: { id: string; mapName: string; playedAt: string; ownScore: number; opponentScore: number }[]
    rounds: RoundReference[]
    strats: PracticeStrat[]
    goal: PracticeGoal | null
  }
}

export type AlertKind = 'worker_stopped' | 'queue_stuck' | 'many_failures'

export interface RouteReport {
  route: string
  requests: number
  errors: number
  /** Milliseconds that 95 requests out of 100 do not exceed. */
  within: number
}

/** State of the API and the worker, for the administrator. */
export interface Monitoring {
  queue: {
    workerSeenAt: string | null
    workerRunning: boolean
    waiting: number
    oldestSince: string | null
  }
  /** Demos of the last 24 hours. */
  processing: {
    finished: number
    failed: number
    medianSeconds: number | null
    longestSeconds: number | null
  }
  /** Requests of the last hour. */
  requests: RouteReport & { slowest: RouteReport[] }
  alerts: { kind: AlertKind; since: string }[]
  failures: { fileName: string; at: string; reason: string; retrying: boolean }[]
  /** Whether alerts are sent somewhere. */
  told: boolean
}
