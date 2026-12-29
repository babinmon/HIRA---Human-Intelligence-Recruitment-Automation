import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from './AuthContext'

/** Redirects to /login if not authenticated. */
export function ProtectedRoute({ children }) {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', minHeight: '60vh' }}>
        <div className="spinner" style={{
          width: 40, height: 40,
          border: '4px solid rgba(148,163,184,0.2)',
          borderTopColor: '#818cf8',
          borderRadius: '50%',
          animation: 'spin 0.9s linear infinite',
        }} />
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  return children
}

/** Redirects to / if not an admin. */
export function AdminRoute({ children }) {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', minHeight: '60vh' }}>
        <div className="spinner" style={{
          width: 40, height: 40,
          border: '4px solid rgba(148,163,184,0.2)',
          borderTopColor: '#818cf8',
          borderRadius: '50%',
          animation: 'spin 0.9s linear infinite',
        }} />
      </div>
    )
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  if (!user.is_admin) {
    return <Navigate to="/" replace />
  }

  return children
}
