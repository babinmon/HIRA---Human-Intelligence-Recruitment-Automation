import { useState } from 'react'
import { Link, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '../AuthContext'

export default function LoginPage() {
  const { login }    = useAuth()
  const navigate     = useNavigate()
  const location     = useLocation()
  const from         = location.state?.from?.pathname || '/'

  const [email, setEmail]       = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw]     = useState(false)
  const [error, setError]       = useState('')
  const [loading, setLoading]   = useState(false)

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      await login(email.trim(), password)
      navigate(from, { replace: true })
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={pageWrap}>
      {/* Glow blobs */}
      <div style={{ ...blob, top: '-120px', left: '-100px', background: 'radial-gradient(circle, rgba(99,102,241,0.18) 0%, transparent 70%)' }} />
      <div style={{ ...blob, bottom: '-100px', right: '-80px', background: 'radial-gradient(circle, rgba(139,92,246,0.14) 0%, transparent 70%)' }} />

      <div style={card}>
        {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <div style={logoBox}>H</div>
          <h1 style={cardTitle}>Welcome back</h1>
          <p style={cardSub}>Sign in to your HIRA account</p>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Email */}
          <div style={fieldWrap}>
            <label style={labelStyle}>Email address</label>
            <div style={inputWrap}>
              <span style={inputIcon}>✉️</span>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
                autoFocus
                style={inputStyle}
              />
            </div>
          </div>

          {/* Password */}
          <div style={fieldWrap}>
            <label style={labelStyle}>Password</label>
            <div style={inputWrap}>
              <span style={inputIcon}>🔒</span>
              <input
                type={showPw ? 'text' : 'password'}
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="Your password"
                required
                style={{ ...inputStyle, paddingRight: 44 }}
              />
              <button
                type="button"
                onClick={() => setShowPw(v => !v)}
                style={eyeBtn}
                tabIndex={-1}
              >
                {showPw ? '🙈' : '👁️'}
              </button>
            </div>
          </div>

          {/* Error */}
          {error && (
            <div style={errorBox}>
              <span style={{ fontSize: 15 }}>⚠️</span> {error}
            </div>
          )}

          {/* Submit */}
          <button type="submit" disabled={loading} style={loading ? btnDisabled : btnPrimary}>
            {loading
              ? <><span className="spinner" style={spinnerInline} /> Signing in…</>
              : 'Sign in'}
          </button>
        </form>

        <p style={{ textAlign: 'center', marginTop: 24, fontSize: 14, color: '#94a3b8' }}>
          Don't have an account?{' '}
          <Link to="/register" style={{ color: '#818cf8', fontWeight: 600, textDecoration: 'none' }}>
            Create one
          </Link>
        </p>
      </div>
    </div>
  )
}

/* ─── shared styles ─── */
const pageWrap = {
  minHeight: '100vh',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: '40px 16px',
  position: 'relative',
  overflow: 'hidden',
}

const blob = {
  position: 'fixed',
  width: 500,
  height: 500,
  borderRadius: '50%',
  pointerEvents: 'none',
  zIndex: 0,
}

const card = {
  position: 'relative',
  zIndex: 1,
  width: '100%',
  maxWidth: 440,
  background: 'rgba(15,23,42,0.85)',
  border: '1px solid #1e293b',
  borderRadius: 24,
  padding: '40px 36px',
  backdropFilter: 'blur(16px)',
  boxShadow: '0 24px 60px rgba(0,0,0,0.5)',
}

const logoBox = {
  width: 52,
  height: 52,
  borderRadius: 14,
  background: 'linear-gradient(135deg,#6366f1,#8b5cf6)',
  display: 'inline-grid',
  placeItems: 'center',
  fontWeight: 800,
  color: 'white',
  fontSize: 22,
  boxShadow: '0 8px 24px rgba(99,102,241,0.4)',
  marginBottom: 16,
}

const cardTitle = {
  fontSize: 24,
  fontWeight: 800,
  color: '#f8fafc',
  letterSpacing: '-0.3px',
  marginBottom: 6,
}

const cardSub = {
  fontSize: 14,
  color: '#64748b',
}

const fieldWrap = {
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
}

const labelStyle = {
  fontSize: 13,
  fontWeight: 600,
  color: '#cbd5e1',
}

const inputWrap = {
  position: 'relative',
  display: 'flex',
  alignItems: 'center',
}

const inputIcon = {
  position: 'absolute',
  left: 12,
  fontSize: 15,
  pointerEvents: 'none',
  lineHeight: 1,
}

const inputStyle = {
  width: '100%',
  background: '#0f172a',
  border: '1px solid #334155',
  borderRadius: 11,
  color: '#e2e8f0',
  padding: '12px 14px 12px 38px',
  fontSize: 14,
  outline: 'none',
  fontFamily: 'inherit',
  transition: 'border-color 0.15s',
}

const eyeBtn = {
  position: 'absolute',
  right: 10,
  background: 'none',
  border: 'none',
  cursor: 'pointer',
  fontSize: 16,
  color: '#64748b',
  padding: 4,
  lineHeight: 1,
}

const errorBox = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  background: 'rgba(220,38,38,0.1)',
  border: '1px solid rgba(220,38,38,0.35)',
  borderRadius: 10,
  padding: '11px 14px',
  color: '#f87171',
  fontSize: 13.5,
}

const btnBase = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 8,
  border: 'none',
  borderRadius: 12,
  padding: '13px 18px',
  fontSize: 15,
  fontWeight: 700,
  cursor: 'pointer',
  transition: 'all 0.15s',
  fontFamily: 'inherit',
}

const btnPrimary = {
  ...btnBase,
  background: 'linear-gradient(135deg,#6366f1 0%,#8b5cf6 100%)',
  color: '#fff',
  boxShadow: '0 8px 22px rgba(99,102,241,0.35)',
}

const btnDisabled = {
  ...btnBase,
  background: '#334155',
  color: '#94a3b8',
  cursor: 'not-allowed',
}

const spinnerInline = {
  width: 16,
  height: 16,
  border: '2px solid rgba(255,255,255,0.3)',
  borderTopColor: '#fff',
  borderRadius: '50%',
  animation: 'spin 0.8s linear infinite',
  display: 'inline-block',
  flexShrink: 0,
}
