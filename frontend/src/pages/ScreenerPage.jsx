import { useState, useRef, useEffect } from 'react'
import { useAuth } from '../AuthContext'

/* ─── status badge config ─── */
const RESULT_STYLES = {
  pending:     { bg: 'rgba(234,179,8,0.08)',  border: 'rgba(234,179,8,0.3)',  text: '#fde047', icon: '⏳', label: 'Under Review'  },
  shortlisted: { bg: 'rgba(34,197,94,0.08)',  border: 'rgba(34,197,94,0.3)',  text: '#4ade80', icon: '🎉', label: 'Shortlisted'   },
  rejected:    { bg: 'rgba(239,68,68,0.08)',  border: 'rgba(239,68,68,0.3)',  text: '#f87171', icon: '❌', label: 'Not Selected'  },
}

function SectionHeader({ icon, title, subtitle }) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 22 }}>
      <div style={{
        width: 44, height: 44, borderRadius: 12, flexShrink: 0,
        background: 'linear-gradient(135deg,#4338ca,#7c3aed)',
        display: 'grid', placeItems: 'center', fontSize: 20,
        boxShadow: '0 8px 20px rgba(67,56,202,0.3)',
      }}>{icon}</div>
      <div>
        <h2 style={{ fontSize: 22, fontWeight: 700, color: '#f8fafc', letterSpacing: '-0.3px' }}>{title}</h2>
        <p style={{ color: '#94a3b8', fontSize: 13.5, marginTop: 2 }}>{subtitle}</p>
      </div>
    </div>
  )
}

function Field({ label, children, hint, error }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label style={{ fontSize: 13, fontWeight: 600, color: '#cbd5e1' }}>{label}</label>
      {children}
      {hint && !error && <div style={{ fontSize: 11.5, color: '#64748b' }}>{hint}</div>}
      {error && <div style={{ fontSize: 12.5, color: '#f87171' }}>{error}</div>}
    </div>
  )
}

/* ─── My Submissions section ─── */
function MySubmissions() {
  const [subs, setSubs]     = useState([])
  const [loading, setLoading] = useState(true)

  function load() {
    setLoading(true)
    fetch('/predictions/my-status', { credentials: 'include' })
      .then(r => r.ok ? r.json() : { submissions: [] })
      .then(d => setSubs(d.submissions || []))
      .catch(() => setSubs([]))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
    // Poll every 30 s so the user sees status updates without refresh
    const t = setInterval(load, 30_000)
    return () => clearInterval(t)
  }, [])

  if (loading) return (
    <div style={{ textAlign: 'center', padding: '24px 0', color: '#64748b', fontSize: 13 }}>
      <span className="spinner" style={spinnerSmall} /> Loading submissions…
    </div>
  )

  if (!subs.length) return (
    <div style={{
      textAlign: 'center', padding: '36px 24px', color: '#475569',
      border: '1px dashed #1e293b', borderRadius: 14,
    }}>
      <div style={{ fontSize: 36, marginBottom: 8, opacity: 0.5 }}>📭</div>
      You haven't submitted any resumes yet.
    </div>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {subs.map(s => {
        const rs = RESULT_STYLES[s.result_status] || RESULT_STYLES.pending
        return (
          <div key={s.id} style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            gap: 14, padding: '14px 18px', borderRadius: 14,
            background: rs.bg, border: `1px solid ${rs.border}`,
            flexWrap: 'wrap',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{
                width: 38, height: 38, borderRadius: 10, flexShrink: 0,
                background: `rgba(255,255,255,0.05)`,
                border: `1px solid ${rs.border}`,
                display: 'grid', placeItems: 'center', fontSize: 18,
              }}>{rs.icon}</div>
              <div>
                <div style={{ fontWeight: 700, color: '#e2e8f0', fontSize: 14 }}>
                  {s.candidate_name || '(unnamed)'}
                </div>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                  {s.job_title || 'Role not specified'} · Submitted {formatDate(s.created_at)}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
              <span style={{
                padding: '5px 14px', borderRadius: 999, fontSize: 12.5, fontWeight: 700,
                background: `rgba(255,255,255,0.06)`,
                color: rs.text, border: `1px solid ${rs.border}`,
              }}>
                {rs.label}
              </span>
              {s.announced_at && (
                <span style={{ fontSize: 11.5, color: '#64748b' }}>
                  Updated {formatDate(s.announced_at)}
                </span>
              )}
            </div>
          </div>
        )
      })}
      <div style={{ fontSize: 11.5, color: '#334155', textAlign: 'right', marginTop: 2 }}>
        Status refreshes automatically every 30 s
      </div>
    </div>
  )
}

function formatDate(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit',
    })
  } catch { return iso }
}

/* ─── Main page ─── */
export default function ScreenerPage() {
  const { user } = useAuth()

  const [adminConfig, setAdminConfig]     = useState(null)
  const [configLoading, setConfigLoading] = useState(true)

  const [file, setFile]                   = useState(null)
  const [candidateName, setCandidateName] = useState('')
  const [candidateEmail, setCandidateEmail] = useState('')
  const [jobTitle, setJobTitle]           = useState('')
  const [jd, setJd]                       = useState('')
  const [jdLocked, setJdLocked]           = useState(false)

  const [submitted, setSubmitted] = useState(false)   // show success state
  const [submittedId, setSubmittedId] = useState(null)
  const [loading, setLoading]     = useState(false)
  const [error, setError]         = useState('')
  const [dragging, setDragging]   = useState(false)
  const inputRef = useRef()

  // Load admin config — only job_title + job_description visible to users (no threshold)
  useEffect(() => {
    fetch('/admin/config', { credentials: 'include' })
      .then(r => r.ok ? r.json() : null)
      .then(cfg => {
        if (cfg) {
          setAdminConfig(cfg)
          if (cfg.job_title)       setJobTitle(cfg.job_title)
          if (cfg.job_description) { setJd(cfg.job_description); setJdLocked(true) }
        }
      })
      .catch(() => {})
      .finally(() => setConfigLoading(false))
  }, [])

  // Pre-fill email from logged-in user
  useEffect(() => {
    if (user?.email) setCandidateEmail(user.email)
  }, [user])

  function handleFile(f) {
    if (!f) return
    const ext = f.name.split('.').pop().toLowerCase()
    if (!['pdf', 'txt'].includes(ext)) { setError('Only PDF or TXT files are supported.'); return }
    setFile(f)
    setError('')
    setSubmitted(false)
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (!file)      { setError('Please upload a resume.'); return }
    if (!jd.trim()) { setError('Please enter a job description.'); return }

    setLoading(true)
    setError('')
    setSubmitted(false)

    const form = new FormData()
    form.append('resume', file)
    form.append('job_description', jd)
    if (candidateName.trim())  form.append('candidate_name',  candidateName.trim())
    if (candidateEmail.trim()) form.append('candidate_email', candidateEmail.trim())
    if (jobTitle.trim())       form.append('job_title',       jobTitle.trim())

    try {
      const res  = await fetch('/predict', { method: 'POST', body: form, credentials: 'include' })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setSubmittedId(data.id)
      setSubmitted(true)
      setFile(null)
    } catch (err) {
      setError(err.message || 'Something went wrong. Is the backend running?')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>

      {/* ── Hero ── */}
      <section style={{
        padding: '28px 32px', borderRadius: 20,
        background: 'linear-gradient(135deg,#1e1b4b 0%,#0f172a 55%,#0b1220 100%)',
        border: '1px solid #312e81', position: 'relative', overflow: 'hidden',
      }}>
        <div style={{
          position: 'absolute', inset: -1, pointerEvents: 'none', opacity: 0.35,
          background:
            'radial-gradient(600px circle at 10% 0%,rgba(99,102,241,0.25),transparent 50%),' +
            'radial-gradient(500px circle at 90% 100%,rgba(139,92,246,0.2),transparent 50%)',
        }} />
        <div style={{ position: 'relative' }}>
          <div style={{ fontSize: 12, letterSpacing: 2, color: '#818cf8', fontWeight: 700, marginBottom: 6 }}>
            HIRA RECRUITMENT PLATFORM
          </div>
          <h1 style={{ fontSize: 30, fontWeight: 800, color: '#f8fafc', letterSpacing: '-0.5px', lineHeight: 1.15 }}>
            Apply for {adminConfig?.job_title
              ? <span style={{ color: '#c7d2fe' }}>{adminConfig.job_title}</span>
              : 'Open Positions'}
          </h1>
          <p style={{ marginTop: 10, color: '#94a3b8', maxWidth: 620, lineHeight: 1.55, fontSize: 14.5 }}>
            Upload your resume below. Our system will analyse it against the job requirements.
            You'll be notified by email once the hiring team reviews your application.
          </p>
        </div>
      </section>

      {configLoading && (
        <div style={{ color: '#64748b', fontSize: 13, textAlign: 'center', padding: '4px 0' }}>
          <span className="spinner" style={spinnerSmall} /> Loading job details…
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 0.9fr', gap: 24 }}>

        {/* ── Submission form ── */}
        <section style={cardStyle}>
          <SectionHeader icon="📄" title="Submit Your Resume"
            subtitle="Fill in your details and upload your resume to apply." />

          {/* Success state */}
          {submitted ? (
            <div style={{
              padding: '32px 24px', textAlign: 'center',
              background: 'rgba(34,197,94,0.06)', border: '1px solid rgba(34,197,94,0.25)',
              borderRadius: 16,
            }}>
              <div style={{ fontSize: 52, marginBottom: 14 }}>✅</div>
              <div style={{ fontSize: 20, fontWeight: 800, color: '#4ade80', marginBottom: 8 }}>
                Resume Submitted!
              </div>
              <div style={{ color: '#94a3b8', fontSize: 14, lineHeight: 1.6, maxWidth: 340, margin: '0 auto' }}>
                Your application has been received. The hiring team will review it and
                you'll be notified at <strong style={{ color: '#e2e8f0' }}>{candidateEmail}</strong> once
                a decision has been made.
              </div>
              <button
                onClick={() => { setSubmitted(false); setSubmittedId(null) }}
                style={{ ...btnPrimary, marginTop: 22, display: 'inline-flex' }}
              >
                Submit another resume
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>

              {/* Name + Email */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <Field label="Your Name" hint="Stored with your application.">
                  <input type="text" value={candidateName}
                    onChange={e => setCandidateName(e.target.value)}
                    placeholder="e.g. Jane Doe" style={inputStyle} />
                </Field>
                <Field label="Email address" hint="Shortlist or rejection notice sent here.">
                  <input type="email" value={candidateEmail}
                    onChange={e => setCandidateEmail(e.target.value)}
                    placeholder="your@email.com" style={inputStyle} required />
                </Field>
              </div>

              {/* Job title — read-only if admin-set */}
              <Field label="Position applying for">
                <input type="text" value={jobTitle}
                  onChange={e => setJobTitle(e.target.value)}
                  placeholder="e.g. Senior React Engineer"
                  readOnly={!!adminConfig?.job_title}
                  style={{ ...inputStyle, ...(adminConfig?.job_title ? readOnlyStyle : {}) }} />
                {adminConfig?.job_title && (
                  <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 3 }}>🔒 Set by admin</div>
                )}
              </Field>

              {/* Resume upload */}
              <Field label="Resume (PDF or TXT)" error={error && !file ? error : undefined}>
                <div
                  onClick={() => inputRef.current.click()}
                  onDragOver={e => { e.preventDefault(); setDragging(true) }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={e => { e.preventDefault(); setDragging(false); handleFile(e.dataTransfer.files[0]) }}
                  style={{
                    border: `2px dashed ${dragging ? '#6366f1' : file ? '#16a34a' : '#334155'}`,
                    borderRadius: 14, padding: '28px 24px', textAlign: 'center', cursor: 'pointer',
                    background: dragging ? '#1e1b4b' : '#1e293b', transition: 'all 0.2s',
                  }}
                >
                  <input ref={inputRef} type="file" accept=".pdf,.txt" style={{ display: 'none' }}
                    onChange={e => handleFile(e.target.files[0])} />
                  <div style={{ fontSize: 34 }}>{file ? '📄' : '⬆️'}</div>
                  <div style={{ marginTop: 8, fontWeight: 600, color: '#e2e8f0' }}>
                    {file ? file.name : 'Click or drag & drop your resume'}
                  </div>
                  <div style={{ color: '#64748b', fontSize: 12.5, marginTop: 4 }}>PDF or TXT · max 10 MB</div>
                  {file && (
                    <button type="button"
                      onClick={e => { e.stopPropagation(); setFile(null) }}
                      style={{ marginTop: 10, background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', fontSize: 12.5 }}>
                      ✕ Remove
                    </button>
                  )}
                </div>
              </Field>

              {/* Job description — read-only if admin-set */}
              <Field
                label={jdLocked ? 'Job Description (provided by admin)' : 'Job Description'}
                error={error && !jd.trim() ? error : undefined}
              >
                <textarea value={jd}
                  onChange={e => { if (!jdLocked) setJd(e.target.value) }}
                  rows={7} readOnly={jdLocked}
                  placeholder="Paste the full job description here…"
                  style={{
                    ...inputStyle, minHeight: 140, lineHeight: 1.55,
                    resize: jdLocked ? 'none' : 'vertical',
                    ...(jdLocked ? readOnlyStyle : {}),
                  }} />
                {jdLocked && (
                  <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 3 }}>
                    🔒 Locked by admin
                  </div>
                )}
              </Field>

              {error && <div style={errorBoxStyle}>⚠️ {error}</div>}

              <button type="submit" disabled={loading} style={{
                marginTop: 2,
                background: loading ? '#334155' : 'linear-gradient(135deg,#6366f1 0%,#8b5cf6 100%)',
                color: '#fff', border: 'none', borderRadius: 12,
                padding: '14px 18px', fontSize: 15.5, fontWeight: 700,
                cursor: loading ? 'not-allowed' : 'pointer',
                boxShadow: loading ? 'none' : '0 10px 26px rgba(99,102,241,0.35)',
                transition: 'all 0.15s',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
              }}>
                {loading
                  ? <><span className="spinner" style={spinnerInline} /> Analysing resume…</>
                  : '📤 Submit Application'}
              </button>
            </form>
          )}
        </section>

        {/* ── Status panel ── */}
        <section style={{ ...cardStyle, minHeight: 420 }}>
          <SectionHeader icon="📬" title="My Applications"
            subtitle="Track the status of your submitted resumes." />

          {/* Info box */}
          <div style={{
            display: 'flex', alignItems: 'flex-start', gap: 10, marginBottom: 20,
            padding: '12px 14px', borderRadius: 12,
            background: 'rgba(99,102,241,0.07)', border: '1px solid rgba(99,102,241,0.2)',
          }}>
            <span style={{ fontSize: 16, flexShrink: 0 }}>ℹ️</span>
            <div style={{ fontSize: 12.5, color: '#94a3b8', lineHeight: 1.55 }}>
              Results are reviewed and announced by the hiring team.
              You will receive an <strong style={{ color: '#c7d2fe' }}>email notification</strong> once
              a decision is made on your application.
            </div>
          </div>

          {/* Status legend */}
          <div style={{ display: 'flex', gap: 10, marginBottom: 18, flexWrap: 'wrap' }}>
            {Object.entries(RESULT_STYLES).map(([key, s]) => (
              <div key={key} style={{
                display: 'flex', alignItems: 'center', gap: 6,
                padding: '4px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
                background: s.bg, border: `1px solid ${s.border}`, color: s.text,
              }}>
                {s.icon} {s.label}
              </div>
            ))}
          </div>

          <MySubmissions />
        </section>
      </div>
    </div>
  )
}

/* ─── styles ─── */
const cardStyle = {
  background: 'rgba(30,41,59,0.5)',
  borderRadius: 20,
  border: '1px solid #1e293b',
  padding: '28px 28px',
}

const inputStyle = {
  background: '#0f172a', border: '1px solid #334155', borderRadius: 10,
  color: '#e2e8f0', padding: '11px 13px', fontSize: 14,
  outline: 'none', resize: 'vertical', fontFamily: 'inherit', width: '100%',
}

const readOnlyStyle = { opacity: 0.6, cursor: 'not-allowed' }

const errorBoxStyle = {
  background: '#2d0a0a', border: '1px solid #dc2626',
  borderRadius: 10, padding: '12px 14px', color: '#f87171', fontSize: 13.5,
}

const btnPrimary = {
  background: 'linear-gradient(135deg,#6366f1 0%,#8b5cf6 100%)',
  color: '#fff', border: 'none', borderRadius: 12,
  padding: '12px 18px', fontSize: 14.5, fontWeight: 700,
  cursor: 'pointer', display: 'flex', alignItems: 'center',
  justifyContent: 'center', gap: 8, fontFamily: 'inherit',
  boxShadow: '0 8px 22px rgba(99,102,241,0.3)',
}

const spinnerInline = {
  width: 16, height: 16, border: '2px solid rgba(255,255,255,0.3)',
  borderTopColor: '#fff', borderRadius: '50%',
  animation: 'spin 0.8s linear infinite', display: 'inline-block', flexShrink: 0,
}

const spinnerSmall = {
  width: 14, height: 14, border: '2px solid rgba(148,163,184,0.2)',
  borderTopColor: '#818cf8', borderRadius: '50%',
  animation: 'spin 0.8s linear infinite', display: 'inline-block',
  verticalAlign: 'middle', marginRight: 6,
}
