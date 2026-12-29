import { useCallback, useEffect, useState } from 'react'
import { createUser, deleteUser, fetchUsers, updateUser } from '../api/users'
import type { User } from '../types'
import { getLocale, tr } from '../lib/i18n'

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
      .catch((err: unknown) => setError(err instanceof Error ? err.message : tr('failed to load users')))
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
      .catch((err: unknown) => setError(err instanceof Error ? err.message : tr('failed to create user')))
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
      .catch((err: unknown) => setError(err instanceof Error ? err.message : tr('failed to update user')))
  }

  function handleDelete(id: string) {
    if (!window.confirm(tr('Delete this admin account'))) {
      return
    }
    deleteUser(id)
      .then(loadUsers)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : tr('failed to delete user')))
  }

  return (
    <div className="card">
      <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-3 border-b border-line p-4">
        <div className="flex flex-col">
          <label htmlFor="new-user-email" className="text-xs font-medium text-muted">
            {tr('Email')}
          </label>
          <input
            id="new-user-email"
            type="email"
            value={newEmail}
            onChange={(event) => setNewEmail(event.target.value)}
            className="mt-1 field"
            placeholder="coach@example.com"
          />
        </div>
        <div className="flex flex-col">
          <label htmlFor="new-user-role" className="text-xs font-medium text-muted">
            {tr('Role')}
          </label>
          <input
            id="new-user-role"
            type="text"
            value={newRole}
            onChange={(event) => setNewRole(event.target.value)}
            className="mt-1 field"
            placeholder="admin"
          />
        </div>
        <div className="flex flex-col">
          <label htmlFor="new-user-password" className="text-xs font-medium text-muted">
            {tr('Password')}
          </label>
          <input
            id="new-user-password"
            type="password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            className="mt-1 field"
          />
        </div>
        <button
          type="submit"
          className="btn btn-primary"
          disabled={!newEmail.trim() || !newRole.trim() || !newPassword}
        >
          {tr('Add user')}
        </button>
      </form>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-muted">
            <tr>
              <th className="px-4 py-3 font-medium">{tr('Email')}</th>
              <th className="px-4 py-3 font-medium">{tr('Role')}</th>
              <th className="px-4 py-3 font-medium">{tr('Created')}</th>
              <th className="px-4 py-3 font-medium" />
            </tr>
          </thead>
          <tbody>
            {users.map((user) =>
              editing?.id === user.id ? (
                <tr key={user.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3">
                    <input
                      type="email"
                      value={editing.email}
                      onChange={(event) => setEditing({ ...editing, email: event.target.value })}
                      className="w-full field"
                    />
                  </td>
                  <td className="px-4 py-3">
                    <input
                      type="text"
                      value={editing.role}
                      onChange={(event) => setEditing({ ...editing, role: event.target.value })}
                      className="w-full field"
                    />
                  </td>
                  <td className="px-4 py-3">
                    <input
                      type="password"
                      value={editing.password}
                      onChange={(event) => setEditing({ ...editing, password: event.target.value })}
                      placeholder={tr('Leave blank to keep current password')}
                      className="w-full field"
                    />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleSaveEdit}
                        className="btn btn-primary"
                      >
                        {tr('Save')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditing(null)}
                        className="btn"
                      >
                        {tr('Cancel')}
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                <tr key={user.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3 text-ink">{user.email}</td>
                  <td className="px-4 py-3 text-body">{user.role}</td>
                  <td className="px-4 py-3 text-body">{new Date(user.createdAt).toLocaleDateString(getLocale())}</td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => startEdit(user)}
                        className="btn"
                      >
                        {tr('Edit')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(user.id)}
                        className="btn btn-danger"
                      >
                        {tr('Delete')}
                      </button>
                    </div>
                  </td>
                </tr>
              ),
            )}
            {!loading && users.length === 0 && (
              <tr>
                <td className="px-4 py-6 text-center text-muted" colSpan={4}>
                  {tr('No users found')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {loading && <p className="px-4 py-3 text-sm text-muted">{tr('Loading')}</p>}
      {error && <p className="px-4 py-3 text-sm text-bad">{error}</p>}

      <div className="flex items-center justify-between border-t border-line px-4 py-3">
        <span className="text-sm text-muted">
          {tr('Page {page} of {totalPages}', { page, totalPages })}
        </span>
        <div className="flex gap-2">
          <button
            type="button"
            className="btn"
            disabled={page <= 1}
            onClick={() => setPage((current) => current - 1)}
          >
            {tr('Previous')}
          </button>
          <button
            type="button"
            className="btn"
            disabled={page >= totalPages}
            onClick={() => setPage((current) => current + 1)}
          >
            {tr('Next')}
          </button>
        </div>
      </div>
    </div>
  )
}
