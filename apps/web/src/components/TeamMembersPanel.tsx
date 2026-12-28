import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { createInvite, fetchTeamMembers, removeMember, setMemberRole } from '../api/teams'
import { getSteamId, isAdmin } from '../lib/auth'
import { canManage, ROLE_LABELS, TEAM_ROLES } from '../lib/teamRoles'
import type { Team, TeamMember, TeamRole } from '../types'

/** Who can open a team, and the links to invite others. */
export function TeamMembersPanel({ team }: { team: Team }) {
  const navigate = useNavigate()
  const [members, setMembers] = useState<TeamMember[]>([])
  const [inviteRole, setInviteRole] = useState<TeamRole>('player')
  const [inviteUrl, setInviteUrl] = useState('')
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const steamId = getSteamId()
  const manages = canManage(team.role)
  const roles = TEAM_ROLES.filter((role) => role !== 'captain' || team.role === 'captain')

  const fail = (err: unknown) => setError(err instanceof Error ? err.message : 'something went wrong')

  const load = useCallback(() => {
    fetchTeamMembers(team.id)
      .then((data) => {
        setMembers(data)
        setError(null)
      })
      .catch(fail)
  }, [team.id])

  useEffect(load, [load])

  function handleInvite() {
    setCopied(false)
    createInvite(team.id, inviteRole)
      .then((invite) => setInviteUrl(`${window.location.origin}/join/${invite.token}`))
      .catch(fail)
  }

  function handleCopy() {
    navigator.clipboard
      .writeText(inviteUrl)
      .then(() => setCopied(true))
      .catch(() => setError('could not copy, select the link and copy it manually'))
  }

  function handleRemove(member: TeamMember, leaving: boolean) {
    const question = leaving ? `Leave ${team.name}?` : `Remove ${member.name || member.playerId} from ${team.name}?`
    if (!window.confirm(question)) {
      return
    }
    removeMember(team.id, member.playerId)
      .then(() => {
        if (leaving && !isAdmin()) {
          navigate('/teams')
        } else {
          load()
        }
      })
      .catch(fail)
  }

  return (
    <section className="rounded-lg border border-slate-200 bg-white">
      <div className="border-b border-slate-200 px-4 py-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-500">Members</h2>
        <p className="text-xs text-slate-400">
          Captains and coaches manage demos, opponents and members. Players can read everything. People without access are only
          used to recognise the team in demos.
        </p>
      </div>

      {error && <p className="px-4 py-3 text-sm text-red-600">{error}</p>}

      <ul className="text-sm">
        {members.map((member) => {
          const self = member.playerId === steamId
          const editable = manages && member.role !== null && (member.role !== 'captain' || team.role === 'captain')
          return (
            <li key={member.playerId} className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-2 last:border-0">
              <Link to={`/players/${member.playerId}`} className="text-slate-800 underline">
                {member.name || member.playerId}
              </Link>
              <span className="flex items-center gap-3 text-slate-600">
                {editable ? (
                  <select
                    aria-label={`Role of ${member.name || member.playerId}`}
                    value={member.role ?? ''}
                    onChange={(event) => setMemberRole(team.id, member.playerId, event.target.value as TeamRole).then(load).catch(fail)}
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                  >
                    {roles.map((role) => (
                      <option key={role} value={role}>
                        {ROLE_LABELS[role]}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-xs">{member.role ? ROLE_LABELS[member.role] : 'No access'}</span>
                )}
                {member.role && (editable || self) && (
                  <button type="button" onClick={() => handleRemove(member, self)} className="text-xs text-red-600 underline">
                    {self ? 'Leave' : 'Remove'}
                  </button>
                )}
              </span>
            </li>
          )
        })}
      </ul>

      {manages && (
        <div className="space-y-2 border-t border-slate-200 px-4 py-3 text-sm text-slate-600">
          <div className="flex flex-wrap items-center gap-2">
            <label>
              Invite as
              <select
                value={inviteRole}
                onChange={(event) => {
                  setInviteRole(event.target.value as TeamRole)
                  setInviteUrl('')
                }}
                className="ml-2 rounded border border-slate-300 bg-white px-2 py-1"
              >
                {roles.map((role) => (
                  <option key={role} value={role}>
                    {ROLE_LABELS[role]}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" onClick={handleInvite} className="rounded bg-slate-900 px-3 py-1 font-medium text-white">
              Create a link
            </button>
          </div>
          {inviteUrl && (
            <>
              <div className="flex gap-2">
                <input
                  readOnly
                  aria-label="Invitation link"
                  value={inviteUrl}
                  onFocus={(event) => event.target.select()}
                  className="flex-1 rounded border border-slate-300 px-2 py-1 text-xs"
                />
                <button type="button" onClick={handleCopy} className="rounded border border-slate-300 px-3 py-1 text-xs text-slate-700">
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <p className="text-xs text-slate-400">
                Anyone who opens this link within 7 days and signs in with Steam joins the team. Send it to your team only.
              </p>
            </>
          )}
        </div>
      )}
    </section>
  )
}
