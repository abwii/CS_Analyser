import { Link } from 'react-router-dom'

export function Footer() {
  return (
    <footer className="flex flex-wrap justify-between gap-2 border-t border-slate-200 bg-white px-4 py-3 text-xs text-slate-500 print:hidden">
      <span>Not affiliated with Valve, Steam or FACEIT.</span>
      <Link to="/legal" className="underline hover:text-slate-900">
        Legal notice and privacy
      </Link>
    </footer>
  )
}
