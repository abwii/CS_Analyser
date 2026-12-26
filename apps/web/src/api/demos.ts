import { apiGet, apiUpload } from './client'
import type { PaginatedDemos, UploadResult } from '../types'

export function fetchDemos(page: number, pageSize: number): Promise<PaginatedDemos> {
  return apiGet<PaginatedDemos>(`/demos?page=${page}&pageSize=${pageSize}`)
}

export function uploadDemo(file: File): Promise<UploadResult> {
  return apiUpload<UploadResult>('/upload', file)
}
