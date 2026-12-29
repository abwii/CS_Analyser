import type { StorageUsage } from '../types'
import { apiGet } from './client'

export function fetchStorageUsage(): Promise<StorageUsage> {
  return apiGet<StorageUsage>('/admin/storage')
}
