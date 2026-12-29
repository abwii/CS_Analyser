import { useEffect, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { steamLoginUrl } from '../api/auth'
import { fetchSteamSummary } from '../api/players'
import { clearSteamToken, clearToken, getSessionToken, getSteamId, isAdmin } from '../lib/auth'
import type { SteamSummary } from '../types'
import { PlayerSearch } from './PlayerSearch'
import { tr } from '../lib/i18n'

const LINK = 'border-b-2 py-1 hover:text-ink'

function navClass(isActive: boolean): string {
  return `${LINK} ${isActive ? 'border-accent font-medium text-ink' : 'border-transparent text-body'}`
}

export function NavBar() {
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [steamSummary, setSteamSummary] = useState<SteamSummary | null>(null)
  /** Page the menu of a phone was opened on: it closes with the next page. */
  const [openedOn, setOpenedOn] = useState<string | null>(null)
  const open = openedOn === pathname

  // Read again at every navigation, signing in or out included.
  const steamId = getSteamId()
  const admin = isAdmin()
  const signedIn = getSessionToken() !== null

  useEffect(() => {
    if (!steamId) {
      setSteamSummary(null)
      return
    }
    let cancelled = false

    fetchSteamSummary(steamId)
      .then((summary) => {
        if (!cancelled) {
          setSteamSummary(summary)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSteamSummary(null)
        }
      })

    return () => {
      cancelled = true
    }
  }, [steamId])

  function handleLogout() {
    clearToken()
    navigate('/login', { replace: true })
  }

  function handleSteamLogout() {
    clearSteamToken()
    navigate('/')
  }

  // A match lives under its team, but people reach it from the matches.
  const preparing = /^\/teams\/[^/]+\/matches\//.test(pathname)
  const links = [
    { to: '/', label: tr('Home'), shown: true },
    { to: '/matches', label: tr('Matches'), shown: signedIn },
    { to: '/teams', label: tr('Teams'), shown: signedIn },
    { to: '/demos', label: tr('Demos'), shown: signedIn },
    { to: '/review', label: tr('Review'), shown: signedIn },
    { to: '/veto', label: tr('Veto'), shown: true },
    { to: '/admin', label: tr('Admin'), shown: admin },
  ].filter((link) => link.shown)

  return (
    <nav aria-label={tr('Main')} className="border-b border-line bg-surface px-4 text-sm sm:px-8 print:hidden">
      <div className="flex min-h-14 flex-wrap items-center gap-x-6 gap-y-2 py-2">
        <Link to="/" className="font-display text-xl font-semibold text-ink">
          {tr('CS Analyser')}
        </Link>
        <button
          type="button"
          aria-expanded={open}
          aria-controls="main-menu"
          onClick={() => setOpenedOn(open ? null : pathname)}
          className="btn ml-auto md:hidden"
        >
          {open ? tr('Close') : tr('Menu')}
        </button>

        <div
          id="main-menu"
          className={`${open ? 'flex' : 'hidden'} w-full flex-col items-start gap-3 pb-2 md:flex md:w-auto md:flex-1 md:flex-row md:flex-wrap md:items-center md:gap-x-5 md:pb-0`}
        >
          {links.map((link) => (
            <NavLink key={link.to} to={link.to} end={link.to === '/'} className={({ isActive }) => navClass(preparing ? link.to === '/matches' : isActive)}>
              {link.label}
            </NavLink>
          ))}

          <div className="flex w-full flex-wrap items-center gap-4 md:ml-auto md:w-auto">
            {signedIn && <PlayerSearch placeholder={tr('Find a player by nickname')} onSelect={(playerId) => navigate(`/players/${playerId}`)} />}
            {steamId && (
              <>
                <Link to={`/players/${steamId}`} className="flex items-center gap-2 text-body hover:text-ink" title={steamSummary?.personaName ?? steamId}>
                  {steamSummary?.available && steamSummary.avatarUrl ? (
                    <img src={steamSummary.avatarUrl} alt="" className="h-8 w-8 rounded-full border border-line-strong" />
                  ) : (
                    <span className="h-8 w-8 rounded-full border border-line-strong bg-line" />
                  )}
                  {steamSummary?.personaName ?? tr('My profile')}
                </Link>
                <button type="button" onClick={handleSteamLogout} className="text-body hover:text-ink">
                  {tr('Sign out')}
                </button>
              </>
            )}
            {!steamId && (
              <a href={steamLoginUrl()} className={signedIn ? 'text-body hover:text-ink' : 'btn btn-primary'}>
                {tr('Sign in with Steam')}
              </a>
            )}
            {admin && (
              <button type="button" onClick={handleLogout} className="text-body hover:text-ink">
                {steamId ? tr('Leave the admin console') : tr('Sign out')}
              </button>
            )}
          </div>
        </div>
      </div>
    </nav>
  )
}
