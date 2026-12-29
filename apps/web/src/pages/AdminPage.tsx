import { Link, useNavigate } from 'react-router-dom'
import { clearToken } from '../lib/auth'
import { withAuth } from '../hoc/withAuth'
import { UsersTable } from '../components/UsersTable'
import { QueueSizeIndicator } from '../components/QueueSizeIndicator'
import { MapsCrud } from '../components/MapsCrud'
import { MonitoringPanel } from '../components/MonitoringPanel'
import { StoragePanel } from '../components/StoragePanel'

function AdminPage() {
  const navigate = useNavigate()

  const handleLogout = () => {
    clearToken()
    navigate('/login', { replace: true })
  }

  return (
    <div className="min-h-screen p-8">
      <div className="mx-auto max-w-5xl space-y-8">
        <header className="flex items-center justify-between">
          <h1>Admin console</h1>
          <div className="flex items-center gap-4">
            <QueueSizeIndicator />
            <button
              onClick={handleLogout}
              className="btn"
            >
              Logout
            </button>
          </div>
        </header>

        <section className="space-y-3">
          <h2 className="block-title">Health</h2>
          <MonitoringPanel />
        </section>

        <section className="space-y-3">
          <h2 className="block-title">Users</h2>
          <UsersTable />
        </section>

        <section className="space-y-3">
          <h2 className="block-title">Storage</h2>
          <StoragePanel />
        </section>

        <section className="space-y-3">
          <h2 className="block-title">Competitive maps</h2>
          <MapsCrud />
        </section>

        <section className="space-y-3">
          <h2 className="block-title">Teams</h2>
          <p className="text-sm text-body">
            <Link to="/teams" className="underline">
              Manage every team
            </Link>
            , and choose who sees each demo from the{' '}
            <Link to="/demos" className="underline">
              demos page
            </Link>
            .
          </p>
        </section>
      </div>
    </div>
  )
}

const ProtectedAdminPage = withAuth(AdminPage, true)

export default ProtectedAdminPage
