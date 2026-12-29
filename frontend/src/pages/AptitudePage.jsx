import axios from 'axios'
import { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { useParams } from 'react-router-dom'

const RESPONSE_KEY = 'hira_apt_responses'
const SESSION_KEY  = 'hira_apt_session'

function fmtFull(iso) {
  if (!iso) return '—'
  try {
    return new Date(iso).toLocaleString(undefined, {
      weekday:'short', year:'numeric', month:'short', day:'2-digit',
      hour:'2-digit', minute:'2-digit',
    })
  } catch { return iso }
}

function secsToHMS(s) {
  if (s <= 0) return '00:00:00'
  const h = Math.floor(s/3600), m = Math.floor((s%3600)/60), sec = s%60
  return [h,m,sec].map(v=>String(v).padStart(2,'0')).join(':')
}

function Spinner({ size=40 }) {
  return (
    <div className="spinner" style={{
      width:size, height:size,
      border:`${size>24?4:2}px solid rgba(148,163,184,0.18)`,
      borderTopColor:'#818cf8', borderRadius:'50%',
      animation:'spin 0.9s linear infinite', display:'inline-block',
    }} />
  )
}

function useToast() {
  const [toasts, setToasts] = useState([])
  const show = useCallback((message, type='info') => {
    const id = Math.random().toString(36).slice(2)
    setToasts(p => [...p, { id, message, type }])
    setTimeout(() => setToasts(p => p.filter(t => t.id !== id)), 3500)
  }, [])
  const host = (
    <div style={{ position:'fixed', top:20, right:20, zIndex:9999, display:'flex', flexDirection:'column', gap:8 }}>
      {toasts.map(t => (
        <div key={t.id} style={{
          maxWidth:360, padding:'12px 18px', borderRadius:12, fontSize:14, fontWeight:600,
          animation:'slideInRight 0.3s ease',
          background: t.type==='success'?'rgba(34,197,94,0.15)':t.type==='error'?'rgba(239,68,68,0.15)':'rgba(99,102,241,0.15)',
          border: t.type==='success'?'1px solid rgba(34,197,94,0.4)':t.type==='error'?'1px solid rgba(239,68,68,0.4)':'1px solid rgba(99,102,241,0.35)',
          color: t.type==='success'?'#4ade80':t.type==='error'?'#f87171':'#a5b4fc',
          backdropFilter:'blur(10px)',
        }}>{t.message}</div>
      ))}
    </div>
  )
  return { show, host }
}

/* ── Global deadline countdown shown during the test ── */
function DeadlineBar({ deadlineIso }) {
  const [secsLeft, setSecsLeft] = useState(0)
  const [expired,  setExpired]  = useState(false)

  useEffect(() => {
    if (!deadlineIso) return
    function tick() {
      const diff = Math.max(0, Math.floor((new Date(deadlineIso) - Date.now()) / 1000))
      setSecsLeft(diff)
      if (diff === 0) setExpired(true)
    }
    tick()
    const t = setInterval(tick, 1000)
    return () => clearInterval(t)
  }, [deadlineIso])

  if (!deadlineIso) return null
  const urgent  = secsLeft <= 300   // last 5 min
  const warning = secsLeft <= 900   // last 15 min

  return (
    <div style={{
      display:'flex', alignItems:'center', justifyContent:'center', gap:10,
      padding:'8px 18px', borderRadius:10,
      background: expired ? 'rgba(239,68,68,0.15)' : urgent ? 'rgba(239,68,68,0.1)' : warning ? 'rgba(234,179,8,0.08)' : 'rgba(15,23,42,0.6)',
      border: expired ? '1px solid rgba(239,68,68,0.5)' : urgent ? '1px solid rgba(239,68,68,0.35)' : warning ? '1px solid rgba(234,179,8,0.3)' : '1px solid #1e293b',
    }}>
      <span style={{ fontSize:13 }}>{expired ? '🚨' : urgent ? '⚠️' : '🏁'}</span>
      <div style={{ fontSize:12, color:'#64748b' }}>Test deadline:</div>
      <div style={{
        fontSize:15, fontWeight:800, fontVariantNumeric:'tabular-nums',
        fontFamily:'monospace',
        color: expired ? '#f87171' : urgent ? '#f87171' : warning ? '#fde047' : '#38bdf8',
      }}>
        {expired ? 'EXPIRED' : secsToHMS(secsLeft)}
      </div>
    </div>
  )
}

/* ── Window schedule card shown on intro screen ── */
function WindowInfo({ session }) {
  const openAt     = session?.test_open_at
  const closeAt    = session?.test_close_at
  const deadlineAt = session?.aptitude_deadline_at

  if (!openAt && !closeAt && !deadlineAt) return null

  return (
    <div style={{
      background:'rgba(14,165,233,0.07)', border:'1px solid rgba(14,165,233,0.25)',
      borderRadius:12, padding:'16px 18px', textAlign:'left', margin:'0 0 18px',
    }}>
      <div style={{ fontSize:12, fontWeight:700, color:'#38bdf8', letterSpacing:1, marginBottom:10 }}>
        🗓️ TEST SCHEDULE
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
            <span style={{ color:'#64748b' }}>Last login by</span>
            <span style={{ color:'#f87171', fontWeight:600 }}>⏰ {fmtFull(closeAt)}</span>
          </div>
        )}
        {deadlineAt && (
          <div style={{ display:'flex', justifyContent:'space-between', gap:12, fontSize:13 }}>
            <span style={{ color:'#64748b' }}>Must complete by</span>
            <span style={{ color:'#fde047', fontWeight:600 }}>🏁 {fmtFull(deadlineAt)}</span>
          </div>
        )}
      </div>
    </div>
  )
}

function ProgressBar({ value, total }) {
  const pct = total > 0 ? Math.round((value/total)*100) : 0
  return (
    <div>
      <div style={{ height:10, borderRadius:999, background:'#1e293b', overflow:'hidden', border:'1px solid #0f172a' }}>
        <div style={{ height:'100%', borderRadius:999, width:`${pct}%`, background:'linear-gradient(90deg,#06b6d4,#10b981)', transition:'width 0.3s ease' }} />
      </div>
      <div style={{ textAlign:'right', fontSize:12, color:'#64748b', marginTop:4 }}>{pct}% completed</div>
    </div>
  )
}

function Timer({ secondsLeft }) {
  const urgent = secondsLeft <= 15
  return (
    <div style={{
      padding:'8px 16px', borderRadius:12, textAlign:'center',
      background: urgent ? 'rgba(239,68,68,0.12)' : 'rgba(14,165,233,0.1)',
      border: urgent ? '1px solid rgba(239,68,68,0.35)' : '1px solid rgba(14,165,233,0.3)',
    }}>
      <div style={{ fontSize:10, letterSpacing:2, color: urgent ? '#fca5a5' : '#7dd3fc', fontWeight:700, marginBottom:2 }}>TIME LEFT</div>
      <div style={{ fontSize:22, fontWeight:800, color: urgent ? '#f87171' : '#38bdf8', lineHeight:1 }}>{secondsLeft}s</div>
    </div>
  )
}

function QuestionCard({ question, selectedAnswer, onSelect }) {
  const opts = ['A','B','C','D']
  return (
    <div style={{ background:'rgba(15,23,42,0.7)', border:'1px solid #1e293b', borderRadius:18, padding:'28px 30px', boxShadow:'0 8px 32px rgba(0,0,0,0.4)' }}>
      <div style={{ display:'flex', justifyContent:'space-between', marginBottom:16, gap:8, flexWrap:'wrap' }}>
        <span style={{ fontSize:12, fontWeight:700, color:'#06b6d4', padding:'3px 10px', borderRadius:999, background:'rgba(6,182,212,0.1)', border:'1px solid rgba(6,182,212,0.3)' }}>{question.category}</span>
        <span style={{ fontSize:11, fontWeight:700, letterSpacing:1, color:'#94a3b8', padding:'3px 10px', borderRadius:999, background:'rgba(148,163,184,0.08)', border:'1px solid #334155', textTransform:'uppercase' }}>{question.difficulty}</span>
      </div>
      <h2 style={{ fontSize:20, fontWeight:700, color:'#f8fafc', lineHeight:1.45, marginBottom:24 }}>{question.question}</h2>
      <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
        {question.options.map((opt, i) => {
          const key    = opts[i]
          const active = selectedAnswer === key
          return (
            <label key={key} style={{
              display:'flex', alignItems:'center', gap:12,
              padding:'14px 18px', borderRadius:13, cursor:'pointer',
              border: active ? '1px solid rgba(6,182,212,0.55)' : '1px solid #1e293b',
              background: active ? 'rgba(6,182,212,0.1)' : 'rgba(30,41,59,0.4)',
              transition:'all 0.12s',
            }}>
              <input type="radio" name={`q${question.id}`} checked={active} onChange={() => onSelect(key)}
                style={{ accentColor:'#06b6d4', width:16, height:16, flexShrink:0 }} />
              <span style={{
                display:'inline-flex', alignItems:'center', justifyContent:'center',
                width:30, height:30, borderRadius:'50%', fontSize:13, fontWeight:800,
                background: active ? 'rgba(6,182,212,0.25)' : '#0f172a',
                color: active ? '#06b6d4' : '#64748b',
                border: active ? '1px solid rgba(6,182,212,0.4)' : '1px solid #334155',
                flexShrink:0,
              }}>{key}</span>
              <span style={{ fontSize:15, color: active ? '#e2e8f0' : '#cbd5e1' }}>{opt}</span>
            </label>
          )
        })}
      </div>
    </div>
  )
}

function ResultView({ result, token }) {
  const [downloading, setDownloading] = useState(false)
  const correct   = result.correct || 0
  const incorrect = result.incorrect || 0
  const total     = Math.max(result.total_questions || 0, 1)
  const pct       = result.percentage || 0
  const grade     = result.grade || '—'
  const correctPct   = Math.round((correct/total)*100)
  const incorrectPct = Math.round((incorrect/total)*100)
  const scoreColor  = pct>=80?'#4ade80':pct>=60?'#fde047':'#f87171'
  const scoreBorder = pct>=80?'#16a34a':pct>=60?'#ca8a04':'#dc2626'
  const circ = 2*Math.PI*54

  async function downloadPdf() {
    setDownloading(true)
    try {
      const resp = await axios.get(`/aptitude/${token}/report`, { responseType:'blob' })
      const url  = URL.createObjectURL(new Blob([resp.data], { type:'application/pdf' }))
      const a    = document.createElement('a')
      a.href = url; a.download = 'hira-aptitude-report.pdf'
      document.body.appendChild(a); a.click(); a.remove()
      URL.revokeObjectURL(url)
    } catch { alert('PDF download failed. Please try again.') }
    finally { setDownloading(false) }
  }

  const bars = [
    { label:'Aptitude',   value: result.overall_aptitude_score   || 0 },
    { label:'Reasoning',  value: result.overall_reasoning_score  || 0 },
    { label:'Assessment', value: result.overall_assessment_score || 0 },
  ]

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:20 }}>
      {/* Score hero */}
      <div style={{ background:'rgba(15,23,42,0.8)', border:`1px solid ${scoreBorder}44`, borderRadius:20, padding:'36px 40px', textAlign:'center', backgroundImage:`radial-gradient(ellipse at top,${scoreBorder}12,transparent 60%)` }}>
        <div style={{ position:'relative', display:'inline-flex', marginBottom:20 }}>
          <svg width={130} height={130} viewBox="0 0 130 130">
            <circle cx={65} cy={65} r={54} fill="none" stroke="#1e293b" strokeWidth={10}/>
            <circle cx={65} cy={65} r={54} fill="none" stroke={scoreBorder} strokeWidth={10}
              strokeDasharray={circ} strokeDashoffset={circ*(1-pct/100)}
              strokeLinecap="round" transform="rotate(-90 65 65)" style={{ transition:'stroke-dashoffset 1.2s ease' }}/>
          </svg>
          <div style={{ position:'absolute', inset:0, display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center' }}>
            <div style={{ fontSize:26, fontWeight:900, color:scoreColor }}>{pct}%</div>
            <div style={{ fontSize:11, color:'#64748b' }}>Score</div>
          </div>
        </div>
        <h2 style={{ fontSize:22, fontWeight:800, color:'#f8fafc', margin:'0 0 4px' }}>Assessment Complete!</h2>
        <div style={{ fontSize:15, color:'#94a3b8', marginBottom:20 }}>Grade: <strong style={{ color:scoreColor }}>{grade}</strong></div>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'center', gap:28, flexWrap:'wrap' }}>
          <div style={{ width:120, height:120, borderRadius:'50%', background:`conic-gradient(#34d399 0 ${correctPct}%,#f97316 ${correctPct}% ${correctPct+incorrectPct}%,#475569 ${correctPct+incorrectPct}% 100%)` }}/>
          <div style={{ textAlign:'left', fontSize:14, color:'#cbd5e1', display:'flex', flexDirection:'column', gap:6 }}>
            {[['✅ Correct',correct,'#4ade80'],['❌ Incorrect',incorrect,'#f87171'],['⏭️ Skipped',result.skipped||0,'#94a3b8'],['🎯 Accuracy',`${result.accuracy||0}%`,'#38bdf8']].map(([l,v,c]) => (
              <div key={l}><span style={{ color:'#64748b' }}>{l}: </span><strong style={{ color:c }}>{v}</strong></div>
            ))}
          </div>
        </div>
      </div>

      {/* Bars */}
      <div style={{ background:'rgba(15,23,42,0.7)', border:'1px solid #1e293b', borderRadius:18, padding:'24px 28px' }}>
        <div style={{ fontSize:12, letterSpacing:2, color:'#64748b', fontWeight:700, marginBottom:18 }}>SCORE BREAKDOWN</div>
        {bars.map(b => (
          <div key={b.label} style={{ marginBottom:14 }}>
            <div style={{ display:'flex', justifyContent:'space-between', fontSize:13.5, color:'#cbd5e1', marginBottom:6 }}>
              <span>{b.label}</span><span style={{ fontWeight:700 }}>{b.value}%</span>
            </div>
            <div style={{ height:10, borderRadius:999, background:'#0f172a', overflow:'hidden' }}>
              <div style={{ height:'100%', borderRadius:999, width:`${Math.min(100,b.value)}%`, background:'linear-gradient(90deg,#06b6d4,#10b981)', transition:'width 1s ease' }}/>
            </div>
          </div>
        ))}
      </div>

      {/* Strong/Weak */}
      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:16 }}>
        {[['💪 Strong Areas',result.strong_topics||[],'rgba(34,197,94,0.08)','rgba(34,197,94,0.3)','#4ade80'],
          ['⚠️ Weak Areas',result.weak_topics||[],'rgba(239,68,68,0.08)','rgba(239,68,68,0.3)','#f87171']
        ].map(([title,items,bg,border,color]) => (
          <div key={title} style={{ background:'rgba(15,23,42,0.7)', border:'1px solid #1e293b', borderRadius:16, padding:'20px 22px' }}>
            <div style={{ fontSize:13, fontWeight:700, color:'#94a3b8', marginBottom:12 }}>{title}</div>
            {items.length===0 ? <div style={{ color:'#475569', fontSize:13 }}>—</div>
              : items.map(t => <div key={t} style={{ padding:'8px 12px', borderRadius:9, marginBottom:6, background:bg, border:`1px solid ${border}`, fontSize:13, color }}>{t}</div>)}
          </div>
        ))}
      </div>

      {/* Recommendations */}
      {(result.recommendations||[]).length>0 && (
        <div style={{ background:'rgba(15,23,42,0.7)', border:'1px solid #1e293b', borderRadius:16, padding:'20px 22px' }}>
          <div style={{ fontSize:13, fontWeight:700, color:'#94a3b8', marginBottom:12 }}>💡 Recommendations</div>
          {result.recommendations.map((r,i) => (
            <div key={i} style={{ padding:'10px 14px', borderRadius:10, marginBottom:8, background:'rgba(99,102,241,0.07)', border:'1px solid rgba(99,102,241,0.2)', fontSize:13.5, color:'#cbd5e1' }}>{r}</div>
          ))}
        </div>
      )}

      <div style={{ display:'flex', gap:12, flexWrap:'wrap' }}>
        <button onClick={downloadPdf} disabled={downloading} style={{
          flex:1, padding:'13px 20px', borderRadius:12, border:'none',
          background: downloading ? '#334155' : 'linear-gradient(135deg,#06b6d4,#10b981)',
          color: downloading ? '#94a3b8' : '#0f172a',
          fontWeight:700, fontSize:14, cursor: downloading ? 'not-allowed' : 'pointer',
          fontFamily:'inherit', display:'flex', alignItems:'center', justifyContent:'center', gap:8,
        }}>
          {downloading ? <><Spinner size={16}/> Downloading…</> : '⬇️ Download PDF Report'}
        </button>
      </div>
      <div style={{ textAlign:'center', fontSize:13.5, color:'#475569', padding:'14px', borderTop:'1px solid #1e293b' }}>
        Your result has been recorded and shared with the hiring team. ✅
      </div>
    </div>
  )
}

/* ═══════════ Main AptitudePage ═══════════ */
export default function AptitudePage() {
  const { token } = useParams()
  const { show: toast, host: toastHost } = useToast()

  const [stage,      setStage]      = useState('loading')
  const [stageErr,   setStageErr]   = useState('')
  const [blockReason,setBlockReason]= useState('')
  const [hirasess,   setHiraSess]   = useState(null)
  const [questions,  setQuestions]  = useState([])
  const [result,     setResult]     = useState(null)
  const [deadlineIso,setDeadlineIso]= useState(null)

  /* ── Animated generating-stage messages ── */
  const GEN_MSGS = [
    '🧠 Generating questions with AI…',
    '⚙️ Applying difficulty & topic filters…',
    '🔍 Validating question quality…',
    '📝 Formatting multiple-choice options…',
    '✅ Almost ready — hang tight…',
  ]
  const [genMsgIdx, setGenMsgIdx] = useState(0)
  const genIntervalRef = useRef(null)

  function startGenMessages() {
    setGenMsgIdx(0)
    genIntervalRef.current = setInterval(() => setGenMsgIdx(i => (i + 1) % GEN_MSGS.length), 3000)
  }
  function stopGenMessages() {
    if (genIntervalRef.current) { clearInterval(genIntervalRef.current); genIntervalRef.current = null }
  }
  useEffect(() => () => stopGenMessages(), [])

  const [currentIdx,   setCurrentIdx]   = useState(0)
  const [secondsLeft,  setSecondsLeft]  = useState(60)
  const [responses,    setResponses]    = useState({})
  const [isSubmitting, setIsSubmitting] = useState(false)

  const currentIdxRef = useRef(currentIdx)
  const responsesRef  = useRef(responses)
  const questionsRef  = useRef(questions)
  useEffect(() => { currentIdxRef.current = currentIdx }, [currentIdx])
  useEffect(() => { responsesRef.current  = responses  }, [responses])
  useEffect(() => { questionsRef.current  = questions  }, [questions])

  /* ── 1. Load HIRA session ── */
  useEffect(() => {
    axios.get(`/aptitude/${token}`)
      .then(r => {
        const s = r.data.session
        setHiraSess(s)

        // ── Check for a server-side block ──
        if (s.block_reason) {
          setBlockReason(s.block_reason)
          setStage('blocked')
          return
        }

        if (s.status === 'submitted') {
          axios.get(`/aptitude/${token}/result`)
            .then(rr => { setResult(rr.data.result); setStage('result') })
            .catch(() => setStage('result'))
        } else {
          setStage('intro')
        }
      })
      .catch(e => {
        setStageErr(e.response?.data?.error || e.message || 'Invalid or expired test link.')
        setStage('error')
      })
  }, [token])

  /* ── 2. Start test ── */
  async function handleStart() {
    setStage('generating')
    startGenMessages()
    try {
      const r    = await axios.post(`/aptitude/${token}/start`)
      const sess = r.data.session
      const data = sess.session_data
      const qs   = data.questions || []

      // Restore saved responses if same session
      const savedResp = JSON.parse(localStorage.getItem(RESPONSE_KEY) || 'null')
      const initResp  = qs.reduce((acc, q) => {
        acc[q.id] = savedResp?.[q.id] || { question_id:q.id, selected_answer:null, skipped:false, time_spent:0 }
        return acc
      }, {})

      localStorage.setItem(SESSION_KEY, JSON.stringify(data))

      // Completion deadline: use job-level deadline OR session-level, whichever the backend sends
      const dl = sess.aptitude_deadline_at || sess.completion_deadline_at || null
      setDeadlineIso(dl)
      setQuestions(qs)
      setResponses(initResp)
      setCurrentIdx(0)
      setSecondsLeft(qs[0]?.time_limit || 60)
      stopGenMessages()
      setStage('test')
    } catch(e) {
      stopGenMessages()
      const msg = e.response?.data?.error || e.message || 'Failed to start test.'
      setStageErr(msg)
      setStage('error')
    }
  }

  /* ── Per-question timer ── */
  useEffect(() => {
    if (stage !== 'test') return
    const qs = questionsRef.current
    if (!qs.length) return
    setSecondsLeft(qs[currentIdx]?.time_limit || 60)
    const t = setInterval(() => {
      setSecondsLeft(v => {
        if (v <= 1) {
          const idx = currentIdxRef.current
          const q   = questionsRef.current[idx]
          if (q) {
            const sel   = responsesRef.current[q.id]?.selected_answer ?? null
            const spent = Math.max(1, q.time_limit || 60)
            setResponses(prev => ({ ...prev, [q.id]: { question_id:q.id, selected_answer:sel, skipped:!sel, time_spent:spent } }))
            if (idx < questionsRef.current.length - 1) setCurrentIdx(idx + 1)
          }
          return 0
        }
        return v - 1
      })
    }, 1000)
    return () => clearInterval(t)
  }, [currentIdx, stage])

  /* ── Autosave ── */
  useEffect(() => {
    if (stage === 'test') localStorage.setItem(RESPONSE_KEY, JSON.stringify(responses))
  }, [responses, stage])

  function persistResponse(qId, overrides={}) {
    setResponses(prev => ({
      ...prev,
      [qId]: {
        question_id:     qId,
        selected_answer: overrides.selected_answer ?? prev[qId]?.selected_answer ?? null,
        skipped:         overrides.skipped         ?? prev[qId]?.skipped         ?? true,
        time_spent:      overrides.time_spent      ?? prev[qId]?.time_spent      ?? 0,
      },
    }))
  }

  function commitCurrent(overrides={}) {
    const q = questions[currentIdx]; if (!q) return
    const sel   = responses[q.id]?.selected_answer ?? null
    const spent = Math.max(1, (q.time_limit||60) - secondsLeft)
    persistResponse(q.id, { selected_answer:sel, skipped: overrides.skipped??!sel, time_spent:spent })
  }

  function handleAnswer(key) {
    const q = questions[currentIdx]; if (!q) return
    persistResponse(q.id, { selected_answer:key, skipped:false, time_spent: Math.max(1,(q.time_limit||60)-secondsLeft) })
  }

  function handleNext()     { commitCurrent(); if (currentIdx < questions.length-1) setCurrentIdx(i=>i+1) }
  function handlePrevious() { commitCurrent(); if (currentIdx > 0)                  setCurrentIdx(i=>i-1) }
  function handleSkip()     {
    const q = questions[currentIdx]
    if (q) persistResponse(q.id, { selected_answer:null, skipped:true, time_spent:Math.max(1,(q.time_limit||60)-secondsLeft) })
    if (currentIdx < questions.length-1) setCurrentIdx(i=>i+1)
  }

  /* ── Submit ── */
  async function handleSubmit() {
    const q = questions[currentIdx]; if (!q) return
    setIsSubmitting(true)
    const spent = Math.max(1, (q.time_limit||60) - secondsLeft)
    const finalResp = {
      ...responses,
      [q.id]: { question_id:q.id, selected_answer:responses[q.id]?.selected_answer??null, skipped:!responses[q.id]?.selected_answer, time_spent:spent },
    }
    setResponses(finalResp)
    const answers = questions.map(qs => finalResp[qs.id] || { question_id:qs.id, selected_answer:null, skipped:true, time_spent:0 })
    try {
      const r = await axios.post(`/aptitude/${token}/submit`, { answers })
      setResult(r.data.result)
      localStorage.removeItem(RESPONSE_KEY)
      localStorage.removeItem(SESSION_KEY)
      toast('Assessment submitted successfully!', 'success')
      setStage('result')
    } catch(e) {
      toast(e.response?.data?.error || 'Submission failed. Please try again.', 'error')
    } finally { setIsSubmitting(false) }
  }

  const summary = useMemo(() => ({
    answered: Object.values(responses).filter(r => r.selected_answer && !r.skipped).length,
    skipped:  Object.values(responses).filter(r => r.skipped).length,
  }), [responses])

  /* ═══ RENDER ═══ */

  if (stage === 'loading') return (
    <div style={{ display:'grid', placeItems:'center', minHeight:'70vh' }}>
      <div style={{ textAlign:'center' }}>
        <Spinner size={52}/>
        <div style={{ marginTop:18, color:'#94a3b8', fontSize:15 }}>Loading assessment…</div>
      </div>
    </div>
  )

  if (stage === 'generating') return (
    <div style={{ display:'grid', placeItems:'center', minHeight:'70vh' }}>
      <div style={{ textAlign:'center', maxWidth:440, padding:'0 24px' }}>
        {/* Pulsing brain icon */}
        <div style={{
          width:80, height:80, borderRadius:'50%', margin:'0 auto 28px',
          background:'linear-gradient(135deg,rgba(99,102,241,0.25),rgba(139,92,246,0.25))',
          border:'2px solid rgba(99,102,241,0.4)',
          display:'grid', placeItems:'center', fontSize:36,
          boxShadow:'0 0 40px rgba(99,102,241,0.3)',
          animation:'pulse 2s ease-in-out infinite',
        }}>🧠</div>

        <div style={{ fontSize:11, letterSpacing:3, color:'#818cf8', fontWeight:700, marginBottom:10 }}>
          AI QUESTION GENERATION
        </div>
        <h2 style={{ fontSize:20, fontWeight:800, color:'#f8fafc', margin:'0 0 8px' }}>
          Preparing Your Assessment
        </h2>

        {/* Cycling status message */}
        <div style={{
          minHeight:44, display:'flex', alignItems:'center', justifyContent:'center',
          fontSize:14.5, color:'#94a3b8', transition:'opacity 0.4s',
          padding:'10px 0',
        }}>
          {GEN_MSGS[genMsgIdx]}
        </div>

        {/* Progress dots */}
        <div style={{ display:'flex', justifyContent:'center', gap:8, margin:'16px 0 24px' }}>
          {GEN_MSGS.map((_, i) => (
            <div key={i} style={{
              width:8, height:8, borderRadius:'50%', transition:'all 0.3s',
              background: i === genMsgIdx ? '#818cf8' : 'rgba(99,102,241,0.2)',
              transform: i === genMsgIdx ? 'scale(1.4)' : 'scale(1)',
            }}/>
          ))}
        </div>

        <div style={{
          padding:'12px 18px', borderRadius:12,
          background:'rgba(99,102,241,0.06)', border:'1px solid rgba(99,102,241,0.18)',
          fontSize:13, color:'#64748b', lineHeight:1.6,
        }}>
          ⏱️ This may take up to <strong style={{ color:'#a5b4fc' }}>60–90 seconds</strong> — Qwen2.5 is
          generating personalised questions based on your test criteria.
          <br/>Please <strong style={{ color:'#e2e8f0' }}>do not close</strong> this tab.
        </div>
      </div>
    </div>
  )

  if (stage === 'error') return (
    <div style={{ maxWidth:520, margin:'80px auto', textAlign:'center', padding:'0 20px' }}>
      <div style={{ fontSize:60, marginBottom:18 }}>🚫</div>
      <h2 style={{ color:'#f87171', fontSize:22, margin:'0 0 10px' }}>Assessment unavailable</h2>
      <p style={{ color:'#64748b', fontSize:15, lineHeight:1.6 }}>{stageErr}</p>
    </div>
  )

  /* ── Window blocked ── */
  if (stage === 'blocked') {
    const ws = hirasess?.window_status
    const icon = ws==='not_open' ? '🕒' : ws==='login_closed' ? '⏰' : ws==='completed' ? '🏁' : '🔒'
    return (
      <div style={{ maxWidth:560, margin:'80px auto', padding:'0 20px' }}>
        <div style={{
          background:'rgba(15,23,42,0.85)', border:'1px solid #334155',
          borderRadius:20, padding:'44px 48px', textAlign:'center',
          boxShadow:'0 24px 60px rgba(0,0,0,0.5)',
        }}>
          <div style={{ fontSize:56, marginBottom:16 }}>{icon}</div>
          <h1 style={{ fontSize:22, fontWeight:800, color:'#f8fafc', margin:'0 0 12px' }}>
            {ws==='not_open' ? 'Test Not Open Yet' : ws==='login_closed' ? 'Login Window Closed' : ws==='completed' ? 'Deadline Passed' : 'Window Closed'}
          </h1>
          <div style={{
            padding:'16px 20px', borderRadius:12, margin:'0 0 24px',
            background:'rgba(239,68,68,0.08)', border:'1px solid rgba(239,68,68,0.25)',
            fontSize:14, color:'#f87171', lineHeight:1.7,
          }}>
            {blockReason}
          </div>

          {/* Show the schedule even when blocked */}
          <WindowInfo session={hirasess}/>

          <p style={{ color:'#475569', fontSize:13 }}>
            If you believe this is an error, please contact the hiring team.
          </p>
        </div>
      </div>
    )
  }

  /* ── Intro ── */
  if (stage === 'intro') return (
    <>
      {toastHost}
      <div style={{ maxWidth:640, margin:'60px auto', padding:'0 20px' }}>
        <div style={{
          background:'rgba(15,23,42,0.85)', border:'1px solid #1e293b',
          borderRadius:22, padding:'44px 48px', textAlign:'center',
          boxShadow:'0 24px 60px rgba(0,0,0,0.5)',
        }}>
          <div style={{ fontSize:56, marginBottom:18 }}>🧠</div>
          <div style={{ fontSize:11, letterSpacing:3, color:'#818cf8', fontWeight:700, marginBottom:8 }}>HIRA RECRUITMENT PLATFORM</div>
          <h1 style={{ fontSize:26, fontWeight:900, color:'#f8fafc', margin:'0 0 8px' }}>Aptitude Assessment</h1>
          {hirasess?.job_title && (
            <p style={{ color:'#94a3b8', fontSize:15, marginBottom:4 }}>
              Role: <strong style={{ color:'#c7d2fe' }}>{hirasess.job_title}</strong>
            </p>
          )}
          {hirasess?.candidate_name && (
            <p style={{ color:'#64748b', fontSize:14, marginBottom:20 }}>
              Welcome, <strong style={{ color:'#e2e8f0' }}>{hirasess.candidate_name}</strong>
            </p>
          )}

          {/* Window schedule */}
          <WindowInfo session={hirasess}/>

          {/* Instructions */}
          <div style={{ background:'rgba(99,102,241,0.07)', border:'1px solid rgba(99,102,241,0.22)', borderRadius:14, padding:'20px 24px', margin:'0 0 28px', textAlign:'left' }}>
            <div style={{ fontWeight:700, color:'#a5b4fc', fontSize:13.5, marginBottom:12 }}>📋 How it works</div>
            <ul style={{ color:'#94a3b8', fontSize:13.5, lineHeight:2.1, paddingLeft:20, margin:0 }}>
              <li>Multiple-choice questions on aptitude, reasoning &amp; analytical thinking</li>
              <li>Each question has a <strong style={{ color:'#e2e8f0' }}>time limit</strong> — answer before it expires</li>
              <li>Navigate with <strong style={{ color:'#e2e8f0' }}>Previous / Next / Skip</strong></li>
              <li>Answers are <strong style={{ color:'#e2e8f0' }}>auto-saved</strong> locally until you submit</li>
              <li>Click <strong style={{ color:'#e2e8f0' }}>Submit Test</strong> when ready — this is <strong style={{ color:'#f87171' }}>final</strong></li>
              <li>Your score is shared with the hiring team immediately</li>
            </ul>
          </div>

          <button onClick={handleStart} style={{
            background:'linear-gradient(135deg,#6366f1,#8b5cf6)',
            color:'#fff', border:'none', borderRadius:14,
            padding:'15px 44px', fontSize:17, fontWeight:800,
            cursor:'pointer', fontFamily:'inherit',
            boxShadow:'0 10px 30px rgba(99,102,241,0.4)', letterSpacing:'0.3px',
          }}>
            Begin Assessment →
          </button>
          <div style={{ marginTop:18, fontSize:12.5, color:'#475569' }}>This link is personal — do not share it</div>
        </div>
      </div>
    </>
  )

  /* ── Test in progress ── */
  if (stage === 'test') {
    const currentQ    = questions[currentIdx]
    const currentResp = currentQ ? responses[currentQ.id] : null

    return (
      <>
        {toastHost}
        <div style={{ display:'grid', gridTemplateColumns:'1fr auto', gap:24, alignItems:'start' }}>

          <div style={{ display:'flex', flexDirection:'column', gap:16 }}>

            {/* Header bar with global deadline */}
            <div style={{ background:'rgba(15,23,42,0.8)', border:'1px solid #1e293b', borderRadius:16, padding:'14px 20px', display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, flexWrap:'wrap' }}>
              <div>
                <div style={{ fontSize:11, letterSpacing:2, color:'#818cf8', fontWeight:700, marginBottom:2 }}>ASSESSMENT IN PROGRESS</div>
                <div style={{ fontWeight:800, color:'#f8fafc', fontSize:15 }}>{hirasess?.candidate_name || 'Candidate'}</div>
                {hirasess?.job_title && <div style={{ fontSize:12, color:'#64748b', marginTop:1 }}>{hirasess.job_title}</div>}
              </div>
              <div style={{ display:'flex', gap:10, alignItems:'center', flexWrap:'wrap' }}>
                <DeadlineBar deadlineIso={deadlineIso}/>
                <Timer secondsLeft={secondsLeft}/>
              </div>
            </div>

            <ProgressBar value={currentIdx+1} total={questions.length}/>

            {currentQ && <QuestionCard question={currentQ} selectedAnswer={currentResp?.selected_answer||null} onSelect={handleAnswer}/>}

            {/* Navigation */}
            <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
              <button onClick={handlePrevious} disabled={currentIdx===0} style={{ padding:'11px 20px', borderRadius:10, fontSize:14, fontWeight:600, cursor:currentIdx===0?'not-allowed':'pointer', fontFamily:'inherit', background:'rgba(30,41,59,0.7)', border:'1px solid #334155', color:currentIdx===0?'#334155':'#cbd5e1', opacity:currentIdx===0?0.45:1 }}>← Previous</button>
              <button onClick={handleSkip} style={{ padding:'11px 20px', borderRadius:10, fontSize:14, fontWeight:600, cursor:'pointer', fontFamily:'inherit', background:'rgba(234,179,8,0.1)', border:'1px solid rgba(234,179,8,0.3)', color:'#fde047' }}>Skip</button>
              <button onClick={handleNext} disabled={currentIdx===questions.length-1} style={{ padding:'11px 20px', borderRadius:10, fontSize:14, fontWeight:600, cursor:currentIdx===questions.length-1?'not-allowed':'pointer', fontFamily:'inherit', background:'rgba(6,182,212,0.1)', border:'1px solid rgba(6,182,212,0.3)', color:'#38bdf8', opacity:currentIdx===questions.length-1?0.45:1 }}>Next →</button>
              <button onClick={handleSubmit} disabled={isSubmitting} style={{ marginLeft:'auto', padding:'11px 24px', borderRadius:10, fontSize:14, fontWeight:700, cursor:isSubmitting?'not-allowed':'pointer', fontFamily:'inherit', border:'none', background:isSubmitting?'#334155':'linear-gradient(135deg,#6366f1,#8b5cf6)', color:isSubmitting?'#94a3b8':'#fff', boxShadow:isSubmitting?'none':'0 6px 18px rgba(99,102,241,0.35)', display:'flex', alignItems:'center', gap:8 }}>
                {isSubmitting ? <><Spinner size={15}/> Submitting…</> : '🚀 Submit Test'}
              </button>
            </div>
          </div>

          {/* Sidebar */}
          <div style={{ width:220, display:'flex', flexDirection:'column', gap:14 }}>
            <div style={{ background:'rgba(15,23,42,0.7)', border:'1px solid #1e293b', borderRadius:16, padding:'16px' }}>
              <div style={{ fontSize:11, letterSpacing:2, color:'#64748b', fontWeight:700, marginBottom:12 }}>NAVIGATOR</div>
              <div style={{ display:'grid', gridTemplateColumns:'repeat(5,1fr)', gap:5 }}>
                {questions.map((q,i) => {
                  const r       = responses[q.id]
                  const active  = i===currentIdx
                  const answered = r?.selected_answer && !r?.skipped
                  const skipped  = r?.skipped
                  const bg     = active?'#4f46e5':answered?'rgba(34,197,94,0.15)':skipped?'rgba(234,179,8,0.12)':'#1e293b'
                  const border = active?'#6366f1':answered?'rgba(34,197,94,0.5)':skipped?'rgba(234,179,8,0.5)':'#334155'
                  const color  = active?'#fff':answered?'#4ade80':skipped?'#fde047':'#94a3b8'
                  return (
                    <button key={q.id} onClick={() => { commitCurrent(); setCurrentIdx(i) }} style={{ background:bg, border:`1px solid ${border}`, borderRadius:7, color, fontWeight:700, fontSize:11.5, padding:'6px 0', cursor:'pointer', fontFamily:'inherit', outline:active?'2px solid #818cf8':'none', outlineOffset:2 }}>{q.id}</button>
                  )
                })}
              </div>
            </div>

            <div style={{ background:'rgba(15,23,42,0.7)', border:'1px solid #1e293b', borderRadius:16, padding:'16px' }}>
              <div style={{ fontSize:11, letterSpacing:2, color:'#64748b', fontWeight:700, marginBottom:10 }}>PROGRESS</div>
              {[['Question',`${currentIdx+1} / ${questions.length}`,'#818cf8'],['Answered',summary.answered,'#4ade80'],['Skipped',summary.skipped,'#fde047']].map(([l,v,c]) => (
                <div key={l} style={{ display:'flex', justifyContent:'space-between', fontSize:13, color:'#64748b', marginBottom:7 }}>
                  <span>{l}</span><strong style={{ color:c }}>{v}</strong>
                </div>
              ))}
              <div style={{ marginTop:8, fontSize:11.5, color:'#475569', lineHeight:1.6 }}>Auto-saved locally.</div>
            </div>
          </div>
        </div>
      </>
    )
  }

  /* ── Result ── */
  if (stage === 'result') return (
    <>
      {toastHost}
      <div style={{ maxWidth:800, margin:'0 auto' }}>
        <div style={{ background:'linear-gradient(135deg,#0b1120,#1e1b4b)', border:'1px solid #312e81', borderRadius:20, padding:'24px 28px', marginBottom:24 }}>
          <div style={{ fontSize:11, letterSpacing:2, color:'#818cf8', fontWeight:700, marginBottom:6 }}>ASSESSMENT COMPLETE</div>
          <h1 style={{ fontSize:24, fontWeight:800, color:'#f8fafc', margin:0 }}>{hirasess?.candidate_name || 'Candidate'} — Aptitude Result</h1>
          {hirasess?.job_title && <p style={{ color:'#94a3b8', fontSize:13.5, marginTop:6, marginBottom:0 }}>Role: <strong style={{ color:'#c7d2fe' }}>{hirasess.job_title}</strong></p>}
        </div>
        {result ? <ResultView result={result} token={token}/> : (
          <div style={{ textAlign:'center', padding:'60px', color:'#64748b' }}>
            <div style={{ fontSize:44, marginBottom:12, opacity:0.5 }}>✅</div>
            <div style={{ fontSize:16, fontWeight:600, color:'#94a3b8' }}>Assessment submitted successfully.</div>
            <div style={{ fontSize:13.5, marginTop:8, color:'#475569' }}>The hiring team has been notified.</div>
          </div>
        )}
      </div>
    </>
  )

  return null
}
