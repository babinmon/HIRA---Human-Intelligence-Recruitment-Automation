/**
 * CodingPage.jsx
 * ──────────────
 * Candidate-facing coding round page.
 * Opened via the link in the coding-round invitation email:
 *   /coding/:sessionId
 *
 * Flow:
 *  1. GET /coding/:id/handle  → load session info + problems
 *  2. Candidate reviews problems on Codeforces, solves them
 *  3. Candidate submits their CF handle → POST /coding/:id/submit-handle
 *  4. Confirmation screen
 */

import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'

function fmtFull(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString(undefined, {
      weekday:'short', year:'numeric', month:'short', day:'2-digit',
      hour:'2-digit', minute:'2-digit',
    })
  } catch { return iso }
}

function Spinner({ size = 40 }) {
  return (
    <div className="spinner" style={{
      width:size, height:size,
      border:`${size>24?4:2}px solid rgba(148,163,184,0.18)`,
      borderTopColor:'#818cf8', borderRadius:'50%',
      animation:'spin 0.9s linear infinite', display:'inline-block',
    }}/>
  )
}

const DIFF_COLORS = {
  easy:   { bg:'rgba(34,197,94,0.1)',  border:'rgba(34,197,94,0.3)',  text:'#4ade80'  },
  medium: { bg:'rgba(234,179,8,0.1)',  border:'rgba(234,179,8,0.3)',  text:'#fde047'  },
  hard:   { bg:'rgba(239,68,68,0.1)',  border:'rgba(239,68,68,0.3)',  text:'#f87171'  },
}

export default function CodingPage() {
  const { sessionId } = useParams()

  const [stage,   setStage]   = useState('loading') // loading|intro|done|error
  const [data,    setData]    = useState(null)
  const [errMsg,  setErrMsg]  = useState('')
  const [handle,  setHandle]  = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitErr,  setSubmitErr]  = useState('')

  useEffect(() => {
    fetch(`/coding/${sessionId}/handle`)
      .then(r => r.json())
      .then(d => {
        if (d.error) { setErrMsg(d.error); setStage('error'); return }
        setData(d)
        if (d.status === 'handle_set' || d.status === 'results_fetched') {
          setStage('done')
        } else {
          setStage('intro')
        }
      })
      .catch(e => { setErrMsg(e.message); setStage('error') })
  }, [sessionId])

  async function handleSubmit(e) {
    e.preventDefault()
    if (!handle.trim()) { setSubmitErr('Please enter your Codeforces handle.'); return }
    setSubmitting(true); setSubmitErr('')
    try {
      const res  = await fetch(`/coding/${sessionId}/submit-handle`, {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ cf_handle: handle.trim() }),
      })
      const d = await res.json()
      if (!res.ok) throw new Error(d.error || 'Submission failed')
      setStage('done')
    } catch(e) { setSubmitErr(e.message) }
    finally { setSubmitting(false) }
  }

  /* ── Loading ── */
  if (stage === 'loading') return (
    <div style={{ display:'grid', placeItems:'center', minHeight:'70vh' }}>
      <div style={{ textAlign:'center' }}>
        <Spinner size={52}/>
        <div style={{ marginTop:18, color:'#94a3b8', fontSize:15 }}>Loading coding round…</div>
      </div>
    </div>
  )

  /* ── Error ── */
  if (stage === 'error') return (
    <div style={{ maxWidth:520, margin:'80px auto', textAlign:'center', padding:'0 20px' }}>
      <div style={{ fontSize:60, marginBottom:18 }}>🚫</div>
      <h2 style={{ color:'#f87171', fontSize:22, margin:'0 0 10px' }}>Link unavailable</h2>
      <p style={{ color:'#64748b', fontSize:15, lineHeight:1.6 }}>{errMsg}</p>
    </div>
  )

  /* ── Done / already submitted ── */
  if (stage === 'done') return (
    <div style={{ maxWidth:560, margin:'80px auto', padding:'0 20px' }}>
      <div style={{
        background:'rgba(15,23,42,0.85)', border:'1px solid rgba(34,197,94,0.3)',
        borderRadius:22, padding:'44px 48px', textAlign:'center',
        boxShadow:'0 24px 60px rgba(0,0,0,0.5)',
        backgroundImage:'radial-gradient(ellipse at top, rgba(34,197,94,0.08), transparent 60%)',
      }}>
        <div style={{ fontSize:56, marginBottom:16 }}>✅</div>
        <h1 style={{ fontSize:24, fontWeight:900, color:'#4ade80', margin:'0 0 8px' }}>
          Handle Registered!
        </h1>
        <p style={{ color:'#94a3b8', fontSize:15, marginBottom:20 }}>
          Your Codeforces handle has been recorded.
        </p>
        <div style={{
          background:'rgba(34,197,94,0.08)', border:'1px solid rgba(34,197,94,0.25)',
          borderRadius:12, padding:'16px 20px', marginBottom:20,
        }}>
          <div style={{ fontSize:13, color:'#64748b', marginBottom:4 }}>Registered handle</div>
          <div style={{ fontSize:18, fontWeight:800, color:'#f8fafc' }}>
            {data?.cf_handle || handle}
          </div>
        </div>
        <p style={{ fontSize:13.5, color:'#475569', lineHeight:1.7 }}>
          The hiring team will check your Codeforces submissions after the window closes
          and notify you of the result by email.
        </p>
        <div style={{
          marginTop:20, padding:'12px 16px', borderRadius:10, fontSize:12.5,
          background:'rgba(99,102,241,0.07)', border:'1px solid rgba(99,102,241,0.2)',
          color:'#94a3b8', lineHeight:1.6,
        }}>
          💡 Make sure you solve the problems from your registered account before the deadline.
        </div>
      </div>
    </div>
  )

  /* ── Intro — show problems + handle form ── */
  const problems   = data?.problems || []
  const jobTitle   = data?.job_title || ''
  const candName   = data?.candidate_name || ''
  const openAt     = data?.coding_open_at
  const closeAt    = data?.coding_close_at

  // Group by difficulty for display
  const easy   = problems.filter(p => (p.difficulty||'easy').toLowerCase() === 'easy')
  const medium = problems.filter(p => (p.difficulty||'').toLowerCase() === 'medium')
  const hard   = problems.filter(p => (p.difficulty||'').toLowerCase() === 'hard')

  function ProblemGroup({ label, items, color }) {
    if (!items.length) return null
    const c = DIFF_COLORS[color] || DIFF_COLORS.easy
    return (
      <div style={{ marginBottom:16 }}>
        <div style={{
          display:'inline-flex', alignItems:'center', gap:6,
          padding:'3px 10px', borderRadius:999, fontSize:12, fontWeight:700,
          background:c.bg, border:`1px solid ${c.border}`, color:c.text,
          marginBottom:10,
        }}>{label}</div>
        <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
          {items.map((p, i) => (
            <a key={i} href={p.url} target="_blank" rel="noreferrer"
              style={{
                display:'flex', alignItems:'center', justifyContent:'space-between',
                padding:'12px 16px', borderRadius:12,
                background:'rgba(15,23,42,0.6)', border:`1px solid ${c.border}40`,
                textDecoration:'none', gap:12,
                transition:'border-color 0.15s',
              }}
              onMouseEnter={e => e.currentTarget.style.borderColor = c.border}
              onMouseLeave={e => e.currentTarget.style.borderColor = `${c.border}40`}
            >
              <div>
                <div style={{ fontWeight:700, color:'#f8fafc', fontSize:14 }}>{p.title}</div>
                <div style={{ fontSize:12, color:'#475569', marginTop:2 }}>
                  CF {p.contestId}{p.index}
                  {p.rating && <span style={{ marginLeft:8 }}>⭐ {p.rating}</span>}
                  {(p.tags||[]).slice(0,3).map(t => (
                    <span key={t} style={{ marginLeft:6, color:'#334155' }}>{t}</span>
                  ))}
                </div>
              </div>
              <span style={{ fontSize:12, color:c.text, fontWeight:700, whiteSpace:'nowrap' }}>
                Open ↗
              </span>
            </a>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div style={{ maxWidth:680, margin:'40px auto', padding:'0 20px', display:'flex', flexDirection:'column', gap:24 }}>

      {/* Header */}
      <div style={{
        background:'linear-gradient(135deg,#0b1120,#1e1b4b)', border:'1px solid #312e81',
        borderRadius:20, padding:'28px 32px', position:'relative', overflow:'hidden',
      }}>
        <div style={{ position:'absolute', inset:0, pointerEvents:'none',
          background:'radial-gradient(600px circle at 10% 0%, rgba(99,102,241,0.2), transparent 55%)' }}/>
        <div style={{ position:'relative' }}>
          <div style={{ fontSize:11, letterSpacing:3, color:'#818cf8', fontWeight:700, marginBottom:6 }}>
            HIRA RECRUITMENT — CODING ROUND
          </div>
          <h1 style={{ fontSize:24, fontWeight:900, color:'#f8fafc', margin:'0 0 6px' }}>
            {jobTitle || 'Coding Assessment'}
          </h1>
          {candName && (
            <p style={{ color:'#64748b', fontSize:14, margin:0 }}>
              Welcome, <strong style={{ color:'#e2e8f0' }}>{candName}</strong>
            </p>
          )}
        </div>
      </div>

      {/* Window schedule */}
      {(openAt || closeAt) && (
        <div style={{
          background:'rgba(14,165,233,0.07)', border:'1px solid rgba(14,165,233,0.25)',
          borderRadius:14, padding:'16px 18px',
        }}>
          <div style={{ fontSize:12, fontWeight:700, color:'#38bdf8', letterSpacing:1, marginBottom:10 }}>
            🗓️ CODING WINDOW
          </div>
          <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
            {openAt && (
              <div style={{ display:'flex', justifyContent:'space-between', gap:12, fontSize:13 }}>
                <span style={{ color:'#64748b' }}>Window opens</span>
                <span style={{ color:'#e2e8f0', fontWeight:600 }}>🕒 {fmtFull(openAt)}</span>
              </div>
            )}
            {closeAt && (
              <div style={{ display:'flex', justifyContent:'space-between', gap:12, fontSize:13 }}>
                <span style={{ color:'#64748b' }}>Solve by (window closes)</span>
                <span style={{ color:'#f87171', fontWeight:600 }}>⏰ {fmtFull(closeAt)}</span>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Problems */}
      <div style={{
        background:'rgba(15,23,42,0.7)', border:'1px solid #1e293b',
        borderRadius:16, padding:'22px 24px',
      }}>
        <div style={{ fontSize:12, fontWeight:700, color:'#94a3b8', letterSpacing:1, marginBottom:16 }}>
          YOUR PROBLEMS — click each to open on Codeforces
        </div>
        {problems.length === 0 ? (
          <div style={{ color:'#475569', fontSize:14 }}>No problems assigned yet.</div>
        ) : (
          <>
            <ProblemGroup label="🟢 Easy"   items={easy}   color="easy"   />
            <ProblemGroup label="🟡 Medium" items={medium} color="medium" />
            <ProblemGroup label="🔴 Hard"   items={hard}   color="hard"   />
          </>
        )}
      </div>

      {/* Instructions */}
      <div style={{
        background:'rgba(99,102,241,0.06)', border:'1px solid rgba(99,102,241,0.2)',
        borderRadius:14, padding:'18px 20px',
      }}>
        <div style={{ fontSize:12, fontWeight:700, color:'#a5b4fc', letterSpacing:1, marginBottom:10 }}>
          📋 INSTRUCTIONS
        </div>
        <ol style={{ color:'#94a3b8', fontSize:13.5, lineHeight:2.1, paddingLeft:20, margin:0 }}>
          <li>Log in to <a href="https://codeforces.com" target="_blank" rel="noreferrer"
            style={{ color:'#818cf8', fontWeight:600 }}>codeforces.com</a> (create a free account if needed).</li>
          <li>Solve the problems above from your Codeforces account within the time window.</li>
          <li>Register your <strong style={{ color:'#e2e8f0' }}>Codeforces handle</strong> below — we'll check your submissions automatically.</li>
          <li>Your score is based on <strong style={{ color:'#e2e8f0' }}>problems solved</strong> weighted by difficulty.</li>
          <li>This link is <strong style={{ color:'#f87171' }}>personal</strong> — do not share it.</li>
        </ol>
      </div>

      {/* Handle form */}
      <div style={{
        background:'rgba(15,23,42,0.7)', border:'1px solid #1e293b',
        borderRadius:16, padding:'24px 26px',
      }}>
        <div style={{ fontSize:16, fontWeight:700, color:'#f8fafc', marginBottom:6 }}>
          🔗 Register Your Codeforces Handle
        </div>
        <p style={{ color:'#64748b', fontSize:13.5, marginBottom:18, lineHeight:1.6 }}>
          Enter your exact Codeforces username. This is how we'll verify your submissions.
        </p>
        <form onSubmit={handleSubmit} style={{ display:'flex', flexDirection:'column', gap:14 }}>
          <div>
            <label style={{ fontSize:13, fontWeight:600, color:'#cbd5e1', display:'block', marginBottom:6 }}>
              Codeforces Handle
            </label>
            <input
              type="text"
              value={handle}
              onChange={e => setHandle(e.target.value)}
              placeholder="e.g. tourist"
              required
              style={{
                width:'100%', background:'#0f172a', border:'1px solid #334155',
                borderRadius:10, color:'#e2e8f0', padding:'11px 14px', fontSize:15,
                outline:'none', fontFamily:'inherit',
              }}
            />
            <div style={{ fontSize:12, color:'#475569', marginTop:5 }}>
              Your handle is visible at the top of your{' '}
              <a href="https://codeforces.com/profile" target="_blank" rel="noreferrer"
                style={{ color:'#818cf8', fontWeight:600 }}>CF profile page</a>.
            </div>
          </div>

          {submitErr && (
            <div style={{
              background:'rgba(239,68,68,0.1)', border:'1px solid rgba(239,68,68,0.35)',
              borderRadius:10, padding:'11px 14px', color:'#f87171', fontSize:13.5,
            }}>⚠️ {submitErr}</div>
          )}

          <button type="submit" disabled={submitting} style={{
            background: submitting ? '#334155' : 'linear-gradient(135deg,#6366f1,#8b5cf6)',
            color: submitting ? '#94a3b8' : '#fff',
            border:'none', borderRadius:12, padding:'13px 24px',
            fontSize:15, fontWeight:700, cursor: submitting ? 'not-allowed' : 'pointer',
            boxShadow: submitting ? 'none' : '0 8px 24px rgba(99,102,241,0.35)',
            display:'flex', alignItems:'center', justifyContent:'center', gap:8,
            fontFamily:'inherit',
          }}>
            {submitting ? <><Spinner size={16}/> Registering…</> : '✅ Register Handle'}
          </button>
        </form>
      </div>
    </div>
  )
}
