import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { createTeam, deleteTeam, fetchTeams, renameTeam, updateTeamMembers } from '../api/teams'
import type { Team } from '../types'

interface EditState {
  id: string
  name: string
  membersText: string
}

function parseMembersText(text: string): string[] {
  return text
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
}

export function TeamsCrud() {
  const [teams, setTeams] = useState<Team[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [newName, setNewName] = useState('')
  const [newMembersText, setNewMembersText] = useState('')

  const [editing, setEditing] = useState<EditState | null>(null)

  function loadTeams() {
    setLoading(true)
    setError(null)
    fetchTeams()
      .then(setTeams)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'failed to load teams'))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    loadTeams()
  }, [])

  function handleCreate(event: React.FormEvent) {
    event.preventDefault()
    if (!newName.trim()) {
      return
    }
    createTeam({ name: newName.trim(), members: parseMembersText(newMembersText) })
      .then(() => {
        setNewName('')
        setNewMembersText('')
        loadTeams()
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'failed to create team'))
  }

  function startEdit(team: Team) {
    setEditing({ id: team.id, name: team.name, membersText: team.members.join(', ') })
  }

  function handleSaveEdit() {
    if (!editing) {
      return
    }
    const members = parseMembersText(editing.membersText)
    Promise.all([renameTeam(editing.id, editing.name.trim()), updateTeamMembers(editing.id, members)])
      .then(() => {
        setEditing(null)
        loadTeams()
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'failed to update team'))
  }

  function handleDelete(id: string) {
    if (!window.confirm('Delete this team')) {
      return
    }
    deleteTeam(id)
      .then(loadTeams)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'failed to delete team'))
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <form onSubmit={handleCreate} className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-4">
        <div className="flex flex-col">
          <label htmlFor="new-team-name" className="text-xs font-medium text-slate-500">
            Team name
          </label>
          <input
            id="new-team-name"
            type="text"
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            className="mt-1 rounded border border-slate-300 px-3 py-1.5 text-sm"
            placeholder="Team Vitality"
          />
        </div>
        <div className="flex flex-1 flex-col">
          <label htmlFor="new-team-members" className="text-xs font-medium text-slate-500">
            Members (comma-separated SteamID64)
          </label>
          <input
            id="new-team-members"
            type="text"
            value={newMembersText}
            onChange={(event) => setNewMembersText(event.target.value)}
            className="mt-1 rounded border border-slate-300 px-3 py-1.5 text-sm"
            placeholder="76561198000000001, 76561198000000002"
          />
        </div>
        <button
          type="submit"
          className="rounded bg-slate-900 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-40"
          disabled={!newName.trim()}
        >
          Add team
        </button>
      </form>

      {loading && <p className="px-4 py-3 text-sm text-slate-400">Loading</p>}
      {error && <p className="px-4 py-3 text-sm text-red-600">{error}</p>}

      <ul>
        {teams.map((team) => (
          <li key={team.id} className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 last:border-0">
            {editing?.id === team.id ? (
              <>
                <div className="flex flex-1 items-center gap-3">
                  <input
                    type="text"
                    value={editing.name}
                    onChange={(event) => setEditing({ ...editing, name: event.target.value })}
                    className="rounded border border-slate-300 px-3 py-1.5 text-sm"
                  />
                  <input
                    type="text"
                    value={editing.membersText}
                    onChange={(event) => setEditing({ ...editing, membersText: event.target.value })}
                    className="flex-1 rounded border border-slate-300 px-3 py-1.5 text-sm"
                    placeholder="comma-separated SteamID64"
                  />
                </div>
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
              </>
            ) : (
              <>
                <div className="flex flex-col">
                  <Link to={`/teams/${team.id}`} className="text-sm text-slate-800 underline">
                    {team.name}
                  </Link>
                  <span className="text-xs text-slate-400">
                    {team.members.length === 0 ? 'No members' : `${team.members.length} member(s): ${team.members.join(', ')}`}
                  </span>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => startEdit(team)}
                    className="rounded border border-slate-300 px-3 py-1 text-sm text-slate-700"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(team.id)}
                    className="rounded border border-red-200 px-3 py-1 text-sm text-red-600"
                  >
                    Delete
                  </button>
                </div>
              </>
            )}
          </li>
        ))}
        {!loading && teams.length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-400">No teams configured</li>}
      </ul>
    </div>
  )
}
