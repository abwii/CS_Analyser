import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { createInvite, fetchTeamMembers, removeMember, setMemberRole } from '../api/teams'
import { getSteamId, isAdmin } from '../lib/auth'
import { canManage, ROLE_LABELS, TEAM_ROLES } from '../lib/teamRoles'
import type { Team, TeamMember, TeamRole } from '../types'
import { tr } from '../lib/i18n'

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

  const fail = (err: unknown) => setError(err instanceof Error ? err.message : tr('something went wrong'))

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
      .catch(() => setError(tr('could not copy, select the link and copy it manually')))
  }

  function handleRemove(member: TeamMember, leaving: boolean) {
    const question = leaving ? tr('Leave {team}?', { team: team.name }) : tr('Remove {name} from {team}?', { name: member.name || member.playerId, team: team.name })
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
    <section className="card">
      <div className="border-b border-line px-4 py-3">
        <h2 className="block-title">{tr('Members')}</h2>
        <p className="text-xs text-muted">
          {tr('Captains and coaches manage demos, opponents and members. Players can read everything. People without access are only used to recognise the team in demos.')}
        </p>
      </div>

      {error && <p className="px-4 py-3 text-sm text-bad">{error}</p>}

      <ul className="text-sm">
        {members.map((member) => {
          const self = member.playerId === steamId
          const editable = manages && member.role !== null && (member.role !== 'captain' || team.role === 'captain')
          return (
            <li key={member.playerId} className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-2 last:border-0">
              <Link to={`/players/${member.playerId}`} className="text-ink underline">
                {member.name || member.playerId}
              </Link>
              <span className="flex items-center gap-3 text-body">
                {editable ? (
                  <select
                    aria-label={tr('Role of {name}', { name: member.name || member.playerId })}
                    value={member.role ?? ''}
                    onChange={(event) => setMemberRole(team.id, member.playerId, event.target.value as TeamRole).then(load).catch(fail)}
                    className="field field-sm"
                  >
                    {roles.map((role) => (
                      <option key={role} value={role}>
                        {ROLE_LABELS[role]}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-xs">{member.role ? ROLE_LABELS[member.role] : tr('No access')}</span>
                )}
                {member.role && (editable || self) && (
                  <button type="button" onClick={() => handleRemove(member, self)} className="text-xs text-bad underline">
                    {self ? tr('Leave') : tr('Remove')}
                  </button>
                )}
              </span>
            </li>
          )
        })}
      </ul>

      {manages && (
        <div className="space-y-2 border-t border-line px-4 py-3 text-sm text-body">
          <div className="flex flex-wrap items-center gap-2">
            <label>
              {tr('Invite as')}
              <select
                value={inviteRole}
                onChange={(event) => {
                  setInviteRole(event.target.value as TeamRole)
                  setInviteUrl('')
                }}
                className="ml-2 field"
              >
                {roles.map((role) => (
                  <option key={role} value={role}>
                    {ROLE_LABELS[role]}
                  </option>
                ))}
              </select>
            </label>
            <button type="button" onClick={handleInvite} className="btn btn-primary">
              {tr('Create a link')}
            </button>
          </div>
          {inviteUrl && (
            <>
              <div className="flex gap-2">
                <input
                  readOnly
                  aria-label={tr('Invitation link')}
                  value={inviteUrl}
                  onFocus={(event) => event.target.select()}
                  className="flex-1 field field-sm"
                />
                <button type="button" onClick={handleCopy} className="btn btn-sm">
                  {copied ? tr('Copied') : tr('Copy')}
                </button>
              </div>
              <p className="text-xs text-muted">
                {tr('Anyone who opens this link within 7 days and signs in with Steam joins the team. Send it to your team only.')}
              </p>
            </>
          )}
        </div>
      )}
    </section>
  )
}
