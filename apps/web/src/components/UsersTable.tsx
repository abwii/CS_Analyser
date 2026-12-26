import { useCallback, useEffect, useState } from 'react'
import { createUser, deleteUser, fetchUsers, updateUser } from '../api/users'
import type { User } from '../types'

const PAGE_SIZE = 10

interface EditState {
  id: string
  email: string
  role: string
  password: string
}

export function UsersTable() {
  const [users, setUsers] = useState<User[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [newEmail, setNewEmail] = useState('')
  const [newRole, setNewRole] = useState('')
  const [newPassword, setNewPassword] = useState('')

  const [editing, setEditing] = useState<EditState | null>(null)

  const loadUsers = useCallback(() => {
    setLoading(true)
    setError(null)

    return fetchUsers(page, PAGE_SIZE)
      .then((data) => {
        setUsers(data.users)
        setTotal(data.total)
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'failed to load users'))
      .finally(() => setLoading(false))
  }, [page])

  useEffect(() => {
    loadUsers()
  }, [loadUsers])

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  function handleCreate(event: React.FormEvent) {
    event.preventDefault()
    if (!newEmail.trim() || !newRole.trim() || !newPassword) {
      return
    }
    createUser({ email: newEmail.trim(), role: newRole.trim(), password: newPassword })
      .then(() => {
        setNewEmail('')
        setNewRole('')
        setNewPassword('')
        loadUsers()
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'failed to create user'))
  }

  function startEdit(user: User) {
    setEditing({ id: user.id, email: user.email, role: user.role, password: '' })
  }

  function handleSaveEdit() {
    if (!editing) {
      return
    }
    const input = { email: editing.email.trim(), role: editing.role.trim(), password: editing.password || undefined }
    updateUser(editing.id, input)
      .then(() => {
        setEditing(null)
        loadUsers()
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'failed to update user'))
  }

  function handleDelete(id: string) {
    if (!window.confirm('Delete this admin account')) {
      return
    }
    deleteUser(id)
      .then(loadUsers)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'failed to delete user'))
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-4">
        <div className="flex flex-col">
          <label htmlFor="new-user-email" className="text-xs font-medium text-slate-500">
            Email
          </label>
          <input
            id="new-user-email"
            type="email"
            value={newEmail}
            onChange={(event) => setNewEmail(event.target.value)}
            className="mt-1 rounded border border-slate-300 px-3 py-1.5 text-sm"
            placeholder="coach@example.com"
          />
        </div>
        <div className="flex flex-col">
          <label htmlFor="new-user-role" className="text-xs font-medium text-slate-500">
            Role
          </label>
          <input
            id="new-user-role"
            type="text"
            value={newRole}
            onChange={(event) => setNewRole(event.target.value)}
            className="mt-1 rounded border border-slate-300 px-3 py-1.5 text-sm"
            placeholder="admin"
          />
        </div>
        <div className="flex flex-col">
          <label htmlFor="new-user-password" className="text-xs font-medium text-slate-500">
            Password
          </label>
          <input
            id="new-user-password"
            type="password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            className="mt-1 rounded border border-slate-300 px-3 py-1.5 text-sm"
          />
        </div>
        <button
          type="submit"
          className="rounded bg-slate-900 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40"
          disabled={!newEmail.trim() || !newRole.trim() || !newPassword}
        >
          Add user
        </button>
      </form>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Email</th>
              <th className="px-4 py-3 font-medium">Role</th>
              <th className="px-4 py-3 font-medium">Created</th>
              <th className="px-4 py-3 font-medium" />
            </tr>
          </thead>
          <tbody>
            {users.map((user) =>
              editing?.id === user.id ? (
                <tr key={user.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-3">
                    <input
                      type="email"
                      value={editing.email}
                      onChange={(event) => setEditing({ ...editing, email: event.target.value })}
                      className="w-full rounded border border-slate-300 px-2 py-1 text-sm"
                    />
                  </td>
                  <td className="px-4 py-3">
                    <input
                      type="text"
                      value={editing.role}
                      onChange={(event) => setEditing({ ...editing, role: event.target.value })}
                      className="w-full rounded border border-slate-300 px-2 py-1 text-sm"
                    />
                  </td>
                  <td className="px-4 py-3">
                    <input
                      type="password"
                      value={editing.password}
                      onChange={(event) => setEditing({ ...editing, password: event.target.value })}
                      placeholder="Leave blank to keep current password"
                      className="w-full rounded border border-slate-300 px-2 py-1 text-sm"
                    />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleSaveEdit}
                        className="rounded bg-slate-900 px-3 py-1 text-sm font-medium text-white"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditing(null)}
                        className="rounded border border-slate-300 px-3 py-1 text-sm text-slate-700"
                      >
                        Cancel
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                <tr key={user.id} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-3 text-slate-800">{user.email}</td>
                  <td className="px-4 py-3 text-slate-600">{user.role}</td>
                  <td className="px-4 py-3 text-slate-600">{new Date(user.createdAt).toLocaleDateString()}</td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => startEdit(user)}
                        className="rounded border border-slate-300 px-3 py-1 text-sm text-slate-700"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(user.id)}
                        className="rounded border border-red-200 px-3 py-1 text-sm text-red-600"
                      >
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ),
            )}
            {!loading && users.length === 0 && (
              <tr>
                <td className="px-4 py-6 text-center text-slate-400" colSpan={4}>
                  No users found
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {loading && <p className="px-4 py-3 text-sm text-slate-400">Loading</p>}
      {error && <p className="px-4 py-3 text-sm text-red-600">{error}</p>}

      <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3">
        <span className="text-sm text-slate-500">
          Page {page} of {totalPages}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            className="rounded border border-slate-300 px-3 py-1 text-sm text-slate-700 disabled:opacity-40"
            disabled={page <= 1}
            onClick={() => setPage((current) => current - 1)}
          >
            Previous
          </button>
          <button
            type="button"
            className="rounded border border-slate-300 px-3 py-1 text-sm text-slate-700 disabled:opacity-40"
            disabled={page >= totalPages}
            onClick={() => setPage((current) => current + 1)}
          >
            Next
          </button>
        </div>
      </div>
    </div>
  )
}
