import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'

const DEPT_COLORS = [
  ['#6366f1','#8b5cf6'], ['#0369a1','#0ea5e9'], ['#047857','#10b981'],
  ['#b45309','#f59e0b'], ['#9f1239','#e11d48'], ['#7c3aed','#a855f7'],
]

function deptColor(dept) {
  if (!dept) return DEPT_COLORS[0]
  let h = 0
  for (let i = 0; i < dept.length; i++) h = (h * 31 + dept.charCodeAt(i)) & 0xffff
  return DEPT_COLORS[h % DEPT_COLORS.length]
}

function formatDate(iso) {
  if (!iso) return ''
  try { return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) }
  catch { return '' }
}

/* ── single job card ── */
function JobCard({ job, onApply }) {
  const [from, to] = deptColor(job.department)
  const [hovered, setHovered] = useState(false)

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        background: 'rgba(15,23,42,0.7)',
        border: `1px solid ${hovered ? 'rgba(99,102,241,0.5)' : '#1e293b'}`,
        borderRadius: 18,
        padding: '24px 26px',
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
        transition: 'border-color 0.2s, transform 0.15s, box-shadow 0.15s',
        transform: hovered ? 'translateY(-3px)' : 'none',
        boxShadow: hovered ? '0 16px 40px rgba(99,102,241,0.15)' : '0 2px 8px rgba(0,0,0,0.3)',
        cursor: 'default',
      }}
    >
      {/* top row */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
        {/* dept icon */}
        <div style={{
          width: 46, height: 46, borderRadius: 13, flexShrink: 0,
          background: `linear-gradient(135deg,${from},${to})`,
          display: 'grid', placeItems: 'center', fontSize: 20,
          boxShadow: `0 6px 18px ${from}55`,
        }}>
          {job.department?.[0]?.toUpperCase() || '💼'}
        </div>

        {/* open badge */}
        <span style={{
          fontSize: 11.5, fontWeight: 700,
          background: 'rgba(34,197,94,0.12)',
          color: '#4ade80',
          border: '1px solid rgba(34,197,94,0.3)',
          borderRadius: 999, padding: '3px 10px',
          flexShrink: 0,
        }}>
          🟢 Open
        </span>
      </div>

      {/* title */}
      <div>
        <h3 style={{ fontSize: 17, fontWeight: 800, color: '#f8fafc', margin: 0, lineHeight: 1.3 }}>
          {job.title}
        </h3>
        <div style={{ display: 'flex', gap: 12, marginTop: 6, flexWrap: 'wrap' }}>
          {job.department && (
            <span style={{ fontSize: 12, color: '#94a3b8', display: 'flex', alignItems: 'center', gap: 4 }}>
              🏢 {job.department}
            </span>
          )}
          {job.location && (
            <span style={{ fontSize: 12, color: '#94a3b8', display: 'flex', alignItems: 'center', gap: 4 }}>
              📍 {job.location}
            </span>
          )}
        </div>
      </div>

      {/* JD preview */}
      <p style={{
        fontSize: 13.5, color: '#64748b', lineHeight: 1.6, margin: 0,
        display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical',
        overflow: 'hidden',
      }}>
        {job.description}
      </p>

      {/* footer */}
      <div style={{
        display: 'flex', alignItems: 'center',
        justifyContent: 'space-between', marginTop: 4, gap: 10,
      }}>
        <span style={{ fontSize: 11.5, color: '#475569' }}>
          Posted {formatDate(job.created_at)}
        </span>
        <button
          onClick={() => onApply(job)}
          style={{
            background: `linear-gradient(135deg,${from},${to})`,
            color: '#fff', border: 'none', borderRadius: 10,
            padding: '9px 20px', fontSize: 13.5, fontWeight: 700,
            cursor: 'pointer',
            boxShadow: `0 6px 18px ${from}44`,
            transition: 'opacity 0.15s',
          }}
          onMouseEnter={e => (e.currentTarget.style.opacity = '0.88')}
          onMouseLeave={e => (e.currentTarget.style.opacity = '1')}
        >
          Apply Now →
        </button>
      </div>
    </div>
  )
}

/* ── main page ── */
export default function JobBoard() {
  const navigate        = useNavigate()
  const [jobs, setJobs] = useState([])
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState('')
  const [search,  setSearch]  = useState('')

  useEffect(() => {
    fetch('/jobs', { credentials: 'include' })
      .then(r => r.ok ? r.json() : Promise.reject(`HTTP ${r.status}`))
      .then(d => setJobs(d.jobs || []))
      .catch(e => setError(String(e)))
      .finally(() => setLoading(false))
  }, [])

  function onApply(job) {
    navigate(`/apply/${job.id}`)
  }

  const filtered = jobs.filter(j =>
    !search ||
    j.title.toLowerCase().includes(search.toLowerCase()) ||
    (j.department || '').toLowerCase().includes(search.toLowerCase()) ||
    (j.location   || '').toLowerCase().includes(search.toLowerCase())
  )

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>

      {/* ── Hero ── */}
      <section style={{
        padding: '36px 40px', borderRadius: 22,
        background: 'linear-gradient(135deg,#1e1b4b 0%,#0f172a 55%,#0b1220 100%)',
        border: '1px solid #312e81', position: 'relative', overflow: 'hidden',
      }}>
        <div style={{
          position: 'absolute', inset: 0, pointerEvents: 'none',
          background:
            'radial-gradient(700px circle at 0% 0%,rgba(99,102,241,0.2),transparent 60%),' +
            'radial-gradient(500px circle at 100% 100%,rgba(139,92,246,0.15),transparent 60%)',
        }} />
        <div style={{ position: 'relative' }}>
          <div style={{ fontSize: 12, letterSpacing: 2, color: '#818cf8', fontWeight: 700, marginBottom: 8 }}>
            HIRA RECRUITMENT PLATFORM
          </div>
          <h1 style={{ fontSize: 34, fontWeight: 900, color: '#f8fafc', letterSpacing: '-0.5px', margin: 0 }}>
            Open Positions
          </h1>
          <p style={{ marginTop: 10, color: '#94a3b8', fontSize: 15, lineHeight: 1.6, maxWidth: 540 }}>
            Browse our current openings, choose a role that fits your skills, and submit your resume.
            The hiring team will review your application and get back to you by email.
          </p>

          {/* search */}
          <div style={{ position: 'relative', marginTop: 20, maxWidth: 380 }}>
            <span style={{
              position: 'absolute', left: 14, top: '50%',
              transform: 'translateY(-50%)', fontSize: 15, color: '#64748b',
            }}>🔍</span>
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search role, department, location…"
              style={{
                width: '100%', background: 'rgba(15,23,42,0.7)',
                border: '1px solid #334155', borderRadius: 12,
                color: '#e2e8f0', padding: '11px 14px 11px 40px',
                fontSize: 14, outline: 'none', fontFamily: 'inherit',
              }}
            />
          </div>
        </div>
      </section>

      {/* ── content ── */}
      {loading && (
        <div style={{ display: 'grid', placeItems: 'center', minHeight: 200 }}>
          <div className="spinner" style={{
            width: 40, height: 40, border: '4px solid rgba(148,163,184,0.2)',
            borderTopColor: '#818cf8', borderRadius: '50%',
            animation: 'spin 0.9s linear infinite',
          }} />
        </div>
      )}

      {!loading && error && (
        <div style={{
          background: '#2d0a0a', border: '1px solid #dc2626',
          borderRadius: 12, padding: '14px 18px', color: '#f87171',
        }}>
          ⚠️ Could not load job openings: {error}
        </div>
      )}

      {!loading && !error && filtered.length === 0 && (
        <div style={{
          textAlign: 'center', padding: '60px 24px', color: '#475569',
          border: '1px dashed #1e293b', borderRadius: 18,
        }}>
          <div style={{ fontSize: 52, marginBottom: 12, opacity: 0.45 }}>🗂️</div>
          <div style={{ fontSize: 16, fontWeight: 600, color: '#64748b' }}>
            {search ? 'No positions match your search.' : 'No open positions right now.'}
          </div>
          <div style={{ fontSize: 13.5, color: '#475569', marginTop: 6 }}>
            Check back soon — new roles are added regularly.
          </div>
        </div>
      )}

      {!loading && !error && filtered.length > 0 && (
        <>
          <div style={{ fontSize: 13, color: '#64748b' }}>
            {filtered.length} open position{filtered.length === 1 ? '' : 's'}
            {search ? ` matching "${search}"` : ''}
          </div>
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))',
            gap: 20,
          }}>
            {filtered.map(job => (
              <JobCard key={job.id} job={job} onApply={onApply} />
            ))}
          </div>
        </>
      )}

      {/* My applications link */}
      {!loading && (
        <div style={{
          textAlign: 'center', padding: '16px',
          borderTop: '1px solid #1e293b', marginTop: 8,
        }}>
          <span style={{ fontSize: 13.5, color: '#64748b' }}>
            Already applied?{' '}
            <button
              onClick={() => navigate('/my-applications')}
              style={{
                background: 'none', border: 'none', color: '#818cf8',
                fontWeight: 600, fontSize: 13.5, cursor: 'pointer',
                textDecoration: 'underline', fontFamily: 'inherit',
              }}
            >
              View your application status
            </button>
          </span>
        </div>
      )}
    </div>
  )
}
