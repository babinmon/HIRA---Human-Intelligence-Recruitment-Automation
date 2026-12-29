import { useState, useRef, useEffect } from 'react'
import { useParams, useNavigate, Link } from 'react-router-dom'
import { useAuth } from '../AuthContext'

const RESULT_STYLES = {
  pending:     { bg: 'rgba(234,179,8,0.08)',  border: 'rgba(234,179,8,0.3)',  text: '#fde047', icon: '⏳', label: 'Under Review' },
  shortlisted: { bg: 'rgba(34,197,94,0.08)',  border: 'rgba(34,197,94,0.3)',  text: '#4ade80', icon: '🎉', label: 'Shortlisted'  },
  rejected:    { bg: 'rgba(239,68,68,0.08)',  border: 'rgba(239,68,68,0.3)',  text: '#f87171', icon: '❌', label: 'Not Selected' },
}

function formatDate(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit',
    })
  } catch { return iso }
}

/* ── My submissions list for this job ── */
function MySubmissions({ jobId }) {
  const [subs, setSubs]       = useState([])
  const [loading, setLoading] = useState(true)

  function load() {
    fetch('/predictions/my-status', { credentials: 'include' })
      .then(r => r.ok ? r.json() : { submissions: [] })
      .then(d => setSubs((d.submissions || []).filter(s => !jobId || s.job_id === jobId)))
      .catch(() => setSubs([]))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
    const t = setInterval(load, 30_000)
    return () => clearInterval(t)
  }, [jobId])

  if (loading) return (
    <div style={{ textAlign: 'center', padding: '20px', color: '#64748b', fontSize: 13 }}>
      <span className="spinner" style={spinSm} /> Loading…
    </div>
  )
  if (!subs.length) return (
    <div style={{
      textAlign: 'center', padding: '28px', color: '#475569',
      border: '1px dashed #1e293b', borderRadius: 12,
    }}>
      <div style={{ fontSize: 30, marginBottom: 6, opacity: 0.45 }}>📭</div>
      No applications for this role yet.
    </div>
  )
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {subs.map(s => {
        const rs = RESULT_STYLES[s.result_status] || RESULT_STYLES.pending
        return (
          <div key={s.id} style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            gap: 14, padding: '13px 16px', borderRadius: 12,
            background: rs.bg, border: `1px solid ${rs.border}`, flexWrap: 'wrap',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{
                width: 34, height: 34, borderRadius: 9, flexShrink: 0,
                border: `1px solid ${rs.border}`, background: 'rgba(255,255,255,0.04)',
                display: 'grid', placeItems: 'center', fontSize: 16,
              }}>{rs.icon}</div>
              <div>
                <div style={{ fontWeight: 700, color: '#e2e8f0', fontSize: 13.5 }}>
                  {s.candidate_name || '(unnamed)'}
                </div>
                <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 1 }}>
                  Submitted {formatDate(s.created_at)}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
              <span style={{
                padding: '4px 12px', borderRadius: 999, fontSize: 12, fontWeight: 700,
                background: 'rgba(255,255,255,0.05)',
                color: rs.text, border: `1px solid ${rs.border}`,
              }}>{rs.label}</span>
              {s.announced_at && (
                <span style={{ fontSize: 11, color: '#475569' }}>
                  Updated {formatDate(s.announced_at)}
                </span>
              )}
            </div>
          </div>
        )
      })}
      <div style={{ fontSize: 11.5, color: '#334155', textAlign: 'right' }}>
        Refreshes every 30 s
      </div>
    </div>
  )
}

/* ── main page ── */
export default function ApplyPage() {
  const { jobId }    = useParams()
  const navigate     = useNavigate()
  const { user }     = useAuth()

  const [job, setJob]         = useState(null)
  const [jobLoading, setJobLoading] = useState(true)
  const [jobError,   setJobError]   = useState('')

  const [candidateName,  setCandidateName]  = useState('')
  const [candidateEmail, setCandidateEmail] = useState('')
  const [file,  setFile]   = useState(null)
  const [error, setError]  = useState('')
  const [loading, setLoading] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [dragging, setDragging]   = useState(false)
  const inputRef = useRef()

  // load job
  useEffect(() => {
    fetch(`/jobs/${jobId}`, { credentials: 'include' })
      .then(r => r.ok ? r.json() : r.json().then(d => Promise.reject(d.error || 'Not found')))
      .then(d => setJob(d.job))
      .catch(e => setJobError(String(e)))
      .finally(() => setJobLoading(false))
  }, [jobId])

  // pre-fill email
  useEffect(() => {
    if (user?.email) setCandidateEmail(user.email)
  }, [user])

  function handleFile(f) {
    if (!f) return
    const ext = f.name.split('.').pop().toLowerCase()
    if (!['pdf', 'txt'].includes(ext)) { setError('Only PDF or TXT files are supported.'); return }
    setFile(f)
    setError('')
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (!file)      { setError('Please upload your resume.'); return }
    if (!candidateEmail.trim()) { setError('Email address is required.'); return }

    setLoading(true)
    setError('')

    const form = new FormData()
    form.append('resume',           file)
    form.append('job_id',           jobId)
    if (candidateName.trim())  form.append('candidate_name',  candidateName.trim())
    if (candidateEmail.trim()) form.append('candidate_email', candidateEmail.trim())

    try {
      const res  = await fetch('/predict', { method: 'POST', body: form, credentials: 'include' })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setSubmitted(true)
      setFile(null)
    } catch (err) {
      setError(err.message || 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }

  /* ── loading / error states ── */
  if (jobLoading) return (
    <div style={{ display: 'grid', placeItems: 'center', minHeight: 300 }}>
      <div className="spinner" style={{
        width: 40, height: 40, border: '4px solid rgba(148,163,184,0.2)',
        borderTopColor: '#818cf8', borderRadius: '50%',
        animation: 'spin 0.9s linear infinite',
      }} />
    </div>
  )

  if (jobError) return (
    <div style={{ maxWidth: 520, margin: '60px auto', textAlign: 'center' }}>
      <div style={{ fontSize: 48, marginBottom: 12 }}>🚫</div>
      <h2 style={{ color: '#f87171', marginBottom: 8 }}>Position unavailable</h2>
      <p style={{ color: '#64748b', marginBottom: 20 }}>{jobError}</p>
      <button onClick={() => navigate('/jobs')} style={btnPrimary}>← Back to Job Board</button>
    </div>
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>

      {/* ── Breadcrumb ── */}
      <div style={{ fontSize: 13.5, color: '#64748b' }}>
        <Link to="/jobs" style={{ color: '#818cf8', textDecoration: 'none', fontWeight: 600 }}>
          ← All positions
        </Link>
        <span style={{ margin: '0 8px' }}>·</span>
        <span style={{ color: '#94a3b8' }}>{job.title}</span>
      </div>

      {/* ── Job header ── */}
      <section style={{
        padding: '28px 32px', borderRadius: 20,
        background: 'linear-gradient(135deg,#1e1b4b 0%,#0f172a 55%,#0b1220 100%)',
        border: '1px solid #312e81', position: 'relative', overflow: 'hidden',
      }}>
        <div style={{
          position: 'absolute', inset: 0, pointerEvents: 'none',
          background: 'radial-gradient(600px circle at 10% 0%,rgba(99,102,241,0.22),transparent 55%)',
        }} />
        <div style={{ position: 'relative' }}>
          <div style={{ fontSize: 12, letterSpacing: 2, color: '#818cf8', fontWeight: 700, marginBottom: 6 }}>
            APPLY NOW
          </div>
          <h1 style={{ fontSize: 28, fontWeight: 900, color: '#f8fafc', margin: '0 0 8px', letterSpacing: '-0.4px' }}>
            {job.title}
          </h1>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
            {job.department && (
              <span style={{ fontSize: 13.5, color: '#94a3b8' }}>🏢 {job.department}</span>
            )}
            {job.location && (
              <span style={{ fontSize: 13.5, color: '#94a3b8' }}>📍 {job.location}</span>
            )}
            <span style={{
              fontSize: 12, fontWeight: 700,
              background: 'rgba(34,197,94,0.12)', color: '#4ade80',
              border: '1px solid rgba(34,197,94,0.3)', borderRadius: 999, padding: '2px 10px',
            }}>🟢 Open</span>
          </div>
        </div>
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 0.9fr', gap: 24 }}>

        {/* ── Left: JD + form ── */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

          {/* Job description card */}
          <section style={card}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 16 }}>
              <div style={{
                width: 40, height: 40, borderRadius: 11, flexShrink: 0,
                background: 'linear-gradient(135deg,#4338ca,#7c3aed)',
                display: 'grid', placeItems: 'center', fontSize: 18,
              }}>📋</div>
              <div>
                <h2 style={{ fontSize: 17, fontWeight: 700, color: '#f8fafc', margin: 0 }}>Job Description</h2>
                <p style={{ color: '#64748b', fontSize: 12.5, marginTop: 2 }}>Provided by the hiring team</p>
              </div>
            </div>
            <div style={{
              fontSize: 14, color: '#cbd5e1', lineHeight: 1.75,
              whiteSpace: 'pre-wrap', maxHeight: 340, overflowY: 'auto',
              paddingRight: 4,
            }}>
              {job.description}
            </div>
          </section>

          {/* Application form */}
          <section style={card}>
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 20 }}>
              <div style={{
                width: 40, height: 40, borderRadius: 11, flexShrink: 0,
                background: 'linear-gradient(135deg,#0369a1,#0ea5e9)',
                display: 'grid', placeItems: 'center', fontSize: 18,
              }}>📄</div>
              <div>
                <h2 style={{ fontSize: 17, fontWeight: 700, color: '#f8fafc', margin: 0 }}>Submit Your Resume</h2>
                <p style={{ color: '#64748b', fontSize: 12.5, marginTop: 2 }}>PDF or TXT · max 10 MB</p>
              </div>
            </div>

            {submitted ? (
              <div style={{
                padding: '28px 22px', textAlign: 'center',
                background: 'rgba(34,197,94,0.06)', border: '1px solid rgba(34,197,94,0.25)',
                borderRadius: 14,
              }}>
                <div style={{ fontSize: 46, marginBottom: 12 }}>✅</div>
                <div style={{ fontSize: 19, fontWeight: 800, color: '#4ade80', marginBottom: 8 }}>
                  Application Submitted!
                </div>
                <div style={{ color: '#94a3b8', fontSize: 13.5, lineHeight: 1.6, maxWidth: 320, margin: '0 auto' }}>
                  We've received your resume for <strong style={{ color: '#e2e8f0' }}>{job.title}</strong>.
                  You'll be notified at <strong style={{ color: '#e2e8f0' }}>{candidateEmail}</strong> once
                  the hiring team makes a decision.
                </div>
                <div style={{ display: 'flex', gap: 10, justifyContent: 'center', marginTop: 20, flexWrap: 'wrap' }}>
                  <button onClick={() => setSubmitted(false)} style={btnSecondary}>
                    Submit another resume
                  </button>
                  <button onClick={() => navigate('/jobs')} style={btnPrimary}>
                    Browse more positions
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {/* Name + Email */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div style={fld}>
                    <label style={lbl}>Your Name</label>
                    <input type="text" value={candidateName}
                      onChange={e => setCandidateName(e.target.value)}
                      placeholder="e.g. Jane Doe" style={inp} />
                  </div>
                  <div style={fld}>
                    <label style={lbl}>Email <span style={{ color: '#f87171' }}>*</span></label>
                    <input type="email" value={candidateEmail}
                      onChange={e => setCandidateEmail(e.target.value)}
                      placeholder="your@email.com" required style={inp} />
                    <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>Result notification sent here</div>
                  </div>
                </div>

                {/* Drop zone */}
                <div style={fld}>
                  <label style={lbl}>Resume</label>
                  <div
                    onClick={() => inputRef.current.click()}
                    onDragOver={e => { e.preventDefault(); setDragging(true) }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={e => { e.preventDefault(); setDragging(false); handleFile(e.dataTransfer.files[0]) }}
                    style={{
                      border: `2px dashed ${dragging ? '#6366f1' : file ? '#16a34a' : '#334155'}`,
                      borderRadius: 12, padding: '26px 20px', textAlign: 'center',
                      cursor: 'pointer',
                      background: dragging ? '#1e1b4b' : '#1e293b',
                      transition: 'all 0.2s',
                    }}
                  >
                    <input ref={inputRef} type="file" accept=".pdf,.txt"
                      style={{ display: 'none' }}
                      onChange={e => handleFile(e.target.files[0])} />
                    <div style={{ fontSize: 32 }}>{file ? '📄' : '⬆️'}</div>
                    <div style={{ marginTop: 8, fontWeight: 600, color: '#e2e8f0', fontSize: 14 }}>
                      {file ? file.name : 'Click or drag & drop'}
                    </div>
                    <div style={{ color: '#64748b', fontSize: 12, marginTop: 3 }}>PDF or TXT · max 10 MB</div>
                    {file && (
                      <button type="button"
                        onClick={ev => { ev.stopPropagation(); setFile(null) }}
                        style={{ marginTop: 8, background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', fontSize: 12 }}>
                        ✕ Remove
                      </button>
                    )}
                  </div>
                </div>

                {error && (
                  <div style={{
                    background: '#2d0a0a', border: '1px solid #dc2626',
                    borderRadius: 10, padding: '11px 14px', color: '#f87171', fontSize: 13.5,
                  }}>⚠️ {error}</div>
                )}

                <button type="submit" disabled={loading} style={{
                  background: loading ? '#334155' : 'linear-gradient(135deg,#6366f1,#8b5cf6)',
                  color: '#fff', border: 'none', borderRadius: 12,
                  padding: '13px 18px', fontSize: 15, fontWeight: 700,
                  cursor: loading ? 'not-allowed' : 'pointer',
                  boxShadow: loading ? 'none' : '0 8px 24px rgba(99,102,241,0.35)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                  transition: 'all 0.15s',
                }}>
                  {loading
                    ? <><span className="spinner" style={spinInline} /> Analysing & submitting…</>
                    : '📤 Submit Application'}
                </button>
              </form>
            )}
          </section>
        </div>

        {/* ── Right: My applications for this job ── */}
        <section style={{ ...card, alignSelf: 'start' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, marginBottom: 18 }}>
            <div style={{
              width: 40, height: 40, borderRadius: 11, flexShrink: 0,
              background: 'linear-gradient(135deg,#047857,#10b981)',
              display: 'grid', placeItems: 'center', fontSize: 18,
            }}>📬</div>
            <div>
              <h2 style={{ fontSize: 17, fontWeight: 700, color: '#f8fafc', margin: 0 }}>My Applications</h2>
              <p style={{ color: '#64748b', fontSize: 12.5, marginTop: 2 }}>
                Status updates for this role
              </p>
            </div>
          </div>

          {/* status legend */}
          <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
            {Object.entries(RESULT_STYLES).map(([k, s]) => (
              <span key={k} style={{
                fontSize: 11.5, fontWeight: 600, padding: '3px 9px', borderRadius: 999,
                background: s.bg, color: s.text, border: `1px solid ${s.border}`,
              }}>
                {s.icon} {s.label}
              </span>
            ))}
          </div>

          <MySubmissions jobId={jobId} />

          <div style={{
            marginTop: 16, padding: '11px 14px', borderRadius: 10,
            background: 'rgba(99,102,241,0.07)', border: '1px solid rgba(99,102,241,0.2)',
            fontSize: 12.5, color: '#94a3b8', lineHeight: 1.55,
          }}>
            ℹ️ Results are reviewed by the hiring team. You'll receive an{' '}
            <strong style={{ color: '#c7d2fe' }}>email notification</strong> once a decision is made.
          </div>
        </section>
      </div>
    </div>
  )
}

/* ─── styles ─── */
const card = {
  background: 'rgba(30,41,59,0.5)', borderRadius: 18,
  border: '1px solid #1e293b', padding: '24px 26px',
}
const fld = { display: 'flex', flexDirection: 'column', gap: 5 }
const lbl = { fontSize: 13, fontWeight: 600, color: '#cbd5e1' }
const inp = {
  background: '#0f172a', border: '1px solid #334155', borderRadius: 10,
  color: '#e2e8f0', padding: '10px 12px', fontSize: 14,
  outline: 'none', fontFamily: 'inherit', width: '100%',
}
const btnBase = {
  padding: '10px 18px', borderRadius: 10, fontWeight: 600, fontSize: 13.5,
  cursor: 'pointer', border: 'none', fontFamily: 'inherit',
  display: 'inline-flex', alignItems: 'center', gap: 6,
}
const btnPrimary   = { ...btnBase, background: 'linear-gradient(135deg,#6366f1,#8b5cf6)', color: '#fff', boxShadow: '0 6px 18px rgba(99,102,241,0.3)' }
const btnSecondary = { ...btnBase, background: 'rgba(30,41,59,0.7)', color: '#cbd5e1', border: '1px solid #334155' }
const spinInline = {
  width: 16, height: 16, border: '2px solid rgba(255,255,255,0.3)', borderTopColor: '#fff',
  borderRadius: '50%', animation: 'spin 0.8s linear infinite',
  display: 'inline-block', flexShrink: 0,
}
const spinSm = {
  width: 13, height: 13, border: '2px solid rgba(148,163,184,0.2)', borderTopColor: '#818cf8',
  borderRadius: '50%', animation: 'spin 0.8s linear infinite',
  display: 'inline-block', verticalAlign: 'middle', marginRight: 5,
}
