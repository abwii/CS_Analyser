import type { Monitoring } from '../types'
import { apiGet } from './client'

export function fetchMonitoring(): Promise<Monitoring> {
  return apiGet<Monitoring>('/admin/monitoring')
}
