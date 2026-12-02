import { apiDelete, apiGet, apiSend } from './client'
import type { PaginatedUsers, User } from '../types'

export function fetchUsers(page: number, pageSize: number): Promise<PaginatedUsers> {
  return apiGet<PaginatedUsers>(`/admin/users?page=${page}&pageSize=${pageSize}`)
}

export interface UserInput {
  email: string
  role: string
  password?: string
}

export function createUser(input: UserInput): Promise<User> {
  return apiSend<User>('/admin/users', 'POST', input)
}

export function updateUser(id: string, input: UserInput): Promise<User> {
  return apiSend<User>(`/admin/users/${id}`, 'PUT', input)
}

export function deleteUser(id: string): Promise<void> {
  return apiDelete(`/admin/users/${id}`)
}
