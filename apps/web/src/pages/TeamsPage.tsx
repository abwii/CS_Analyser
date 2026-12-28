import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchAccount } from '../api/account'
import { createTeam, deleteTeam, fetchTeams, setExampleTeam, updateTeam } from '../api/teams'
import { TeamForm } from '../components/TeamForm'
import { withAuth } from '../hoc/withAuth'
import { canManage } from '../lib/teamRoles'
import type { Account, Team } from '../types'

function TeamsPage() {
  const [teams, setTeams] = useState<Team[] | null>(null)
  const [account, setAccount] = useState<Account | null>(null)
  // Id of the team being edited, or `new:` followed by the team an opponent is added to.
  const [openForm, setOpenForm] = useState('')
  const [error, setError] = useState<string | null>(null)

  const fail = (err: unknown) => setError(err instanceof Error ? err.message : 'failed to load teams')

  const load = useCallback(
    () =>
      fetchTeams().then((data) => {
        setTeams(data)
        setOpenForm('')
        setError(null)
      }),
    [],
  )

  useEffect(() => {
    load().catch(fail)
    fetchAccount().then(setAccount).catch(fail)
  }, [load])

  function handleDelete(team: Team) {
    const warning = team.ownerTeamId
      ? `Delete the opponent ${team.name}?`
      : `Delete ${team.name}, its opponents and everyone's access to its demos? This cannot be undone.`
    if (window.confirm(warning)) {
      deleteTeam(team.id).then(load).catch(fail)
    }
  }

  function handleExample(team: Team) {
    const question = `Show ${team.name} as the example? Anyone signed in will see its demos, its opponents, its strats and the names of the players.`
    if (team.example || window.confirm(question)) {
      setExampleTeam(team.id, !team.example).then(load).catch(fail)
    }
  }

  function renderTeam(team: Team) {
    if (openForm === team.id) {
      return (
        <TeamForm
          title={`Edit ${team.name}`}
          initialName={team.name}
          initialMembers={team.members}
          submitLabel="Save"
          onSubmit={(name, members) => updateTeam(team.id, { name, members }).then(load)}
          onCancel={() => setOpenForm('')}
        />
      )
    }
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span>
          <Link to={team.ownerTeamId ? `/teams/${team.id}/scouting` : `/teams/${team.id}`} className="text-slate-800 underline">
            {team.name}
          </Link>
          <span className="ml-2 text-xs text-slate-400">{team.members.length} players</span>
        </span>
        {canManage(team.role) && (
          <span className="space-x-3 text-xs">
            {account?.admin && !team.ownerTeamId && (
              <button type="button" onClick={() => handleExample(team)} className="text-slate-600 underline">
                {team.example ? 'Stop showing as the example' : 'Show as the example'}
              </button>
            )}
            <button type="button" onClick={() => setOpenForm(team.id)} className="text-slate-600 underline">
              Edit
            </button>
            <button type="button" onClick={() => handleDelete(team)} className="text-red-600 underline">
              Delete
            </button>
          </span>
        )}
      </div>
    )
  }

  const ownTeams = teams?.filter((team) => !team.ownerTeamId && team.role !== 'visitor') ?? []
  const example = teams?.find((team) => !team.ownerTeamId && team.role === 'visitor')

  return (
    <div className="min-h-screen bg-slate-50 p-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <header>
          <h1 className="text-xl font-semibold text-slate-900">Teams</h1>
          <p className="text-sm text-slate-500">Your teams, and the opponents each one follows. Only its members see them.</p>
        </header>

        {error && <p className="text-sm text-red-600">{error}</p>}
        {!error && !teams && <p className="text-sm text-slate-400">Loading teams</p>}

        {ownTeams.map((team) => {
          const opponents = teams?.filter((other) => other.ownerTeamId === team.id) ?? []
          return (
            <section key={team.id} className="rounded-lg border border-slate-200 bg-white text-sm">
              <div className="border-b border-slate-200 px-4 py-3">{renderTeam(team)}</div>
              <div className="space-y-3 px-4 py-3">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Opponents</h2>
                {opponents.length === 0 && (
                  <p className="text-slate-500">
                    None yet.{' '}
                    {canManage(team.role)
                      ? 'Add the next one with the SteamIDs of its players, then send its demos: its habits and usual starts show up.'
                      : 'Your captain or coach adds them.'}
                  </p>
                )}
                {opponents.map((opponent) => (
                  <div key={opponent.id}>{renderTeam(opponent)}</div>
                ))}
                {canManage(team.role) &&
                  (openForm === `new:${team.id}` ? (
                    <TeamForm
                      title="Add an opponent"
                      submitLabel="Add"
                      onSubmit={(name, members) => createTeam({ name, members, ownerTeamId: team.id }).then(load)}
                      onCancel={() => setOpenForm('')}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={() => setOpenForm(`new:${team.id}`)}
                      className="rounded border border-slate-300 px-3 py-1 text-xs text-slate-700"
                    >
                      Add an opponent
                    </button>
                  ))}
              </div>
            </section>
          )
        })}

        {teams && ownTeams.length === 0 && (
          <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
            You are not in a team yet. Ask your captain for an invitation link
            {account?.canCreateTeams ? ', or create your team below.' : '.'}
          </p>
        )}

        {example && (
          <p className="rounded-lg border border-slate-200 bg-white p-4 text-sm text-slate-600">
            To see what a team gets, look at the example:{' '}
            <Link to={`/teams/${example.id}`} className="underline">
              {example.name}
            </Link>
            .
          </p>
        )}

        {account?.canCreateTeams && (
          <TeamForm
            title="Create a team"
            submitLabel="Create"
            onSubmit={(name, members) => createTeam({ name, members }).then(load)}
          />
        )}
      </div>
    </div>
  )
}

const ProtectedTeamsPage = withAuth(TeamsPage)

export default ProtectedTeamsPage
