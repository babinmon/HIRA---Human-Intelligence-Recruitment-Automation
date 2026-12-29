import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Routes, Route, NavLink, Navigate, useNavigate, useLocation } from 'react-router-dom'
import { AuthProvider, useAuth } from './AuthContext'
import { ProtectedRoute, AdminRoute } from './ProtectedRoute'
import JobBoard            from './pages/JobBoard'
import ApplyPage           from './pages/ApplyPage'
import MyApplicationsPage  from './pages/MyApplicationsPage'
import AdminPage           from './pages/AdminPage'
import LoginPage           from './pages/LoginPage'
import RegisterPage        from './pages/RegisterPage'
import AptitudePage             from './pages/AptitudePage'
import CodingPage               from './pages/CodingPage'
import TechnicalInterviewPage   from './pages/TechnicalInterviewPage'
import HRInterviewPage           from './pages/HRInterviewPage'
import './index.css'

/* ─── Navbar ─── */
function Navbar() {
  const { user, logout } = useAuth()
  const navigate  = useNavigate()
  const location  = useLocation()

  const isAptitude  = location.pathname.startsWith('/aptitude/')
  const isCoding    = location.pathname.startsWith('/coding/')
  const isTechnical = location.pathname.startsWith('/technical/')
  const isHR        = location.pathname.startsWith('/hr/')

  if (isAptitude || isCoding || isTechnical || isHR) {
    const label = isAptitude  ? 'Aptitude Assessment'
                : isTechnical ? 'Technical Interview'
                : isHR        ? 'HR Interview'
                : 'Coding Round'
    const badge = isAptitude  ? '🧠 Secure Assessment Link — Do not share'
                : isTechnical ? '🎤 Technical Interview — Do not share'
                : isHR        ? '🧑‍💼 HR Interview — Do not share this link'
                : '💻 Coding Round — Do not share this link'
    return (
      <header style={{
        position: 'sticky', top: 0, zIndex: 50,
        backdropFilter: 'blur(14px)',
        background: 'rgba(15,17,23,0.92)',
        borderBottom: '1px solid #1e293b',
      }}>
        <div style={{
          maxWidth: 1200, margin: '0 auto', padding: '10px 24px',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{
              width: 30, height: 30, borderRadius: 8,
              background: 'linear-gradient(135deg,#6366f1,#8b5cf6)',
              display: 'grid', placeItems: 'center',
              fontWeight: 800, color: 'white', fontSize: 13,
              boxShadow: '0 4px 14px rgba(99,102,241,0.35)',
            }}>H</div>
            <div>
              <div style={{ fontSize: 14, fontWeight: 800, color: '#f8fafc', letterSpacing: '-0.2px' }}>
                HIRA <span style={{ color: '#818cf8' }}>ATS</span>
              </div>
              <div style={{ fontSize: 10, color: '#64748b' }}>{label}</div>
            </div>
          </div>
          <div style={{
            fontSize: 12, color: '#475569',
            padding: '5px 12px', borderRadius: 999,
            background: 'rgba(99,102,241,0.08)',
            border: '1px solid rgba(99,102,241,0.2)',
          }}>
            {badge}
          </div>
        </div>
      </header>
    )
  }

  async function handleLogout() {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <header style={{
      position: 'sticky', top: 0, zIndex: 50,
      backdropFilter: 'blur(14px)',
      background: 'rgba(15,17,23,0.9)',
      borderBottom: '1px solid #1e293b',
    }}>
      <div style={{
        maxWidth: 1200, margin: '0 auto', padding: '12px 24px',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16,
      }}>

        {/* Logo — links to correct home based on role */}
        <NavLink
          to={user?.is_admin ? '/admin' : '/jobs'}
          style={{ display: 'flex', alignItems: 'center', gap: 10, textDecoration: 'none' }}
        >
          <div style={{
            width: 34, height: 34, borderRadius: 9,
            background: 'linear-gradient(135deg,#6366f1,#8b5cf6)',
            display: 'grid', placeItems: 'center',
            fontWeight: 800, color: 'white', fontSize: 14,
            boxShadow: '0 4px 18px rgba(99,102,241,0.35)',
          }}>H</div>
          <div>
            <div style={{ fontSize: 16, fontWeight: 800, letterSpacing: '-0.2px', color: '#f8fafc' }}>
              HIRA <span style={{ color: '#818cf8' }}>ATS</span>
            </div>
            <div style={{ fontSize: 11, color: '#64748b' }}>
              {user?.is_admin ? 'Admin Panel' : 'Recruitment Platform'}
            </div>
          </div>
        </NavLink>

        {/* Nav */}
        <nav style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {user ? (
            user.is_admin ? (
              /* ── Admin nav: only dashboard tabs, no apply links ── */
              <>
                <NavLink to="/admin" style={({ isActive }) => navLink(isActive)}>
                  📊 Dashboard
                </NavLink>

                {/* admin badge */}
                <UserBadge user={user} />

                <button onClick={handleLogout} style={btnLogout}>🚪 Logout</button>
              </>
            ) : (
              /* ── Candidate nav ── */
              <>
                <NavLink to="/jobs"             end style={({ isActive }) => navLink(isActive)}>💼 Jobs</NavLink>
                <NavLink to="/my-applications"  end style={({ isActive }) => navLink(isActive)}>📬 My Applications</NavLink>

                <UserBadge user={user} />

                <button onClick={handleLogout} style={btnLogout}>🚪 Logout</button>
              </>
            )
          ) : (
            /* ── Guest nav ── */
            <>
              <NavLink to="/login"    style={({ isActive }) => navLink(isActive)}>Sign in</NavLink>
              <NavLink to="/register" style={() => ({
                ...navLink(false),
                background: 'linear-gradient(135deg,#6366f1,#8b5cf6)',
                color: '#fff',
                boxShadow: '0 4px 14px rgba(99,102,241,0.3)',
              })}>Create account</NavLink>
            </>
          )}
        </nav>
      </div>
    </header>
  )
}

function UserBadge({ user }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 8,
      marginLeft: 4, padding: '6px 12px',
      background: 'rgba(30,41,59,0.7)',
      border: '1px solid #334155', borderRadius: 10,
    }}>
      <div style={{
        width: 26, height: 26, borderRadius: '50%',
        background: 'linear-gradient(135deg,#6366f1,#8b5cf6)',
        display: 'grid', placeItems: 'center',
        fontSize: 11, fontWeight: 700, color: '#fff',
      }}>
        {user.email[0].toUpperCase()}
      </div>
      <span style={{
        fontSize: 13, color: '#94a3b8',
        maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      }}>
        {user.email}
      </span>
      {user.is_admin && (
        <span style={{
          fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 999,
          background: 'rgba(124,58,237,0.2)', color: '#a78bfa',
          border: '1px solid rgba(124,58,237,0.35)',
        }}>ADMIN</span>
      )}
    </div>
  )
}

function navLink(isActive) {
  return {
    textDecoration: 'none',
    background: isActive ? '#4f46e5' : 'transparent',
    color: isActive ? '#fff' : '#cbd5e1',
    padding: '7px 13px', borderRadius: 8,
    fontSize: 14, fontWeight: 600,
    boxShadow: isActive ? '0 4px 14px rgba(79,70,229,0.35)' : 'none',
    transition: 'all 0.15s',
  }
}

const btnLogout = {
  background: 'rgba(220,38,38,0.08)', color: '#f87171',
  border: '1px solid rgba(220,38,38,0.25)',
  borderRadius: 9, padding: '7px 12px',
  fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
}

/* ─── Routes ─── */
function AppRoutes() {
  const { user, loading } = useAuth()

  if (loading) return (
    <div style={{ display: 'grid', placeItems: 'center', minHeight: '80vh' }}>
      <div className="spinner" style={{
        width: 44, height: 44,
        border: '4px solid rgba(148,163,184,0.15)',
        borderTopColor: '#818cf8', borderRadius: '50%',
        animation: 'spin 0.9s linear infinite',
      }} />
    </div>
  )

  return (
    <Routes>
      {/* ── Public ── */}
      <Route path="/login"    element={user ? <Navigate to={user.is_admin ? '/admin' : '/jobs'} replace /> : <LoginPage />} />
      <Route path="/register" element={user ? <Navigate to={user.is_admin ? '/admin' : '/jobs'} replace /> : <RegisterPage />} />

      {/* ── Aptitude assessment (public, token-based — no auth required) ── */}
      <Route path="/aptitude/:token"    element={<AptitudePage />} />

      {/* ── Coding round (public, session-id-based — no auth required) ── */}
      <Route path="/coding/:sessionId"  element={<CodingPage />} />

      {/* ── Technical interview (public, token-based — no auth required) ── */}
      <Route path="/technical/:token"   element={<TechnicalInterviewPage />} />

      {/* ── HR interview (public, token-based — no auth required) ── */}
      <Route path="/hr/:token"          element={<HRInterviewPage />} />

      {/* ── Candidate routes ── */}
      <Route path="/jobs" element={
        <ProtectedRoute>
          {/* if admin accidentally hits /jobs, send to /admin */}
          {user?.is_admin ? <Navigate to="/admin" replace /> : <JobBoard />}
        </ProtectedRoute>
      } />
      <Route path="/apply/:jobId" element={
        <ProtectedRoute>
          {user?.is_admin ? <Navigate to="/admin" replace /> : <ApplyPage />}
        </ProtectedRoute>
      } />
      <Route path="/my-applications" element={
        <ProtectedRoute>
          {user?.is_admin ? <Navigate to="/admin" replace /> : <MyApplicationsPage />}
        </ProtectedRoute>
      } />

      {/* ── Admin routes ── */}
      <Route path="/admin" element={
        <AdminRoute><AdminPage /></AdminRoute>
      } />

      {/* ── Root redirect ── */}
      <Route path="/" element={
        user
          ? <Navigate to={user.is_admin ? '/admin' : '/jobs'} replace />
          : <Navigate to="/login" replace />
      } />

      {/* ── Catch-all ── */}
      <Route path="*" element={
        <Navigate to={user ? (user.is_admin ? '/admin' : '/jobs') : '/login'} replace />
      } />
    </Routes>
  )
}

/* ─── App ─── */
function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </BrowserRouter>
  )
}

function AppShell() {
  const location = useLocation()
  const isAptitude  = location.pathname.startsWith('/aptitude/')
  const isCoding    = location.pathname.startsWith('/coding/')
  const isTechnical = location.pathname.startsWith('/technical/')
  const isHR        = location.pathname.startsWith('/hr/')
  const isSecure    = isAptitude || isCoding || isTechnical || isHR
  return (
    <>
      <Navbar />
      <main style={{
        maxWidth: isSecure ? 1100 : 1200,
        margin: '0 auto',
        padding: isSecure ? '24px 20px 60px' : '28px 24px 80px',
      }}>
        <AppRoutes />
      </main>
    </>
  )
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode><App /></React.StrictMode>
)
