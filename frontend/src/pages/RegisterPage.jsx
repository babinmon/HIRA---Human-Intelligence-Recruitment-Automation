import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../AuthContext'

export default function RegisterPage() {
  const { register } = useAuth()
  const navigate     = useNavigate()

  const [email, setEmail]         = useState('')
  const [password, setPassword]   = useState('')
  const [confirm, setConfirm]     = useState('')
  const [showPw, setShowPw]       = useState(false)
  const [showCfm, setShowCfm]     = useState(false)
  const [error, setError]         = useState('')
  const [loading, setLoading]     = useState(false)

  const strength = getStrength(password)

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')

    if (password !== confirm) {
      setError('Passwords do not match')
      return
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters')
      return
    }

    setLoading(true)
    try {
      await register(email.trim(), password)
      navigate('/', { replace: true })
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={pageWrap}>
      <div style={{ ...blob, top: '-120px', right: '-100px', background: 'radial-gradient(circle, rgba(139,92,246,0.18) 0%, transparent 70%)' }} />
      <div style={{ ...blob, bottom: '-100px', left: '-80px', background: 'radial-gradient(circle, rgba(99,102,241,0.14) 0%, transparent 70%)' }} />

      <div style={card}>
        {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: 32 }}>
          <div style={logoBox}>H</div>
          <h1 style={cardTitle}>Create your account</h1>
          <p style={cardSub}>Join HIRA to screen your resume with AI</p>
        </div>

        {/* First-user admin note */}
        <div style={infoBox}>
          <span style={{ fontSize: 15 }}>ℹ️</span>
          <span>The <strong style={{ color: '#e2e8f0' }}>first registered user</strong> automatically becomes the admin.</span>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18, marginTop: 20 }}>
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
                placeholder="At least 6 characters"
                required
                style={{ ...inputStyle, paddingRight: 44 }}
              />
              <button type="button" onClick={() => setShowPw(v => !v)} style={eyeBtn} tabIndex={-1}>
                {showPw ? '🙈' : '👁️'}
              </button>
            </div>
            {/* Strength bar */}
            {password.length > 0 && (
              <div style={{ marginTop: 6 }}>
                <div style={{ display: 'flex', gap: 4 }}>
                  {[1, 2, 3, 4].map(i => (
                    <div key={i} style={{
                      flex: 1, height: 4, borderRadius: 99,
                      background: i <= strength.level ? strength.color : '#1e293b',
                      transition: 'background 0.2s',
                    }} />
                  ))}
                </div>
                <div style={{ fontSize: 11.5, color: strength.color, marginTop: 4 }}>
                  {strength.label}
                </div>
              </div>
            )}
          </div>

          {/* Confirm */}
          <div style={fieldWrap}>
            <label style={labelStyle}>Confirm password</label>
            <div style={inputWrap}>
              <span style={inputIcon}>🔒</span>
              <input
                type={showCfm ? 'text' : 'password'}
                value={confirm}
                onChange={e => setConfirm(e.target.value)}
                placeholder="Repeat your password"
                required
                style={{
                  ...inputStyle,
                  paddingRight: 44,
                  borderColor: confirm.length > 0
                    ? (confirm === password ? '#16a34a' : '#dc2626')
                    : '#334155',
                }}
              />
              <button type="button" onClick={() => setShowCfm(v => !v)} style={eyeBtn} tabIndex={-1}>
                {showCfm ? '🙈' : '👁️'}
              </button>
            </div>
            {confirm.length > 0 && confirm !== password && (
              <div style={{ fontSize: 12, color: '#f87171', marginTop: 3 }}>Passwords do not match</div>
            )}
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
              ? <><span className="spinner" style={spinnerInline} /> Creating account…</>
              : 'Create account'}
          </button>
        </form>

        <p style={{ textAlign: 'center', marginTop: 24, fontSize: 14, color: '#94a3b8' }}>
          Already have an account?{' '}
          <Link to="/login" style={{ color: '#818cf8', fontWeight: 600, textDecoration: 'none' }}>
            Sign in
          </Link>
        </p>
      </div>
    </div>
  )
}

function getStrength(pw) {
  let score = 0
  if (pw.length >= 6)  score++
  if (pw.length >= 10) score++
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++
  if (/\d/.test(pw) || /[^A-Za-z0-9]/.test(pw)) score++

  const map = [
    { level: 1, color: '#ef4444', label: 'Weak' },
    { level: 2, color: '#f97316', label: 'Fair' },
    { level: 3, color: '#eab308', label: 'Good' },
    { level: 4, color: '#22c55e', label: 'Strong' },
  ]
  return map[Math.max(0, score - 1)] || map[0]
}

/* ─── styles (same palette as LoginPage) ─── */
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

const infoBox = {
  display: 'flex',
  alignItems: 'flex-start',
  gap: 8,
  background: 'rgba(99,102,241,0.08)',
  border: '1px solid rgba(99,102,241,0.25)',
  borderRadius: 10,
  padding: '10px 14px',
  color: '#94a3b8',
  fontSize: 13,
  lineHeight: 1.5,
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
