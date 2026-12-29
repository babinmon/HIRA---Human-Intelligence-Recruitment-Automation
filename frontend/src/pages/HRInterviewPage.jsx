/**
 * HRInterviewPage.jsx
 * ────────────────────
 * Candidate-facing AI HR interview with speech-to-text.
 * URL: /hr/:token
 *
 * Flow:
 *  1. Load session (GET /hr/:token)
 *  2. Candidate enters experience level → POST /hr/:token/start
 *     → Qwen generates unique randomized questions (logical/behavioral/situational/intro)
 *  3. For each question, candidate answers via microphone (Web Speech API) or text
 *     → POST /hr/:token/answer → Qwen scores + gives feedback
 *  4. POST /hr/:token/finish → final score shown
 */

import { useEffect, useRef, useState, useCallback } from 'react'
import { useParams } from 'react-router-dom'

const EXPERIENCE_LEVELS = [
  'Fresher / Intern',
  '1 year',
  '2 years',
  '3 years',
  '4 years',
  '5 years',
  '6+ years',
]

const TYPE_META = {
  logical:      { icon: '🧩', color: '#38bdf8', bg: 'rgba(14,165,233,0.08)',  border: 'rgba(14,165,233,0.25)',  label: 'Logical Thinking'  },
  behavioral:   { icon: '🌟', color: '#a78bfa', bg: 'rgba(124,58,237,0.08)', border: 'rgba(124,58,237,0.25)', label: 'Behavioral'          },
  introduction: { icon: '👤', color: '#4ade80', bg: 'rgba(34,197,94,0.08)',  border: 'rgba(34,197,94,0.25)',  label: 'Self-Introduction'   },
  situational:  { icon: '🎯', color: '#fbbf24', bg: 'rgba(245,158,11,0.08)', border: 'rgba(245,158,11,0.25)', label: 'Situational'         },
}

/* ── Helpers ── */
function Spinner({ size = 36 }) {
  return (
    <div className="spinner" style={{
      width: size, height: size,
      border: `${size > 24 ? 4 : 2}px solid rgba(148,163,184,0.18)`,
      borderTopColor: '#818cf8', borderRadius: '50%',
      animation: 'spin 0.9s linear infinite', display: 'inline-block',
    }} />
  )
}

function fmtFull(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString(undefined, {
      weekday: 'short', year: 'numeric', month: 'short', day: '2-digit',
      hour: '2-digit', minute: '2-digit',
    })
  } catch { return iso }
}

function ScoreDonut({ pct, size = 120 }) {
  const r    = size / 2 - 10
  const circ = 2 * Math.PI * r
  const color  = pct >= 70 ? '#4ade80' : pct >= 45 ? '#fde047' : '#f87171'
  const border = pct >= 70 ? '#16a34a' : pct >= 45 ? '#ca8a04' : '#dc2626'
  return (
    <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#1e293b" strokeWidth={9} />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none"
          stroke={border} strokeWidth={9}
          strokeDasharray={circ}
          strokeDashoffset={circ * (1 - pct / 100)}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: 'stroke-dashoffset 1.2s ease' }}
        />
      </svg>
      <div style={{ position: 'absolute', textAlign: 'center' }}>
        <div style={{ fontSize: size / 5, fontWeight: 900, color, lineHeight: 1 }}>{pct.toFixed(0)}%</div>
        <div style={{ fontSize: size / 12, color: '#64748b' }}>Score</div>
      </div>
    </div>
  )
}

/* ── Speech-to-Text Hook ── */
function useSpeechRecognition({ onResult }) {
  const recRef      = useRef(null)
  const interimRef  = useRef('')        // always holds the LATEST interim text
  const onResultRef = useRef(onResult)  // stable ref so onend closure can call it
  onResultRef.current = onResult

  const [active,      setActive]      = useState(false)
  const [supported,   setSupported]   = useState(false)
  const [interimText, setInterimText] = useState('')

  useEffect(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SpeechRecognition) return
    setSupported(true)

    const rec = new SpeechRecognition()
    rec.continuous      = true
    rec.interimResults  = true
    rec.lang            = 'en-US'

    rec.onresult = (event) => {
      let interim = ''
      let final   = ''
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const t = event.results[i][0].transcript
        if (event.results[i].isFinal) final += t + ' '
        else interim += t
      }
      // Keep a live ref of interim so onend can rescue it
      interimRef.current = interim
      setInterimText(interim)
      if (final) {
        // Final text confirmed — clear interim and send to parent
        interimRef.current = ''
        onResultRef.current(final)
      }
    }

    rec.onend = () => {
      // ── KEY FIX ──────────────────────────────────────────────────────────
      // When recognition stops (user clicked stop OR browser timed out),
      // any interim text that was never confirmed as final is rescued here
      // and sent as a final result so it is NEVER lost.
      const rescued = interimRef.current.trim()
      if (rescued) {
        onResultRef.current(rescued + ' ')
        interimRef.current = ''
      }
      setActive(false)
      setInterimText('')
    }

    rec.onerror = (e) => {
      // On error also try to rescue whatever interim we have
      const rescued = interimRef.current.trim()
      if (rescued) {
        onResultRef.current(rescued + ' ')
        interimRef.current = ''
      }
      if (e.error !== 'no-speech') {
        console.warn('Speech recognition error:', e.error)
      }
      setActive(false)
      setInterimText('')
    }

    recRef.current = rec
  }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  const start = useCallback(() => {
    if (!recRef.current || active) return
    interimRef.current = ''
    try {
      recRef.current.start()
      setActive(true)
      setInterimText('')
    } catch { /* already running */ }
  }, [active])

  const stop = useCallback(() => {
    if (!recRef.current || !active) return
    // Don't set active=false here — let onend do it
    // so the rescue logic in onend always runs first
    recRef.current.stop()
  }, [active])

  const toggle = useCallback(() => {
    if (active) stop()
    else start()
  }, [active, start, stop])

  return { active, supported, interimText, start, stop, toggle }
}

/* ── Mic Button ── */
function MicButton({ active, supported, onClick, size = 48 }) {
  if (!supported) return null
  return (
    <button
      onClick={onClick}
      title={active ? 'Stop recording' : 'Start voice input'}
      style={{
        width: size, height: size, borderRadius: '50%',
        border: 'none', cursor: 'pointer', display: 'flex',
        alignItems: 'center', justifyContent: 'center',
        fontSize: size * 0.45,
        background: active
          ? 'linear-gradient(135deg,#ef4444,#dc2626)'
          : 'linear-gradient(135deg,#6366f1,#8b5cf6)',
        boxShadow: active
          ? '0 0 0 4px rgba(239,68,68,0.25), 0 4px 16px rgba(239,68,68,0.4)'
          : '0 4px 16px rgba(99,102,241,0.4)',
        transition: 'all 0.2s',
        animation: active ? 'pulse-mic 1.2s ease-in-out infinite' : 'none',
        flexShrink: 0,
      }}
    >
      {active ? '⏹' : '🎤'}
    </button>
  )
}

/* ────────────────────────────────────────────── */
export default function HRInterviewPage() {
  const { token } = useParams()

  const [stage,       setStage]       = useState('loading')
  const [stageErr,    setStageErr]    = useState('')
  const [blockReason, setBlockReason] = useState('')
  const [session,     setSession]     = useState(null)

  // Intro form
  const [selectedExp, setSelectedExp] = useState('Fresher / Intern')

  // Test in progress
  const [currentIdx,  setCurrentIdx]  = useState(0)
  const [answers,     setAnswers]     = useState({})     // { qid: string }
  const [evaluated,   setEvaluated]   = useState({})     // { qid: {...} }
  const [submitting,  setSubmitting]  = useState(false)
  const [finishing,   setFinishing]   = useState(false)
  const [answerErr,   setAnswerErr]   = useState('')
  const [showHint,    setShowHint]    = useState(false)

  // Done
  const [finalScore, setFinalScore] = useState(null)

  // Speech-to-text — currentIdx and session are read via refs so the closure stays stable
  const currentIdxRef = useRef(currentIdx)
  const sessionRef    = useRef(session)
  currentIdxRef.current = currentIdx
  sessionRef.current    = session

  const { active: micActive, supported: micSupported, interimText,
    toggle: toggleMic, stop: stopMic } = useSpeechRecognition({
    onResult: (finalText) => {
      const q = (sessionRef.current?.questions || [])[currentIdxRef.current]
      if (q) {
        setAnswers(prev => ({ ...prev, [q.id]: (prev[q.id] || '') + finalText }))
      }
    },
  })

  /* ── 1. Load session ── */
  useEffect(() => {
    fetch(`/hr/${token}`)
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
          const ev = {}
          for (const a of s.answers || []) {
            ev[a.id] = { score: a.score, max_score: a.max_score, correct: a.correct, feedback: a.feedback, competencies: a.competencies || [] }
          }
          setEvaluated(ev)
          setStage('done')
        } else if (s.status === 'started') {
          const ans = {}; const ev = {}
          for (const a of s.answers || []) {
            ans[a.id] = a.answer || ''
            ev[a.id]  = { score: a.score, max_score: a.max_score, correct: a.correct, feedback: a.feedback, competencies: a.competencies || [] }
          }
          setAnswers(ans); setEvaluated(ev)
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
      const r    = await fetch(`/hr/${token}/start`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ experience: selectedExp }),
      })
      const data = await r.json()
      if (data.error) throw new Error(data.error)
      setSession(data.session)
      setStage('test')
    } catch (e) { setStageErr(e.message); setStage('error') }
  }

  /* ── 3. Submit one answer ── */
  async function handleSubmitAnswer() {
    const q = questions[currentIdx]
    if (!q) return
    const ansText = (answers[q.id] || '').trim()
    if (!ansText) { setAnswerErr('Please provide an answer — speak or type before submitting.'); return }

    // Stop mic if recording
    if (micActive) stopMic()

    setSubmitting(true); setAnswerErr('')
    try {
      const r    = await fetch(`/hr/${token}/answer`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question_id: q.id, answer: ansText }),
      })
      const data = await r.json()
      if (data.error) throw new Error(data.error)
      setEvaluated(prev => ({ ...prev, [q.id]: data }))
    } catch (e) { setAnswerErr(e.message) }
    finally { setSubmitting(false) }
  }

  /* ── 4. Navigation ── */
  function handleNext() {
    if (micActive) stopMic()
    setAnswerErr('')
    setShowHint(false)
    if (currentIdx < questions.length - 1) setCurrentIdx(i => i + 1)
  }
  function handlePrev() {
    if (micActive) stopMic()
    setAnswerErr('')
    setShowHint(false)
    if (currentIdx > 0) setCurrentIdx(i => i - 1)
  }

  /* ── 5. Finish ── */
  async function handleFinish() {
    if (micActive) stopMic()
    setFinishing(true)
    try {
      const r    = await fetch(`/hr/${token}/finish`, { method: 'POST' })
      const data = await r.json()
      if (data.error) throw new Error(data.error)
      setFinalScore(data.score ?? data.session?.score ?? 0)
      setSession(data.session)
      setStage('done')
    } catch (e) { setAnswerErr(e.message) }
    finally { setFinishing(false) }
  }

  const questions = session?.questions || []
  const answered  = Object.keys(answers).filter(k => (answers[k] || '').trim()).length
  const evalCount = Object.keys(evaluated).length

  /* ═══ RENDER ═══ */

  /* ── Mic pulse animation ── */
  const styleTag = (
    <style>{`
      @keyframes pulse-mic {
        0%,100% { box-shadow:0 0 0 4px rgba(239,68,68,0.25),0 4px 16px rgba(239,68,68,0.4); }
        50% { box-shadow:0 0 0 8px rgba(239,68,68,0.15),0 4px 24px rgba(239,68,68,0.6); }
      }
    `}</style>
  )

  if (stage === 'loading') return (
    <>
      {styleTag}
      <div style={{ display: 'grid', placeItems: 'center', minHeight: '70vh' }}>
        <div style={{ textAlign: 'center' }}>
          <Spinner size={52} />
          <div style={{ marginTop: 18, color: '#94a3b8', fontSize: 15 }}>Loading interview…</div>
        </div>
      </div>
    </>
  )

  if (stage === 'error') return (
    <>
      {styleTag}
      <div style={{ maxWidth: 520, margin: '80px auto', textAlign: 'center', padding: '0 20px' }}>
        <div style={{ fontSize: 60, marginBottom: 18 }}>🚫</div>
        <h2 style={{ color: '#f87171', fontSize: 22, margin: '0 0 10px' }}>Interview unavailable</h2>
        <p style={{ color: '#64748b', fontSize: 15, lineHeight: 1.6 }}>{stageErr}</p>
      </div>
    </>
  )

  if (stage === 'blocked') return (
    <>
      {styleTag}
      <div style={{ maxWidth: 520, margin: '80px auto', padding: '0 20px' }}>
        <div style={{
          background: 'rgba(15,23,42,0.85)', border: '1px solid #334155',
          borderRadius: 20, padding: '44px 48px', textAlign: 'center',
          boxShadow: '0 24px 60px rgba(0,0,0,0.5)',
        }}>
          <div style={{ fontSize: 52, marginBottom: 16 }}>🔒</div>
          <h1 style={{ fontSize: 22, fontWeight: 800, color: '#f8fafc', margin: '0 0 12px' }}>Unavailable</h1>
          <div style={{
            padding: '14px 18px', borderRadius: 12, marginBottom: 20,
            background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)',
            fontSize: 14, color: '#f87171', lineHeight: 1.7,
          }}>{blockReason}</div>
          <p style={{ color: '#475569', fontSize: 13 }}>
            Contact the hiring team if you believe this is an error.
          </p>
        </div>
      </div>
    </>
  )

  /* ── Intro ── */
  if (stage === 'intro') return (
    <>
      {styleTag}
      <div style={{ maxWidth: 640, margin: '60px auto', padding: '0 20px' }}>
        <div style={{
          background: 'rgba(15,23,42,0.85)', border: '1px solid #1e293b',
          borderRadius: 22, padding: '44px 48px', textAlign: 'center',
          boxShadow: '0 24px 60px rgba(0,0,0,0.5)',
        }}>
          <div style={{ fontSize: 52, marginBottom: 16 }}>🧑‍💼</div>
          <div style={{ fontSize: 11, letterSpacing: 3, color: '#818cf8', fontWeight: 700, marginBottom: 8 }}>
            HIRA — HR INTERVIEW
          </div>
          <h1 style={{ fontSize: 24, fontWeight: 900, color: '#f8fafc', margin: '0 0 6px' }}>
            HR Interview
          </h1>
          {session?.job_title && (
            <p style={{ color: '#94a3b8', fontSize: 14, marginBottom: 4 }}>
              Role: <strong style={{ color: '#c7d2fe' }}>{session.job_title}</strong>
            </p>
          )}
          {session?.candidate_name && (
            <p style={{ color: '#64748b', fontSize: 14, marginBottom: 20 }}>
              Welcome, <strong style={{ color: '#e2e8f0' }}>{session.candidate_name}</strong>
            </p>
          )}

          {/* Window info */}
          {(session?.hr_open_at || session?.hr_close_at) && (
            <div style={{
              background: 'rgba(14,165,233,0.07)', border: '1px solid rgba(14,165,233,0.25)',
              borderRadius: 12, padding: '14px 18px', margin: '0 0 20px', textAlign: 'left',
            }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: '#38bdf8', letterSpacing: 1, marginBottom: 8 }}>🗓️ INTERVIEW WINDOW</div>
              {session.hr_open_at && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 5 }}>
                  <span style={{ color: '#64748b' }}>Opens</span>
                  <span style={{ color: '#e2e8f0', fontWeight: 600 }}>🕒 {fmtFull(session.hr_open_at)}</span>
                </div>
              )}
              {session.hr_close_at && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13 }}>
                  <span style={{ color: '#64748b' }}>Closes</span>
                  <span style={{ color: '#f87171', fontWeight: 600 }}>⏰ {fmtFull(session.hr_close_at)}</span>
                </div>
              )}
            </div>
          )}

          {/* What to expect */}
          <div style={{
            background: 'rgba(99,102,241,0.06)', border: '1px solid rgba(99,102,241,0.18)',
            borderRadius: 12, padding: '16px 20px', marginBottom: 24, textAlign: 'left',
          }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#818cf8', letterSpacing: 1, marginBottom: 12 }}>WHAT TO EXPECT</div>
            {[
              ['🧩', 'Logical Thinking', 'Puzzles, reasoning, analytical scenarios'],
              ['🌟', 'Behavioral', 'STAR-method situational questions'],
              ['👤', 'Self-Introduction', 'Career story, motivations, strengths'],
              ['🎯', 'Situational', 'How-would-you-handle scenarios'],
            ].map(([icon, title, desc]) => (
              <div key={title} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
                <span style={{ fontSize: 18 }}>{icon}</span>
                <div>
                  <span style={{ fontSize: 13, fontWeight: 700, color: '#e2e8f0' }}>{title}</span>
                  <span style={{ fontSize: 12, color: '#64748b', marginLeft: 6 }}>— {desc}</span>
                </div>
              </div>
            ))}
          </div>

          {/* STT notice */}
          {(window.SpeechRecognition || window.webkitSpeechRecognition) ? (
            <div style={{
              background: 'rgba(34,197,94,0.07)', border: '1px solid rgba(34,197,94,0.2)',
              borderRadius: 10, padding: '10px 16px', marginBottom: 20, fontSize: 13, color: '#4ade80',
            }}>
              🎤 <strong>Speech-to-text is available</strong> — you can answer questions by speaking!
            </div>
          ) : (
            <div style={{
              background: 'rgba(245,158,11,0.07)', border: '1px solid rgba(245,158,11,0.2)',
              borderRadius: 10, padding: '10px 16px', marginBottom: 20, fontSize: 13, color: '#fbbf24',
            }}>
              ⌨️ Speech-to-text not available in this browser — please type your answers.
            </div>
          )}

          {/* Experience selector */}
          <div style={{ margin: '0 0 28px', textAlign: 'left' }}>
            <label style={{ fontSize: 13.5, fontWeight: 700, color: '#cbd5e1', display: 'block', marginBottom: 10 }}>
              Your experience level
            </label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {EXPERIENCE_LEVELS.map(lvl => {
                const active = selectedExp === lvl
                return (
                  <button key={lvl} onClick={() => setSelectedExp(lvl)} style={{
                    padding: '8px 16px', borderRadius: 10, fontSize: 13, fontWeight: 600,
                    cursor: 'pointer', fontFamily: 'inherit', border: 'none',
                    background: active ? 'linear-gradient(135deg,#6366f1,#8b5cf6)' : 'rgba(30,41,59,0.8)',
                    color: active ? '#fff' : '#94a3b8',
                    boxShadow: active ? '0 4px 14px rgba(99,102,241,0.35)' : 'none',
                    transition: 'all 0.12s',
                  }}>
                    {lvl}
                  </button>
                )
              })}
            </div>
            <div style={{ fontSize: 12, color: '#475569', marginTop: 8 }}>
              This helps personalise questions to your experience level.
            </div>
          </div>

          <button onClick={handleStart} style={{
            width: '100%', padding: '14px 0', borderRadius: 12,
            background: 'linear-gradient(135deg,#6366f1,#8b5cf6)',
            color: '#fff', fontSize: 16, fontWeight: 800, border: 'none', cursor: 'pointer',
            boxShadow: '0 6px 24px rgba(99,102,241,0.45)', letterSpacing: 0.3,
          }}>
            Start Interview →
          </button>
        </div>
      </div>
    </>
  )

  /* ── Test ── */
  if (stage === 'test') {
    const q       = questions[currentIdx]
    const meta    = TYPE_META[q?.type] || TYPE_META.behavioral
    const evResult = evaluated[q?.id]
    const currentAnswer = answers[q?.id] || ''

    return (
      <>
        {styleTag}
        <div style={{ maxWidth: 820, margin: '0 auto', padding: '0 16px 60px' }}>

          {/* Progress bar */}
          <div style={{ marginBottom: 24 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <div style={{ fontSize: 13, color: '#64748b' }}>
                Question <strong style={{ color: '#e2e8f0' }}>{currentIdx + 1}</strong> of <strong style={{ color: '#e2e8f0' }}>{questions.length}</strong>
              </div>
              <div style={{ display: 'flex', gap: 8, fontSize: 12.5 }}>
                <span style={{ color: '#4ade80' }}>✅ {evalCount} evaluated</span>
                <span style={{ color: '#94a3b8' }}>·</span>
                <span style={{ color: '#fbbf24' }}>📝 {answered} answered</span>
              </div>
            </div>
            {/* Progress dots */}
            <div style={{ display: 'flex', gap: 4 }}>
              {questions.map((qq, i) => {
                const isEval = !!evaluated[qq.id]
                const isAns  = !!(answers[qq.id] || '').trim()
                const isCur  = i === currentIdx
                const tm     = TYPE_META[qq.type] || TYPE_META.behavioral
                return (
                  <div
                    key={qq.id}
                    onClick={() => { if (micActive) stopMic(); setCurrentIdx(i); setShowHint(false); setAnswerErr('') }}
                    title={`Q${i + 1}: ${qq.category}`}
                    style={{
                      flex: 1, height: 6, borderRadius: 999, cursor: 'pointer',
                      background: isEval ? tm.color
                                : isAns  ? 'rgba(148,163,184,0.4)'
                                : isCur  ? '#6366f1'
                                : 'rgba(30,41,59,0.8)',
                      transition: 'background 0.2s',
                      boxShadow: isCur ? '0 0 0 2px #6366f1' : 'none',
                    }}
                  />
                )
              })}
            </div>
          </div>

          {/* Question card */}
          {q && (
            <div style={{
              background: 'rgba(15,23,42,0.85)', border: `1px solid ${meta.border}`,
              borderRadius: 20, padding: '32px 36px',
              boxShadow: '0 16px 48px rgba(0,0,0,0.4)', marginBottom: 20,
            }}>
              {/* Type badge */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
                <div style={{
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                  padding: '4px 12px', borderRadius: 999,
                  background: meta.bg, border: `1px solid ${meta.border}`,
                  fontSize: 12, fontWeight: 700, color: meta.color,
                }}>
                  {meta.icon} {meta.label}
                </div>
                <div style={{ fontSize: 12, color: '#475569' }}>Q{currentIdx + 1}</div>
              </div>

              {/* Question text */}
              <div style={{ fontSize: 18, fontWeight: 700, color: '#f8fafc', lineHeight: 1.55, marginBottom: 20 }}>
                {q.question}
              </div>

              {/* Hint toggle */}
              {q.hint && (
                <div style={{ marginBottom: 20 }}>
                  <button
                    onClick={() => setShowHint(h => !h)}
                    style={{
                      background: 'none', border: 'none', cursor: 'pointer', padding: 0,
                      fontSize: 12.5, color: '#64748b', display: 'flex', alignItems: 'center', gap: 4,
                    }}
                  >
                    💡 {showHint ? 'Hide' : 'Show'} answer tip
                  </button>
                  {showHint && (
                    <div style={{
                      marginTop: 8, padding: '10px 14px', borderRadius: 10,
                      background: 'rgba(245,158,11,0.06)', border: '1px solid rgba(245,158,11,0.2)',
                      fontSize: 13, color: '#fbbf24', lineHeight: 1.6,
                    }}>
                      {q.hint}
                    </div>
                  )}
                </div>
              )}

              {/* Answer area */}
              <div>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                  <label style={{ fontSize: 13, fontWeight: 700, color: '#94a3b8' }}>
                    Your answer
                    {micActive && (
                      <span style={{ marginLeft: 10, color: '#f87171', fontSize: 12, animation: 'pulse-mic 1s infinite' }}>
                        ● Recording…
                      </span>
                    )}
                  </label>
                  <MicButton active={micActive} supported={micSupported} onClick={toggleMic} />
                </div>

                <textarea
                  value={currentAnswer + interimText}
                  onChange={e => {
                    // Allow free typing at all times — strip the live interim suffix first
                    const typed = e.target.value
                    // If the value ends with the current interimText, strip it
                    // so we don't double-append when interim eventually becomes final
                    const base = interimText && typed.endsWith(interimText)
                      ? typed.slice(0, typed.length - interimText.length)
                      : typed
                    setAnswers(prev => ({ ...prev, [q.id]: base }))
                  }}
                  placeholder={micSupported
                    ? 'Click 🎤 to speak, or type here — both work together'
                    : 'Type your answer here…'}
                  style={{
                    width: '100%', minHeight: 160, padding: '14px 16px',
                    background: 'rgba(15,23,42,0.7)', border: '1px solid #1e293b',
                    borderRadius: 12, color: '#e2e8f0',
                    fontSize: 14.5, lineHeight: 1.75, resize: 'vertical',
                    fontFamily: 'inherit', outline: 'none', boxSizing: 'border-box',
                    transition: 'border-color 0.15s',
                  }}
                  onFocus={e => { e.target.style.borderColor = '#6366f1' }}
                  onBlur={e => { e.target.style.borderColor = '#1e293b' }}
                />

                {/* Live interim indicator shown below textarea */}
                {interimText && (
                  <div style={{
                    fontSize: 12, color: '#475569', marginTop: 5, fontStyle: 'italic',
                    paddingLeft: 4, display: 'flex', alignItems: 'center', gap: 6,
                  }}>
                    <span style={{
                      display: 'inline-block', width: 7, height: 7, borderRadius: '50%',
                      background: '#ef4444', animation: 'pulse-mic 1s ease-in-out infinite',
                    }} />
                    Transcribing: "{interimText}"
                  </div>
                )}

                {/* Clear answer button */}
                {currentAnswer && !evResult && (
                  <button
                    onClick={() => {
                      if (micActive) stopMic()
                      setAnswers(prev => ({ ...prev, [q.id]: '' }))
                    }}
                    style={{
                      marginTop: 6, background: 'none', border: 'none', cursor: 'pointer',
                      fontSize: 12, color: '#475569', padding: 0,
                    }}
                  >
                    🗑️ Clear answer
                  </button>
                )}
              </div>

              {/* Error */}
              {answerErr && (
                <div style={{
                  marginTop: 14, padding: '10px 14px', borderRadius: 10,
                  background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)',
                  fontSize: 13, color: '#f87171',
                }}>
                  {answerErr}
                </div>
              )}

              {/* Evaluation result */}
              {evResult && (
                <div style={{
                  marginTop: 20, padding: '16px 18px', borderRadius: 12,
                  background: evResult.correct
                    ? 'rgba(34,197,94,0.07)'
                    : 'rgba(239,68,68,0.07)',
                  border: `1px solid ${evResult.correct ? 'rgba(34,197,94,0.25)' : 'rgba(239,68,68,0.25)'}`,
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 20 }}>{evResult.correct ? '✅' : '⚠️'}</span>
                      <span style={{ fontSize: 13.5, fontWeight: 700, color: '#e2e8f0' }}>
                        Score: {evResult.score}/{evResult.max_score}
                      </span>
                    </div>
                    <div style={{
                      fontSize: 12, fontWeight: 700, padding: '3px 10px', borderRadius: 999,
                      background: evResult.correct ? 'rgba(34,197,94,0.12)' : 'rgba(239,68,68,0.12)',
                      color: evResult.correct ? '#4ade80' : '#f87171',
                    }}>
                      {Math.round(evResult.score / evResult.max_score * 100)}%
                    </div>
                  </div>
                  <p style={{ fontSize: 13.5, color: '#cbd5e1', lineHeight: 1.65, margin: 0 }}>
                    {evResult.feedback}
                  </p>
                  {evResult.competencies?.length > 0 && (
                    <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {evResult.competencies.map(c => (
                        <span key={c} style={{
                          fontSize: 11.5, padding: '3px 8px', borderRadius: 999,
                          background: 'rgba(99,102,241,0.12)', border: '1px solid rgba(99,102,241,0.25)',
                          color: '#a5b4fc',
                        }}>
                          {c}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Action buttons */}
              <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
                {/* Prev */}
                {currentIdx > 0 && (
                  <button onClick={handlePrev} style={{
                    padding: '10px 20px', borderRadius: 10, fontSize: 13.5, fontWeight: 600,
                    cursor: 'pointer', fontFamily: 'inherit',
                    background: 'rgba(30,41,59,0.8)', color: '#94a3b8', border: '1px solid #1e293b',
                  }}>
                    ← Prev
                  </button>
                )}

                {/* Submit answer */}
                {!evResult && (
                  <button onClick={handleSubmitAnswer} disabled={submitting || !currentAnswer.trim()} style={{
                    padding: '10px 24px', borderRadius: 10, fontSize: 13.5, fontWeight: 700,
                    cursor: submitting || !currentAnswer.trim() ? 'not-allowed' : 'pointer',
                    fontFamily: 'inherit', border: 'none',
                    background: 'linear-gradient(135deg,#6366f1,#8b5cf6)',
                    color: '#fff', opacity: submitting || !currentAnswer.trim() ? 0.6 : 1,
                    boxShadow: '0 4px 14px rgba(99,102,241,0.35)',
                    display: 'flex', alignItems: 'center', gap: 6,
                  }}>
                    {submitting ? <><Spinner size={16} /> Evaluating…</> : '✅ Submit Answer'}
                  </button>
                )}

                {/* Next */}
                {currentIdx < questions.length - 1 && (
                  <button onClick={handleNext} style={{
                    padding: '10px 20px', borderRadius: 10, fontSize: 13.5, fontWeight: 600,
                    cursor: 'pointer', fontFamily: 'inherit',
                    background: 'rgba(30,41,59,0.8)', color: '#94a3b8', border: '1px solid #1e293b',
                  }}>
                    Next →
                  </button>
                )}

                {/* Finish */}
                <button onClick={handleFinish} disabled={finishing} style={{
                  marginLeft: 'auto', padding: '10px 20px', borderRadius: 10,
                  fontSize: 13.5, fontWeight: 700, cursor: finishing ? 'not-allowed' : 'pointer',
                  fontFamily: 'inherit',
                  background: 'rgba(16,185,129,0.12)', color: '#34d399',
                  border: '1px solid rgba(16,185,129,0.3)',
                  opacity: finishing ? 0.7 : 1,
                  display: 'flex', alignItems: 'center', gap: 6,
                }}>
                  {finishing ? <><Spinner size={14} /> Finishing…</> : '🏁 Finish Interview'}
                </button>
              </div>
            </div>
          )}

          {/* Question navigation mini-map */}
          <div style={{
            background: 'rgba(15,23,42,0.6)', border: '1px solid #1e293b',
            borderRadius: 14, padding: '16px 20px',
          }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: '#64748b', letterSpacing: 1, marginBottom: 12 }}>
              QUESTION MAP
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {questions.map((qq, i) => {
                const isEval = !!evaluated[qq.id]
                const isAns  = !!(answers[qq.id] || '').trim()
                const isCur  = i === currentIdx
                const tm     = TYPE_META[qq.type] || TYPE_META.behavioral
                return (
                  <button
                    key={qq.id}
                    onClick={() => { if (micActive) stopMic(); setCurrentIdx(i); setShowHint(false); setAnswerErr('') }}
                    title={`Q${i + 1}: ${qq.category}`}
                    style={{
                      width: 36, height: 36, borderRadius: 8, border: 'none', cursor: 'pointer',
                      fontFamily: 'inherit', fontSize: 13, fontWeight: 700,
                      background: isEval ? tm.color
                                : isCur  ? '#6366f1'
                                : isAns  ? 'rgba(99,102,241,0.2)'
                                : 'rgba(30,41,59,0.8)',
                      color: (isEval || isCur) ? '#fff' : '#94a3b8',
                      boxShadow: isCur ? '0 0 0 2px #818cf8' : 'none',
                      transition: 'all 0.12s',
                    }}
                  >
                    {i + 1}
                  </button>
                )
              })}
            </div>
            <div style={{ display: 'flex', gap: 12, marginTop: 12, flexWrap: 'wrap' }}>
              {Object.entries(TYPE_META).map(([k, v]) => (
                <div key={k} style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11.5, color: '#64748b' }}>
                  <div style={{ width: 10, height: 10, borderRadius: 2, background: v.color }} />
                  {v.label}
                </div>
              ))}
            </div>
          </div>
        </div>
      </>
    )
  }

  /* ── Done ── */
  if (stage === 'done') {
    const pct = Math.round(finalScore ?? session?.score ?? 0)
    const allAnswers = session?.answers || []

    // Tally competencies
    const compMap = {}
    for (const a of allAnswers) {
      for (const c of (a.competencies || [])) {
        compMap[c] = (compMap[c] || 0) + 1
      }
    }
    const topComps = Object.entries(compMap).sort((a, b) => b[1] - a[1]).slice(0, 6)

    return (
      <>
        {styleTag}
        <div style={{ maxWidth: 780, margin: '0 auto', padding: '20px 16px 80px' }}>
          {/* Header card */}
          <div style={{
            background: 'rgba(15,23,42,0.85)', border: '1px solid #1e293b',
            borderRadius: 20, padding: '40px', textAlign: 'center', marginBottom: 24,
            boxShadow: '0 20px 60px rgba(0,0,0,0.5)',
          }}>
            <div style={{ fontSize: 52, marginBottom: 16 }}>🎉</div>
            <h1 style={{ fontSize: 24, fontWeight: 900, color: '#f8fafc', margin: '0 0 8px' }}>
              Interview Complete!
            </h1>
            <p style={{ color: '#64748b', fontSize: 14, marginBottom: 28 }}>
              Thank you, <strong style={{ color: '#e2e8f0' }}>{session?.candidate_name}</strong>. Your responses have been submitted.
            </p>
            <ScoreDonut pct={pct} size={140} />
            <p style={{ color: '#64748b', fontSize: 13, marginTop: 16 }}>
              {pct >= 70 ? '🌟 Excellent performance — well done!' : pct >= 50 ? '👍 Good effort — solid responses.' : '💪 Thank you for completing the interview.'}
            </p>
          </div>

          {/* Competency tags */}
          {topComps.length > 0 && (
            <div style={{
              background: 'rgba(15,23,42,0.8)', border: '1px solid #1e293b',
              borderRadius: 16, padding: '24px 28px', marginBottom: 20,
            }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#64748b', letterSpacing: 1, marginBottom: 14 }}>
                KEY COMPETENCIES DEMONSTRATED
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {topComps.map(([comp, count]) => (
                  <div key={comp} style={{
                    display: 'flex', alignItems: 'center', gap: 6,
                    padding: '6px 14px', borderRadius: 999,
                    background: 'rgba(99,102,241,0.12)', border: '1px solid rgba(99,102,241,0.25)',
                    fontSize: 13, color: '#a5b4fc', fontWeight: 600,
                  }}>
                    {comp}
                    <span style={{ fontSize: 11, color: '#6366f1', background: 'rgba(99,102,241,0.2)', padding: '1px 6px', borderRadius: 999 }}>
                      ×{count}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Answer breakdown */}
          <div style={{ fontSize: 12, fontWeight: 700, color: '#64748b', letterSpacing: 1, marginBottom: 12 }}>
            ANSWER BREAKDOWN
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {(session?.questions || []).map((q, i) => {
              const a   = allAnswers.find(x => x.id === q.id)
              const tm  = TYPE_META[q.type] || TYPE_META.behavioral
              const pctQ = a ? Math.round(a.score / a.max_score * 100) : 0
              return (
                <div key={q.id} style={{
                  background: 'rgba(15,23,42,0.75)', border: '1px solid #1e293b',
                  borderRadius: 14, padding: '18px 20px',
                }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 8 }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                        <span style={{ fontSize: 12, padding: '2px 8px', borderRadius: 999, background: tm.bg, color: tm.color, fontWeight: 700 }}>
                          {tm.icon} {tm.label}
                        </span>
                        <span style={{ fontSize: 12, color: '#475569' }}>Q{i + 1}</span>
                      </div>
                      <div style={{ fontSize: 14, color: '#cbd5e1', lineHeight: 1.5 }}>{q.question}</div>
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div style={{
                        fontSize: 16, fontWeight: 800,
                        color: pctQ >= 70 ? '#4ade80' : pctQ >= 45 ? '#fde047' : '#f87171',
                      }}>
                        {a ? `${a.score}/${a.max_score}` : '—'}
                      </div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>{a ? `${pctQ}%` : 'No answer'}</div>
                    </div>
                  </div>
                  {a?.answer && (
                    <div style={{
                      fontSize: 13, color: '#94a3b8', background: 'rgba(30,41,59,0.5)',
                      borderRadius: 8, padding: '8px 12px', marginBottom: 8,
                      lineHeight: 1.55, maxHeight: 80, overflow: 'hidden',
                    }}>
                      "{a.answer.slice(0, 200)}{a.answer.length > 200 ? '…' : ''}"
                    </div>
                  )}
                  {a?.feedback && (
                    <div style={{ fontSize: 12.5, color: '#64748b', lineHeight: 1.6, fontStyle: 'italic' }}>
                      💬 {a.feedback}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          <div style={{
            marginTop: 28, padding: '20px 24px', borderRadius: 14,
            background: 'rgba(14,165,233,0.06)', border: '1px solid rgba(14,165,233,0.2)',
            fontSize: 14, color: '#64748b', textAlign: 'center', lineHeight: 1.7,
          }}>
            🔒 Your responses have been submitted and will be reviewed by the hiring team.<br />
            You will be contacted about next steps shortly.
          </div>
        </div>
      </>
    )
  }

  return null
}
