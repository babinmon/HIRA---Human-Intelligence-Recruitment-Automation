import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'

const RS = {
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

export default function MyApplicationsPage() {
  const [subs, setSubs]       = useState([])
  const [loading, setLoading] = useState(true)

  function load() {
    fetch('/predictions/my-status', { credentials: 'include' })
      .then(r => r.ok ? r.json() : { submissions: [] })
      .then(d => setSubs(d.submissions || []))
      .catch(() => setSubs([]))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    load()
    const t = setInterval(load, 30_000)
    return () => clearInterval(t)
  }, [])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24, maxWidth: 760, margin: '0 auto' }}>

      {/* header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 12, letterSpacing: 2, color: '#818cf8', fontWeight: 700, marginBottom: 4 }}>
            YOUR ACCOUNT
          </div>
          <h1 style={{ fontSize: 26, fontWeight: 800, color: '#f8fafc', margin: 0, letterSpacing: '-0.3px' }}>
            My Applications
          </h1>
          <p style={{ color: '#64748b', fontSize: 13.5, marginTop: 4 }}>
            Track all your submitted resumes. Status refreshes automatically.
          </p>
        </div>
        <Link to="/jobs" style={{
          background: 'linear-gradient(135deg,#6366f1,#8b5cf6)',
          color: '#fff', textDecoration: 'none', borderRadius: 10,
          padding: '10px 18px', fontWeight: 600, fontSize: 13.5,
          boxShadow: '0 6px 16px rgba(99,102,241,0.3)',
        }}>
          Browse jobs →
        </Link>
      </div>

      {/* status legend */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {Object.entries(RS).map(([k, s]) => (
          <span key={k} style={{
            fontSize: 12, fontWeight: 600, padding: '4px 12px', borderRadius: 999,
            background: s.bg, color: s.text, border: `1px solid ${s.border}`,
          }}>
            {s.icon} {s.label}
          </span>
        ))}
      </div>

      {/* list */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: '40px', color: '#64748b' }}>
          <div className="spinner" style={{
            width: 36, height: 36, border: '3px solid rgba(148,163,184,0.2)',
            borderTopColor: '#818cf8', borderRadius: '50%',
            animation: 'spin 0.9s linear infinite', display: 'inline-block',
          }} />
        </div>
      ) : subs.length === 0 ? (
        <div style={{
          textAlign: 'center', padding: '60px 24px', color: '#475569',
          border: '1px dashed #1e293b', borderRadius: 16,
        }}>
          <div style={{ fontSize: 48, marginBottom: 12, opacity: 0.4 }}>📭</div>
          <div style={{ fontSize: 16, fontWeight: 600, color: '#64748b', marginBottom: 6 }}>
            No applications yet
          </div>
          <div style={{ fontSize: 13.5, color: '#475569' }}>
            Head to the <Link to="/jobs" style={{ color: '#818cf8', fontWeight: 600 }}>job board</Link> to apply for open positions.
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {subs.map(s => {
            const rs = RS[s.result_status] || RS.pending
            return (
              <div key={s.id} style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                gap: 16, padding: '16px 20px', borderRadius: 14,
                background: 'rgba(15,23,42,0.6)', border: `1px solid ${rs.border}`,
                flexWrap: 'wrap',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                  <div style={{
                    width: 42, height: 42, borderRadius: 12, flexShrink: 0,
                    background: rs.bg, border: `1px solid ${rs.border}`,
                    display: 'grid', placeItems: 'center', fontSize: 20,
                  }}>{rs.icon}</div>
                  <div>
                    <div style={{ fontWeight: 700, color: '#f8fafc', fontSize: 15 }}>
                      {s.job_title || 'Unknown role'}
                    </div>
                    <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                      {s.candidate_name && <span>{s.candidate_name} · </span>}
                      Submitted {formatDate(s.created_at)}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0, flexWrap: 'wrap' }}>
                  <span style={{
                    padding: '5px 14px', borderRadius: 999, fontSize: 12.5, fontWeight: 700,
                    background: rs.bg, color: rs.text, border: `1px solid ${rs.border}`,
                  }}>{rs.label}</span>
                  {s.announced_at && (
                    <span style={{ fontSize: 11.5, color: '#475569' }}>
                      Decision: {formatDate(s.announced_at)}
                    </span>
                  )}
                  {s.job_id && (
                    <Link to={`/apply/${s.job_id}`} style={{
                      fontSize: 12.5, color: '#818cf8', fontWeight: 600, textDecoration: 'none',
                    }}>View job →</Link>
                  )}
                </div>
              </div>
            )
          })}
          <div style={{ fontSize: 11.5, color: '#334155', textAlign: 'right', marginTop: 4 }}>
            Refreshes every 30 s
          </div>
        </div>
      )}
    </div>
  )
}
