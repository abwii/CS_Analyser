import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { steamLoginUrl } from '../api/auth'
import { fetchSteamSummary } from '../api/players'
import { clearSteamToken, clearToken, getSessionToken, getSteamId, isAdmin } from '../lib/auth'
import type { SteamSummary } from '../types'
import { PlayerSearch } from './PlayerSearch'

export function NavBar() {
  const navigate = useNavigate()
  const [steamSummary, setSteamSummary] = useState<SteamSummary | null>(null)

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

  return (
    <nav className="border-b border-slate-200 bg-white px-4 py-2 text-sm print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <span className="font-semibold text-slate-900">CS Analyser</span>

          <Link to="/" className="text-slate-600 hover:text-slate-900">
            Home
          </Link>
          {signedIn && (
            <>
              <Link to="/matches" className="text-slate-600 hover:text-slate-900">
                Matches
              </Link>
              <Link to="/review" className="text-slate-600 hover:text-slate-900">
                Review
              </Link>
              <Link to="/teams" className="text-slate-600 hover:text-slate-900">
                Teams
              </Link>
              <Link to="/demos" className="text-slate-600 hover:text-slate-900">
                Demos
              </Link>
            </>
          )}
          <Link to="/veto" className="text-slate-600 hover:text-slate-900">
            Veto
          </Link>
          {admin && (
            <Link to="/admin" className="text-slate-600 hover:text-slate-900">
              Admin
            </Link>
          )}
          {admin && (
            <button type="button" onClick={handleLogout} className="text-slate-600 hover:text-slate-900">
              Logout
            </button>
          )}
          {!signedIn && (
            <Link to="/login" className="text-slate-600 hover:text-slate-900">
              Login
            </Link>
          )}

          {signedIn && <PlayerSearch placeholder="Find a player by nickname" onSelect={(playerId) => navigate(`/players/${playerId}`)} />}
        </div>

        <div className="flex items-center gap-2">
          {steamId ? (
            <>
              <Link
                to={`/players/${steamId}`}
                className="flex items-center gap-2 text-slate-600 hover:text-slate-900"
                title={steamSummary?.personaName ?? steamId}
              >
                {steamSummary?.available && steamSummary.avatarUrl ? (
                  <img
                    src={steamSummary.avatarUrl}
                    alt={steamSummary.personaName ?? 'Steam avatar'}
                    className="h-8 w-8 rounded-full border border-slate-300"
                  />
                ) : (
                  <span className="h-8 w-8 rounded-full border border-slate-300 bg-slate-200" />
                )}
                <span className="hidden sm:inline">{steamSummary?.personaName ?? 'My profile'}</span>
              </Link>
              <button type="button" onClick={handleSteamLogout} className="text-xs text-slate-500 hover:text-slate-900">
                Sign out
              </button>
            </>
          ) : (
            <a href={steamLoginUrl()} className="text-slate-600 hover:text-slate-900">
              Sign in with Steam
            </a>
          )}
        </div>
      </div>

    </nav>
  )
}
