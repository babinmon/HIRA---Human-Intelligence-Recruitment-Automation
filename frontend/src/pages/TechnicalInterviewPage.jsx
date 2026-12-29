/**
 * TechnicalInterviewPage.jsx
 * ───────────────────────────
 * Candidate-facing AI technical interview.
 * URL: /technical/:token
 *
 * Flow:
 *  1. Load session (GET /technical/:token)
 *  2. Candidate selects programming language
 *  3. POST /technical/:token/start  → Qwen generates unique questions
 *  4. Answer each question in a textarea → POST /technical/:token/answer  (gets score + feedback)
 *  5. POST /technical/:token/finish → final score, stored in admin panel
 */

import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'

const LANGUAGES = ['Python', 'Java', 'C', 'C++', 'JavaScript', 'Go', 'Rust']

const DIFF_BADGE = {
  easy:   { bg:'rgba(34,197,94,0.1)',  border:'rgba(34,197,94,0.3)',  text:'#4ade80'  },
  medium: { bg:'rgba(234,179,8,0.1)',  border:'rgba(234,179,8,0.3)',  text:'#fde047'  },
  hard:   { bg:'rgba(239,68,68,0.1)',  border:'rgba(239,68,68,0.3)',  text:'#f87171'  },
}

function Spinner({ size = 36 }) {
  return (
    <div className="spinner" style={{
      width:size, height:size,
      border:`${size>24?4:2}px solid rgba(148,163,184,0.18)`,
      borderTopColor:'#818cf8', borderRadius:'50%',
      animation:'spin 0.9s linear infinite', display:'inline-block',
    }}/>
  )
}

function fmtFull(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString(undefined, {
      weekday:'short', year:'numeric', month:'short', day:'2-digit',
      hour:'2-digit', minute:'2-digit',
    })
  } catch { return iso }
}

/* ── Score donut ── */
function ScoreDonut({ pct, size = 120 }) {
  const r    = size / 2 - 10
  const circ = 2 * Math.PI * r
  const color = pct >= 70 ? '#4ade80' : pct >= 45 ? '#fde047' : '#f87171'
  const border= pct >= 70 ? '#16a34a' : pct >= 45 ? '#ca8a04' : '#dc2626'
  return (
    <div style={{ position:'relative', display:'inline-flex', alignItems:'center', justifyContent:'center' }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="#1e293b" strokeWidth={9}/>
        <circle cx={size/2} cy={size/2} r={r} fill="none"
          stroke={border} strokeWidth={9}
          strokeDasharray={circ}
          strokeDashoffset={circ*(1-pct/100)}
          strokeLinecap="round"
          transform={`rotate(-90 ${size/2} ${size/2})`}
          style={{ transition:'stroke-dashoffset 1.2s ease' }}
        />
      </svg>
      <div style={{ position:'absolute', textAlign:'center' }}>
        <div style={{ fontSize:size/5, fontWeight:900, color, lineHeight:1 }}>{pct.toFixed(0)}%</div>
        <div style={{ fontSize:size/12, color:'#64748b' }}>Score</div>
      </div>
    </div>
  )
}

export default function TechnicalInterviewPage() {
  const { token } = useParams()

  const [stage,       setStage]       = useState('loading')
  const [stageErr,    setStageErr]    = useState('')
  const [blockReason, setBlockReason] = useState('')
  const [session,     setSession]     = useState(null)

  // Language selection
  const [selectedLang, setSelectedLang] = useState('Python')

  // Test in progress
  const [currentIdx,   setCurrentIdx]   = useState(0)
  const [answers,      setAnswers]       = useState({})       // { qid: text }
  const [evaluated,    setEvaluated]     = useState({})       // { qid: {score,max_score,correct,feedback} }
  const [submitting,   setSubmitting]    = useState(false)    // submitting one answer
  const [finishing,    setFinishing]     = useState(false)
  const [answerErr,    setAnswerErr]     = useState('')

  // Done state
  const [finalScore,   setFinalScore]   = useState(null)

  /* ── 1. Load session ── */
  useEffect(() => {
    fetch(`/technical/${token}`)
      .then(r => r.json())
      .then(d => {
        if (d.error) { setStageErr(d.error); setStage('error'); return }
        const s = d.session
        setSession(s)
        if (s.block_reason) {
          setBlockReason(s.block_reason)
          setStage('blocked')
        } else if (s.status === 'submitted') {
          setFinalScore(s.score)
          // Rebuild evaluated from stored answers
          const ev = {}
          for (const a of s.answers || []) {
            ev[a.id] = { score:a.score, max_score:a.max_score, correct:a.correct, feedback:a.feedback }
          }
          setEvaluated(ev)
          setStage('done')
        } else if (s.status === 'started') {
          // Restore progress
          const ans = {}
          const ev  = {}
          for (const a of s.answers || []) {
            ans[a.id] = a.answer || ''
            ev[a.id]  = { score:a.score, max_score:a.max_score, correct:a.correct, feedback:a.feedback }
          }
          setAnswers(ans)
          setEvaluated(ev)
          setStage('test')
        } else {
          setStage('intro')
        }
      })
      .catch(e => { setStageErr(e.message); setStage('error') })
  }, [token])

  /* ── 2. Start ── */
  async function handleStart() {
    setStage('loading')
    try {
      const r    = await fetch(`/technical/${token}/start`, {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ language: selectedLang }),
      })
      const data = await r.json()
      if (data.error) throw new Error(data.error)
      setSession(data.session)
      setStage('test')
    } catch(e) { setStageErr(e.message); setStage('error') }
  }

  /* ── 3. Submit one answer ── */
  async function handleSubmitAnswer() {
    const q = questions[currentIdx]
    if (!q) return
    const ansText = (answers[q.id] || '').trim()
    if (!ansText) { setAnswerErr('Please write an answer before submitting.'); return }

    setSubmitting(true); setAnswerErr('')
    try {
      const r    = await fetch(`/technical/${token}/answer`, {
        method:'POST', headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ question_id: q.id, answer: ansText }),
      })
      const data = await r.json()
      if (data.error) throw new Error(data.error)
      setEvaluated(prev => ({ ...prev, [q.id]: data }))
    } catch(e) { setAnswerErr(e.message) }
    finally { setSubmitting(false) }
  }

  /* ── 4. Next question ── */
  function handleNext() {
    setAnswerErr('')
    if (currentIdx < questions.length - 1) setCurrentIdx(i => i + 1)
  }
  function handlePrev() {
    setAnswerErr('')
    if (currentIdx > 0) setCurrentIdx(i => i - 1)
  }

  /* ── 5. Finish ── */
  async function handleFinish() {
    setFinishing(true)
    try {
      const r    = await fetch(`/technical/${token}/finish`, { method:'POST' })
      const data = await r.json()
      if (data.error) throw new Error(data.error)
      setFinalScore(data.score ?? data.session?.score ?? 0)
      setSession(data.session)
      setStage('done')
    } catch(e) { setAnswerErr(e.message) }
    finally { setFinishing(false) }
  }

  const questions = session?.questions || []

  // Progress summary
  const answered   = Object.keys(answers).filter(k => (answers[k]||'').trim()).length
  const evalCount  = Object.keys(evaluated).length

  /* ═══ RENDER ═══ */

  if (stage === 'loading') return (
    <div style={{ display:'grid', placeItems:'center', minHeight:'70vh' }}>
      <div style={{ textAlign:'center' }}>
        <Spinner size={52}/>
        <div style={{ marginTop:18, color:'#94a3b8', fontSize:15 }}>Loading interview…</div>
      </div>
    </div>
  )

  if (stage === 'error') return (
    <div style={{ maxWidth:520, margin:'80px auto', textAlign:'center', padding:'0 20px' }}>
      <div style={{ fontSize:60, marginBottom:18 }}>🚫</div>
      <h2 style={{ color:'#f87171', fontSize:22, margin:'0 0 10px' }}>Interview unavailable</h2>
      <p style={{ color:'#64748b', fontSize:15, lineHeight:1.6 }}>{stageErr}</p>
    </div>
  )

  if (stage === 'blocked') return (
    <div style={{ maxWidth:520, margin:'80px auto', padding:'0 20px' }}>
      <div style={{ background:'rgba(15,23,42,0.85)', border:'1px solid #334155',
        borderRadius:20, padding:'44px 48px', textAlign:'center', boxShadow:'0 24px 60px rgba(0,0,0,0.5)' }}>
        <div style={{ fontSize:52, marginBottom:16 }}>🔒</div>
        <h1 style={{ fontSize:22, fontWeight:800, color:'#f8fafc', margin:'0 0 12px' }}>Unavailable</h1>
        <div style={{ padding:'14px 18px', borderRadius:12, marginBottom:20,
          background:'rgba(239,68,68,0.08)', border:'1px solid rgba(239,68,68,0.25)',
          fontSize:14, color:'#f87171', lineHeight:1.7 }}>{blockReason}</div>
        <p style={{ color:'#475569', fontSize:13 }}>
          Contact the hiring team if you believe this is an error.
        </p>
      </div>
    </div>
  )

  /* ── Intro: language selection ── */
  if (stage === 'intro') return (
    <div style={{ maxWidth:640, margin:'60px auto', padding:'0 20px' }}>
      <div style={{ background:'rgba(15,23,42,0.85)', border:'1px solid #1e293b',
        borderRadius:22, padding:'44px 48px', textAlign:'center',
        boxShadow:'0 24px 60px rgba(0,0,0,0.5)' }}>
        <div style={{ fontSize:52, marginBottom:16 }}>🎤</div>
        <div style={{ fontSize:11, letterSpacing:3, color:'#818cf8', fontWeight:700, marginBottom:8 }}>
          HIRA — TECHNICAL INTERVIEW
        </div>
        <h1 style={{ fontSize:24, fontWeight:900, color:'#f8fafc', margin:'0 0 6px' }}>
          Technical Interview
        </h1>
        {session?.job_title && (
          <p style={{ color:'#94a3b8', fontSize:14, marginBottom:4 }}>
            Role: <strong style={{ color:'#c7d2fe' }}>{session.job_title}</strong>
          </p>
        )}
        {session?.candidate_name && (
          <p style={{ color:'#64748b', fontSize:14, marginBottom:20 }}>
            Welcome, <strong style={{ color:'#e2e8f0' }}>{session.candidate_name}</strong>
          </p>
        )}

        {/* Window info */}
        {(session?.technical_open_at || session?.technical_close_at) && (
          <div style={{ background:'rgba(14,165,233,0.07)', border:'1px solid rgba(14,165,233,0.25)',
            borderRadius:12, padding:'14px 18px', margin:'0 0 20px', textAlign:'left' }}>
            <div style={{ fontSize:11.5, fontWeight:700, color:'#38bdf8', letterSpacing:1, marginBottom:8 }}>🗓️ INTERVIEW WINDOW</div>
            {session.technical_open_at && (
              <div style={{ display:'flex', justifyContent:'space-between', fontSize:13, marginBottom:5 }}>
                <span style={{ color:'#64748b' }}>Opens</span>
                <span style={{ color:'#e2e8f0', fontWeight:600 }}>🕒 {fmtFull(session.technical_open_at)}</span>
              </div>
            )}
            {session.technical_close_at && (
              <div style={{ display:'flex', justifyContent:'space-between', fontSize:13 }}>
                <span style={{ color:'#64748b' }}>Closes</span>
                <span style={{ color:'#f87171', fontWeight:600 }}>⏰ {fmtFull(session.technical_close_at)}</span>
              </div>
            )}
          </div>
        )}

        {/* Language selector */}
        <div style={{ margin:'0 0 24px', textAlign:'left' }}>
          <label style={{ fontSize:13.5, fontWeight:700, color:'#cbd5e1', display:'block', marginBottom:10 }}>
            Choose your primary programming language
          </label>
          <div style={{ display:'flex', flexWrap:'wrap', gap:8 }}>
            {LANGUAGES.map(lang => {
              const active = selectedLang === lang
              return (
                <button key={lang} onClick={() => setSelectedLang(lang)} style={{
                  padding:'8px 18px', borderRadius:10, fontSize:13.5, fontWeight:600,
                  cursor:'pointer', fontFamily:'inherit', border:'none',
                  background: active ? 'linear-gradient(135deg,#6366f1,#8b5cf6)' : 'rgba(30,41,59,0.8)',
                  color: active ? '#fff' : '#94a3b8',
                  boxShadow: active ? '0 4px 14px rgba(99,102,241,0.35)' : 'none',
                  transition:'all 0.12s',
                }}>
                  {lang}
                </button>
              )
            })}
          </div>
          <div style={{ fontSize:12, color:'#475569', marginTop:8 }}>
            Language-specific questions will be tailored to your choice.
          </div>
        </div>

        {/* Instructions */}
        <div style={{ background:'rgba(99,102,241,0.07)', border:'1px solid rgba(99,102,241,0.22)',
          borderRadius:14, padding:'18px 22px', margin:'0 0 28px', textAlign:'left' }}>
          <div style={{ fontWeight:700, color:'#a5b4fc', fontSize:13.5, marginBottom:10 }}>📋 How it works</div>
          <ul style={{ color:'#94a3b8', fontSize:13.5, lineHeight:2.1, paddingLeft:20, margin:0 }}>
            <li>You'll answer {session?.q_count || 10} technical questions covering OS, DBMS, CN, System Design &amp; {selectedLang}</li>
            <li>Each answer is evaluated by AI — you get <strong style={{ color:'#e2e8f0' }}>instant feedback</strong> per question</li>
            <li>Write clear, concise answers — 2 to 5 sentences is usually sufficient</li>
            <li>You can go back and edit previous answers before finishing</li>
            <li>Click <strong style={{ color:'#e2e8f0' }}>Finish Interview</strong> only when you're done with all questions</li>
          </ul>
        </div>

        <button onClick={handleStart} style={{
          background:'linear-gradient(135deg,#6366f1,#8b5cf6)',
          color:'#fff', border:'none', borderRadius:14,
          padding:'15px 48px', fontSize:17, fontWeight:800,
          cursor:'pointer', fontFamily:'inherit',
          boxShadow:'0 10px 30px rgba(99,102,241,0.4)',
        }}>
          Start Interview →
        </button>
        <div style={{ marginTop:16, fontSize:12.5, color:'#475569' }}>
          This link is personal — do not share it
        </div>
      </div>
    </div>
  )

  /* ── Test in progress ── */
  if (stage === 'test') {
    const q        = questions[currentIdx]
    const ansText  = answers[q?.id] || ''
    const evResult = evaluated[q?.id]
    const dc       = DIFF_BADGE[q?.difficulty] || DIFF_BADGE.medium

    return (
      <div style={{ display:'grid', gridTemplateColumns:'1fr 280px', gap:22, alignItems:'start' }}>

        {/* ── Left: question + answer ── */}
        <div style={{ display:'flex', flexDirection:'column', gap:16 }}>

          {/* Header */}
          <div style={{ background:'rgba(15,23,42,0.8)', border:'1px solid #1e293b', borderRadius:16,
            padding:'14px 20px', display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, flexWrap:'wrap' }}>
            <div>
              <div style={{ fontSize:11, letterSpacing:2, color:'#818cf8', fontWeight:700, marginBottom:2 }}>
                TECHNICAL INTERVIEW — {(session?.language||'').toUpperCase()}
              </div>
              <div style={{ fontWeight:800, color:'#f8fafc', fontSize:15 }}>
                {session?.candidate_name || 'Candidate'} · {session?.job_title || ''}
              </div>
            </div>
            <div style={{ display:'flex', gap:8, alignItems:'center', flexWrap:'wrap' }}>
              <span style={{ fontSize:12.5, color:'#64748b' }}>
                Question {currentIdx + 1} of {questions.length}
              </span>
              {/* Language badge */}
              <span style={{ padding:'3px 10px', borderRadius:999, fontSize:12, fontWeight:700,
                background:'rgba(99,102,241,0.12)', color:'#a5b4fc', border:'1px solid rgba(99,102,241,0.3)' }}>
                {session?.language}
              </span>
            </div>
          </div>

          {/* Progress bar */}
          <div style={{ height:6, background:'#1e293b', borderRadius:999, overflow:'hidden' }}>
            <div style={{
              height:'100%', borderRadius:999,
              width:`${((currentIdx+1)/questions.length)*100}%`,
              background:'linear-gradient(90deg,#6366f1,#8b5cf6)',
              transition:'width 0.3s ease',
            }}/>
          </div>

          {/* Question card */}
          {q && (
            <div style={{ background:'rgba(15,23,42,0.7)', border:'1px solid #1e293b',
              borderRadius:18, padding:'24px 26px' }}>
              <div style={{ display:'flex', justifyContent:'space-between', marginBottom:14, gap:8, flexWrap:'wrap' }}>
                <span style={{ fontSize:12, fontWeight:700, color:'#818cf8',
                  padding:'3px 10px', borderRadius:999,
                  background:'rgba(129,140,248,0.1)', border:'1px solid rgba(129,140,248,0.3)' }}>
                  {q.topic}
                </span>
                <span style={{
                  fontSize:11.5, fontWeight:700, padding:'3px 10px', borderRadius:999,
                  background:dc.bg, border:`1px solid ${dc.border}`, color:dc.text,
                  textTransform:'uppercase',
                }}>
                  {q.difficulty}
                </span>
              </div>

              <h2 style={{ fontSize:18, fontWeight:700, color:'#f8fafc', lineHeight:1.5, marginBottom:18 }}>
                {q.question}
              </h2>

              <div style={{ marginBottom:4 }}>
                <label style={{ fontSize:13, fontWeight:600, color:'#94a3b8', display:'block', marginBottom:6 }}>
                  Your Answer
                  <span style={{ marginLeft:8, fontSize:11.5, color:'#475569', fontWeight:400 }}>
                    (write clearly — AI will evaluate this)
                  </span>
                </label>
                <textarea
                  value={ansText}
                  onChange={e => setAnswers(prev => ({ ...prev, [q.id]: e.target.value }))}
                  placeholder="Write your answer here…"
                  rows={7}
                  style={{
                    width:'100%', background:'#0f172a', border:'1px solid #334155',
                    borderRadius:12, color:'#e2e8f0', padding:'14px 16px',
                    fontSize:14.5, lineHeight:1.7, resize:'vertical', outline:'none',
                    fontFamily:'inherit',
                  }}
                />
              </div>

              {answerErr && (
                <div style={{ background:'rgba(239,68,68,0.1)', border:'1px solid rgba(239,68,68,0.3)',
                  borderRadius:10, padding:'10px 14px', color:'#f87171', fontSize:13.5, marginTop:8 }}>
                  ⚠️ {answerErr}
                </div>
              )}

              {/* Submit answer button */}
              {!evResult && (
                <button onClick={handleSubmitAnswer} disabled={submitting || !ansText.trim()} style={{
                  marginTop:12,
                  background: submitting || !ansText.trim() ? '#334155' : 'linear-gradient(135deg,#0369a1,#0ea5e9)',
                  color: submitting || !ansText.trim() ? '#94a3b8' : '#fff',
                  border:'none', borderRadius:10, padding:'11px 24px',
                  fontSize:14, fontWeight:700, cursor: submitting ? 'not-allowed' : 'pointer',
                  fontFamily:'inherit', display:'flex', alignItems:'center', gap:8,
                }}>
                  {submitting ? <><Spinner size={15}/> Evaluating…</> : '✅ Submit & Evaluate Answer'}
                </button>
              )}
            </div>
          )}

          {/* AI Feedback */}
          {evResult && (
            <div style={{
              padding:'18px 22px', borderRadius:14,
              background: evResult.correct ? 'rgba(34,197,94,0.07)' : 'rgba(239,68,68,0.07)',
              border: `1px solid ${evResult.correct ? 'rgba(34,197,94,0.3)' : 'rgba(239,68,68,0.3)'}`,
            }}>
              <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:10, flexWrap:'wrap', gap:8 }}>
                <span style={{ fontWeight:700, color: evResult.correct ? '#4ade80' : '#f87171', fontSize:15 }}>
                  {evResult.correct ? '✅ Correct' : '❌ Needs Improvement'}
                </span>
                <span style={{ fontSize:14, fontWeight:800,
                  color: evResult.correct ? '#4ade80' : '#f87171' }}>
                  {evResult.score} / {evResult.max_score} pts
                </span>
              </div>
              <p style={{ fontSize:13.5, color:'#94a3b8', lineHeight:1.7, margin:0 }}>
                <strong style={{ color:'#cbd5e1' }}>Feedback:</strong> {evResult.feedback}
              </p>
            </div>
          )}

          {/* Navigation */}
          <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
            <button onClick={handlePrev} disabled={currentIdx===0} style={{
              padding:'10px 20px', borderRadius:10, fontSize:14, fontWeight:600,
              cursor:currentIdx===0?'not-allowed':'pointer', fontFamily:'inherit',
              background:'rgba(30,41,59,0.7)', border:'1px solid #334155',
              color:currentIdx===0?'#334155':'#cbd5e1', opacity:currentIdx===0?0.45:1,
            }}>← Previous</button>

            {currentIdx < questions.length - 1 ? (
              <button onClick={handleNext} style={{
                padding:'10px 20px', borderRadius:10, fontSize:14, fontWeight:600,
                cursor:'pointer', fontFamily:'inherit',
                background:'rgba(6,182,212,0.1)', border:'1px solid rgba(6,182,212,0.3)', color:'#38bdf8',
              }}>Next Question →</button>
            ) : null}

            <button onClick={handleFinish} disabled={finishing || answered < questions.length} style={{
              marginLeft:'auto', padding:'10px 24px', borderRadius:10, fontSize:14, fontWeight:700,
              cursor: (finishing || answered < questions.length) ? 'not-allowed' : 'pointer',
              fontFamily:'inherit', border:'none',
              background: (finishing || answered < questions.length)
                ? '#334155' : 'linear-gradient(135deg,#15803d,#16a34a)',
              color: (finishing || answered < questions.length) ? '#94a3b8' : '#fff',
              boxShadow: (finishing || answered < questions.length) ? 'none' : '0 6px 18px rgba(22,163,74,0.35)',
              display:'flex', alignItems:'center', gap:8,
            }}>
              {finishing ? <><Spinner size={15}/> Finishing…</> : `🏁 Finish Interview`}
            </button>
          </div>

          {answered < questions.length && (
            <div style={{ fontSize:12, color:'#475569', textAlign:'right' }}>
              Answer all {questions.length} questions to finish ({questions.length - answered} remaining)
            </div>
          )}
        </div>

        {/* ── Right sidebar ── */}
        <div style={{ display:'flex', flexDirection:'column', gap:14 }}>

          {/* Question navigator */}
          <div style={{ background:'rgba(15,23,42,0.7)', border:'1px solid #1e293b', borderRadius:16, padding:'16px' }}>
            <div style={{ fontSize:11, letterSpacing:2, color:'#64748b', fontWeight:700, marginBottom:12 }}>
              NAVIGATOR
            </div>
            <div style={{ display:'grid', gridTemplateColumns:'repeat(5,1fr)', gap:5 }}>
              {questions.map((q, i) => {
                const isActive  = i === currentIdx
                const hasAns    = !!(answers[q.id]||'').trim()
                const isEval    = !!evaluated[q.id]
                const isCorrect = evaluated[q.id]?.correct
                const bg = isActive   ? '#4f46e5'
                  : isCorrect ? 'rgba(34,197,94,0.15)'
                  : isEval    ? 'rgba(239,68,68,0.12)'
                  : hasAns    ? 'rgba(99,102,241,0.12)'
                  : '#1e293b'
                const borderC = isActive   ? '#6366f1'
                  : isCorrect ? 'rgba(34,197,94,0.5)'
                  : isEval    ? 'rgba(239,68,68,0.4)'
                  : hasAns    ? 'rgba(99,102,241,0.4)'
                  : '#334155'
                const textC = isActive?'#fff':isCorrect?'#4ade80':isEval?'#f87171':hasAns?'#a5b4fc':'#94a3b8'
                return (
                  <button key={q.id} onClick={() => { setCurrentIdx(i); setAnswerErr('') }} style={{
                    background:bg, border:`1px solid ${borderC}`, borderRadius:7,
                    color:textC, fontWeight:700, fontSize:12, padding:'6px 0',
                    cursor:'pointer', fontFamily:'inherit',
                    outline:isActive?'2px solid #818cf8':'none', outlineOffset:2,
                  }}>{i+1}</button>
                )
              })}
            </div>
          </div>

          {/* Progress summary */}
          <div style={{ background:'rgba(15,23,42,0.7)', border:'1px solid #1e293b', borderRadius:16, padding:'16px' }}>
            <div style={{ fontSize:11, letterSpacing:2, color:'#64748b', fontWeight:700, marginBottom:12 }}>
              PROGRESS
            </div>
            {[
              ['Question',  `${currentIdx+1} / ${questions.length}`, '#818cf8'],
              ['Answered',  answered,   '#a5b4fc'],
              ['Evaluated', evalCount,  '#4ade80'],
            ].map(([l,v,c]) => (
              <div key={l} style={{ display:'flex', justifyContent:'space-between', fontSize:13, color:'#64748b', marginBottom:8 }}>
                <span>{l}</span><strong style={{ color:c }}>{v}</strong>
              </div>
            ))}
            {evalCount > 0 && (() => {
              const pts    = Object.values(evaluated).reduce((s,e)=>s+(e.score||0),0)
              const maxPts = Object.values(evaluated).reduce((s,e)=>s+(e.max_score||10),0)
              const live   = maxPts ? Math.round(pts/maxPts*100) : 0
              return (
                <div style={{ marginTop:8 }}>
                  <div style={{ display:'flex', justifyContent:'space-between', fontSize:12.5, color:'#64748b', marginBottom:4 }}>
                    <span>Live score</span>
                    <span style={{ color: live>=70?'#4ade80':live>=45?'#fde047':'#f87171', fontWeight:700 }}>{live}%</span>
                  </div>
                  <div style={{ height:5, background:'#0f172a', borderRadius:999, overflow:'hidden' }}>
                    <div style={{ width:`${live}%`, height:'100%', borderRadius:999,
                      background: live>=70?'linear-gradient(90deg,#22c55e,#10b981)':live>=45?'linear-gradient(90deg,#f59e0b,#eab308)':'linear-gradient(90deg,#f97316,#ef4444)',
                      transition:'width 0.5s ease' }}/>
                  </div>
                </div>
              )
            })()}
            <div style={{ marginTop:10, fontSize:11.5, color:'#475569', lineHeight:1.6 }}>
              Submit each answer to see AI feedback.
            </div>
          </div>
        </div>
      </div>
    )
  }

  /* ── Done ── */
  if (stage === 'done') {
    const pct      = finalScore ?? session?.score ?? 0
    const questions2 = session?.questions || []
    const answers2   = session?.answers   || []

    return (
      <div style={{ maxWidth:760, margin:'0 auto', display:'flex', flexDirection:'column', gap:22 }}>

        {/* Header */}
        <div style={{ background:'linear-gradient(135deg,#0b1120,#1e1b4b)', border:'1px solid #312e81',
          borderRadius:20, padding:'24px 28px' }}>
          <div style={{ fontSize:11, letterSpacing:2, color:'#818cf8', fontWeight:700, marginBottom:6 }}>
            INTERVIEW COMPLETE
          </div>
          <h1 style={{ fontSize:24, fontWeight:800, color:'#f8fafc', margin:0 }}>
            {session?.candidate_name || 'Candidate'} — Technical Interview
          </h1>
          {session?.job_title && (
            <p style={{ color:'#94a3b8', fontSize:13.5, marginTop:6, marginBottom:0 }}>
              {session.job_title} · Language: <strong style={{ color:'#c7d2fe' }}>{session.language}</strong>
            </p>
          )}
        </div>

        {/* Score */}
        <div style={{ background:'rgba(15,23,42,0.8)', border:'1px solid #1e293b',
          borderRadius:20, padding:'36px', textAlign:'center' }}>
          <ScoreDonut pct={pct} size={140}/>
          <h2 style={{ fontSize:20, fontWeight:800, color:'#f8fafc', marginTop:16, marginBottom:6 }}>
            Interview Complete!
          </h2>
          <p style={{ fontSize:14, color:'#64748b' }}>
            Your responses have been evaluated and shared with the hiring team.
          </p>
          <div style={{ display:'flex', gap:14, justifyContent:'center', marginTop:16, flexWrap:'wrap' }}>
            {[
              ['Total Questions', questions2.length, '#818cf8'],
              ['Correct', answers2.filter(a=>a.correct).length, '#4ade80'],
              ['Needs Improvement', answers2.filter(a=>!a.correct).length, '#f87171'],
            ].map(([l,v,c]) => (
              <div key={l} style={{ padding:'10px 18px', borderRadius:12,
                background:'rgba(255,255,255,0.04)', border:'1px solid #1e293b', textAlign:'center' }}>
                <div style={{ fontSize:22, fontWeight:800, color:c }}>{v}</div>
                <div style={{ fontSize:12, color:'#64748b' }}>{l}</div>
              </div>
            ))}
          </div>
        </div>

        {/* Per-question review */}
        <div style={{ background:'rgba(15,23,42,0.7)', border:'1px solid #1e293b', borderRadius:16, overflow:'hidden' }}>
          <div style={{ padding:'16px 20px', borderBottom:'1px solid #1e293b', fontSize:15, fontWeight:700, color:'#f8fafc' }}>
            📋 Question-by-Question Review
          </div>
          <div style={{ padding:'16px 20px', display:'flex', flexDirection:'column', gap:16 }}>
            {questions2.map((q, i) => {
              const ans = answers2.find(a => a.id === q.id)
              const dc2 = DIFF_BADGE[q.difficulty] || DIFF_BADGE.medium
              return (
                <div key={q.id} style={{
                  padding:'16px 18px', borderRadius:12,
                  background: ans?.correct ? 'rgba(34,197,94,0.05)' : 'rgba(239,68,68,0.04)',
                  border: `1px solid ${ans?.correct ? 'rgba(34,197,94,0.2)' : 'rgba(239,68,68,0.15)'}`,
                }}>
                  <div style={{ display:'flex', justifyContent:'space-between', marginBottom:8, gap:8, flexWrap:'wrap' }}>
                    <div style={{ display:'flex', gap:8, alignItems:'center' }}>
                      <span style={{ fontSize:13, fontWeight:600, color:'#475569' }}>Q{i+1}</span>
                      <span style={{ fontSize:11.5, padding:'2px 8px', borderRadius:999,
                        background:'rgba(129,140,248,0.1)', border:'1px solid rgba(129,140,248,0.25)', color:'#818cf8', fontWeight:600 }}>
                        {q.topic}
                      </span>
                      <span style={{ fontSize:11, padding:'2px 7px', borderRadius:999,
                        background:dc2.bg, border:`1px solid ${dc2.border}`, color:dc2.text, fontWeight:600 }}>
                        {q.difficulty}
                      </span>
                    </div>
                    {ans && (
                      <span style={{ fontWeight:800, fontSize:13.5,
                        color: ans.correct ? '#4ade80' : '#f87171' }}>
                        {ans.score} / {ans.max_score}
                      </span>
                    )}
                  </div>
                  <p style={{ fontSize:14, color:'#e2e8f0', fontWeight:500, margin:'0 0 8px', lineHeight:1.55 }}>
                    {q.question}
                  </p>
                  {ans ? (
                    <>
                      <div style={{ fontSize:13, color:'#64748b', marginBottom:4, fontWeight:600 }}>Your answer:</div>
                      <p style={{ fontSize:13, color:'#94a3b8', lineHeight:1.6, margin:'0 0 8px',
                        background:'rgba(15,23,42,0.5)', padding:'10px 12px', borderRadius:9,
                        border:'1px solid #1e293b' }}>
                        {ans.answer || '(No answer)'}
                      </p>
                      <div style={{ fontSize:13, color:'#64748b', fontWeight:600 }}>AI Feedback:</div>
                      <p style={{ fontSize:13, color:'#94a3b8', lineHeight:1.6, margin:'4px 0 0' }}>
                        {ans.feedback}
                      </p>
                    </>
                  ) : (
                    <p style={{ fontSize:13, color:'#475569', margin:0 }}>Not answered.</p>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        <div style={{ textAlign:'center', fontSize:13.5, color:'#475569', padding:'14px',
          borderTop:'1px solid #1e293b' }}>
          Your results have been shared with the hiring team. ✅
        </div>
      </div>
    )
  }

  return null
}
