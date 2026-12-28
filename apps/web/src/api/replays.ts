import { apiGet } from './client'
import { decodeRound } from '../lib/replay'
import type { RoundReplay } from '../lib/replay'
import type { DemoReplay, RoundReplayFile } from '../types'

export function fetchReplay(demoId: string): Promise<DemoReplay> {
  return apiGet<DemoReplay>(`/demos/${demoId}/replay`)
}

export async function fetchRoundReplay(demoId: string, round: number): Promise<RoundReplay> {
  return decodeRound(await apiGet<RoundReplayFile>(`/demos/${demoId}/replay/rounds/${round}`))
}
