import { useEffect, useMemo, useState, useCallback } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell, LineChart, Line,
} from 'recharts'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../AuthContext'

/* ─── constants ─── */
const PIE_COLORS   = ['#22c55e', '#ef4444', '#f59e0b', '#a855f7']
const RS = {
  pending:            { bg: 'rgba(234,179,8,0.1)',  border: 'rgba(234,179,8,0.35)',  text: '#fde047', label: '⏳ Pending'     },
  shortlisted:        { bg: 'rgba(34,197,94,0.1)',  border: 'rgba(34,197,94,0.35)', text: '#4ade80', label: '✅ Shortlisted' },
  further_shortlisted:{ bg: 'rgba(168,85,247,0.12)',border: 'rgba(168,85,247,0.4)', text: '#c4b5fd', label: '🎯 Further SL' },
  rejected:           { bg: 'rgba(239,68,68,0.1)',  border: 'rgba(239,68,68,0.35)', text: '#f87171', label: '❌ Rejected'    },
}

/* ─── helpers ─── */
function fmt(iso) {
  if (!iso) return '—'
  try { return new Date(iso).toLocaleString(undefined, { year:'numeric', month:'short', day:'2-digit', hour:'2-digit', minute:'2-digit' }) }
  catch { return iso }
}
/* Convert a user-local datetime-local string → ISO8601 suitable for the backend (UTC-based). */
function localToISO(val) {
  if (!val) return null
  const d = new Date(val)
  if (isNaN(d.getTime())) return null
  return d.toISOString()
}
/* Convert backend ISO → string suitable for <input type="datetime-local"> (YYYY-MM-DDTHH:mm in local tz). */
function isoToLocal(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  const pad = n => String(n).padStart(2,'0')
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
/* Convert a JS Date → datetime-local input string (local tz). */
function toLocalInput(d) {
  if (!d || isNaN(d.getTime())) return ''
  const pad = n => String(n).padStart(2,'0')
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
/* Short date format for inline window summaries. */
function fmtWindow(d) {
  if (!d) return ''
  try {
    return d.toLocaleString(undefined, { month:'short', day:'2-digit', hour:'2-digit', minute:'2-digit' })
  } catch { return String(d) }
}
function scoreBand(s) {
  if (s>=90) return '90+'; if (s>=80) return '80-89'; if (s>=70) return '70-79'
  if (s>=60) return '60-69'; if (s>=50) return '50-59'; return '< 50'
}
const TH = { padding:'12px 14px', textAlign:'left', color:'#94a3b8', fontSize:11.5, letterSpacing:0.5, fontWeight:700, borderBottom:'1px solid #1e293b' }
const TD = { padding:'12px 14px' }

/* ─── tiny reusable components ─── */
function StatCard({ icon, label, value, delta, tone }) {
  const T = { indigo:['#4338ca','#6d28d9','rgba(99,102,241,0.1)'], emerald:['#047857','#059669','rgba(16,185,129,0.1)'],
    amber:['#b45309','#d97706','rgba(245,158,11,0.1)'], rose:['#9f1239','#e11d48','rgba(244,63,94,0.1)'],
    sky:['#0369a1','#0ea5e9','rgba(14,165,233,0.1)'], violet:['#6d28d9','#a855f7','rgba(168,85,247,0.1)'],
    yellow:['#a16207','#ca8a04','rgba(234,179,8,0.1)'] }
  const [f,t,s] = T[tone]||T.indigo
  return (
    <div style={{ borderRadius:16, padding:18, background:`linear-gradient(135deg,${s},rgba(15,23,42,0.2))`,
      border:'1px solid rgba(148,163,184,0.12)', display:'flex', flexDirection:'column', gap:10,
      position:'relative', overflow:'hidden' }}>
      <div style={{ position:'absolute', top:-20, right:-20, width:110, height:110, borderRadius:'50%',
        background:`radial-gradient(circle,${f}33,transparent 70%)` }} />
      <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between' }}>
        <div style={{ width:40, height:40, borderRadius:10, background:`linear-gradient(135deg,${f},${t})`,
          display:'grid', placeItems:'center', fontSize:18, boxShadow:`0 6px 16px ${f}55` }}>{icon}</div>
        {delta && <div style={{ fontSize:11.5, fontWeight:600, color:'#34d399',
          background:'rgba(16,185,129,0.12)', padding:'4px 8px', borderRadius:999 }}>{delta}</div>}
      </div>
      <div>
        <div style={{ fontSize:12, color:'#94a3b8', marginBottom:2 }}>{label}</div>
        <div style={{ fontSize:26, fontWeight:800, color:'#f8fafc', letterSpacing:'-0.3px' }}>{value}</div>
      </div>
    </div>
  )
}
function EmptyChart() {
  return <div style={{ width:'100%', height:'100%', display:'grid', placeItems:'center', color:'#475569', fontSize:13 }}>
    <div style={{ textAlign:'center' }}><div style={{ fontSize:32, opacity:0.5, marginBottom:6 }}>📊</div>No data yet.</div>
  </div>
}

/* ════════════════════════════════════════════════════════════
   JOBS TAB  — create / edit / open / close job openings
════════════════════════════════════════════════════════════ */
function JobsTab() {
  const [jobs, setJobs]       = useState([])
  const [loading, setLoading] = useState(true)
  const [err, setErr]         = useState('')

  /* form state */
  const EMPTY = {
    title:'', department:'', location:'', description:'', threshold:75,
    aptitude_enabled:false, aptitude_tags:'', aptitude_difficulty:'easy', aptitude_count:25,
    test_open_at:'', test_close_at:'', aptitude_deadline_at:'',
    further_shortlist_cutoff:0, aptitude_window_closed:false,
    coding_enabled:false, coding_difficulty:'easy', coding_problem_count:3,
    coding_tags:'', coding_open_at:'', coding_close_at:'',
    easy_count:1, medium_count:1, hard_count:1,
    easy_weight:1, medium_weight:2, hard_weight:3,
    technical_enabled:false, technical_open_at:'', technical_close_at:'',
    technical_topics:'', technical_q_count:10,
    hr_enabled:false, hr_open_at:'', hr_close_at:'', hr_q_count:8,
  }
  const [form, setForm]       = useState(EMPTY)
  const [tags, setTags]       = useState([])   // CF tags loaded from /aptitude/tags
  const [editing, setEditing] = useState(null)   // job id being edited, or null = create
  const [saving, setSaving]   = useState(false)
  const [saveMsg, setSaveMsg] = useState('')
  const [saveErr, setSaveErr] = useState('')
  const [confirmDel, setConfirmDel] = useState(null)  // job id

  function loadJobs() {
    setLoading(true)
    fetch('/jobs', { credentials:'include' })
      .then(r => r.ok ? r.json() : Promise.reject())
      .then(d => setJobs(d.jobs || []))
      .catch(() => setErr('Could not load job openings.'))
      .finally(() => setLoading(false))
  }
  useEffect(() => {
    loadJobs()
    fetch('/aptitude/tags', { credentials:'include' })
      .then(r => r.ok ? r.json() : { tags:[] })
      .then(d => setTags(d.tags || []))
      .catch(() => {})
  }, [])

  function startCreate() { setEditing(null); setForm(EMPTY); setSaveMsg(''); setSaveErr('') }
  function startEdit(j) {
    setEditing(j.id)
    setForm({
      title:j.title, department:j.department||'', location:j.location||'',
      description:j.description, threshold:j.threshold,
      aptitude_enabled:   j.aptitude_enabled   || false,
      aptitude_tags:      j.aptitude_tags       || '',
      aptitude_difficulty:j.aptitude_difficulty || 'easy',
      aptitude_count:     j.aptitude_count      || 25,
      test_open_at:         isoToLocal(j.test_open_at),
      test_close_at:        isoToLocal(j.test_close_at),
      aptitude_deadline_at: isoToLocal(j.aptitude_deadline_at),
      further_shortlist_cutoff: j.further_shortlist_cutoff ?? 0,
      aptitude_window_closed:   j.aptitude_window_closed ?? false,
      coding_enabled:       j.coding_enabled        || false,
      coding_difficulty:    j.coding_difficulty      || 'easy',
      coding_problem_count: j.coding_problem_count   || 3,
      coding_tags:          j.coding_tags            || '',
      coding_open_at:       isoToLocal(j.coding_open_at),
      coding_close_at:      isoToLocal(j.coding_close_at),
      easy_count:    j.easy_count    ?? 1,
      medium_count:  j.medium_count  ?? 1,
      hard_count:    j.hard_count    ?? 1,
      easy_weight:   j.easy_weight   ?? 1,
      medium_weight: j.medium_weight ?? 2,
      hard_weight:   j.hard_weight   ?? 3,
      technical_enabled:  j.technical_enabled  || false,
      technical_open_at:  isoToLocal(j.technical_open_at),
      technical_close_at: isoToLocal(j.technical_close_at),
      technical_topics:   j.technical_topics  || '',
      technical_q_count:  j.technical_q_count || 10,
      hr_enabled:   j.hr_enabled   || false,
      hr_open_at:   isoToLocal(j.hr_open_at),
      hr_close_at:  isoToLocal(j.hr_close_at),
      hr_q_count:   j.hr_q_count   || 8,
    })
    setSaveMsg(''); setSaveErr('')
    window.scrollTo({ top: 0, behavior:'smooth' })
  }


  async function handleSave(e) {
    e.preventDefault()
    if (!form.title.trim())       { setSaveErr('Job title is required.');       return }
    if (!form.description.trim()) { setSaveErr('Job description is required.'); return }

    // Ordering validation (only when aptitude is enabled — otherwise fields are ignored anyway)
    const openD   = form.test_open_at         ? new Date(form.test_open_at).getTime()         : null
    const closeD  = form.test_close_at        ? new Date(form.test_close_at).getTime()        : null
    const deadD   = form.aptitude_deadline_at ? new Date(form.aptitude_deadline_at).getTime() : null
    if (form.aptitude_enabled) {
      if (openD && closeD && closeD <= openD) {
        setSaveErr('"Last login (start)" must be after "Test window opens".'); return
      }
      if (closeD && deadD && deadD < closeD) {
        setSaveErr('"Must be completed by" cannot be earlier than "Last login (start)".'); return
      }
    }

    // Coding window validation
    if (form.coding_enabled && form.coding_open_at && form.coding_close_at) {
      const co = new Date(form.coding_open_at).getTime()
      const cc = new Date(form.coding_close_at).getTime()
      if (cc <= co) { setSaveErr('Coding window close time must be after open time.'); return }
    }

    // Build payload — convert local datetime fields to ISO8601
    const payload = {
      ...form,
      test_open_at:         localToISO(form.test_open_at),
      test_close_at:        localToISO(form.test_close_at),
      aptitude_deadline_at: localToISO(form.aptitude_deadline_at),
      further_shortlist_cutoff: Number(form.further_shortlist_cutoff) || 0,
      coding_open_at:  localToISO(form.coding_open_at),
      coding_close_at: localToISO(form.coding_close_at),
      hr_open_at:  localToISO(form.hr_open_at),
      hr_close_at: localToISO(form.hr_close_at),
    }
    // If aptitude disabled — clear window fields so they don't accidentally carry over
    if (!payload.aptitude_enabled) {
      payload.test_open_at = payload.test_close_at = payload.aptitude_deadline_at = null
    }
    // If coding disabled — clear coding window fields
    if (!payload.coding_enabled) {
      payload.coding_open_at = payload.coding_close_at = null
    }
    // If technical disabled — clear technical window fields
    if (!payload.technical_enabled) {
      payload.technical_open_at = payload.technical_close_at = null
    }
    // If HR disabled — clear HR window fields
    if (!payload.hr_enabled) {
      payload.hr_open_at = payload.hr_close_at = null
    }

    setSaving(true); setSaveMsg(''); setSaveErr('')
    try {
      const url    = editing ? `/jobs/${editing}` : '/jobs'
      const method = editing ? 'PUT' : 'POST'
      const res  = await fetch(url, { method, credentials:'include',
        headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(payload) })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Save failed')
      setSaveMsg(editing ? '✅ Job updated.' : '✅ Job opening created.')
      setEditing(null); setForm(EMPTY); loadJobs()
    } catch(e) { setSaveErr(e.message) }
    finally { setSaving(false) }
  }


  async function toggleOpen(j) {
    try {
      const res  = await fetch(`/jobs/${j.id}`, { method:'PUT', credentials:'include',
        headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ is_open:!j.is_open }) })
      if (!res.ok) throw new Error('Update failed')
      loadJobs()
    } catch(e) { alert(e.message) }
  }

  async function doDelete(id) {
    try {
      const res = await fetch(`/jobs/${id}`, { method:'DELETE', credentials:'include' })
      if (!res.ok) throw new Error('Delete failed')
      setConfirmDel(null); loadJobs()
    } catch(e) { alert(e.message) }
  }

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:24 }}>

      {/* ── Create / edit form ── */}
      <section style={CARD}>
        <div style={{ display:'flex', alignItems:'flex-start', gap:12, marginBottom:20 }}>
          <div style={{ width:44, height:44, borderRadius:12, flexShrink:0,
            background:'linear-gradient(135deg,#7c3aed,#a855f7)',
            display:'grid', placeItems:'center', fontSize:20,
            boxShadow:'0 8px 20px rgba(124,58,237,0.3)' }}>
            {editing ? '✏️' : '➕'}
          </div>
          <div>
            <h2 style={{ fontSize:19, fontWeight:700, color:'#f8fafc', margin:0 }}>
              {editing ? 'Edit Job Opening' : 'Create New Job Opening'}
            </h2>
            <p style={{ color:'#94a3b8', fontSize:13, marginTop:2 }}>
              {editing ? 'Update the details below and save.' : 'Fill in the role details. Candidates will see the title, department, location and description.'}
            </p>
          </div>
          {editing && (
            <button onClick={startCreate} style={{ ...BTN_SEC, marginLeft:'auto', flexShrink:0 }}>
              + New job
            </button>
          )}
        </div>

        <form onSubmit={handleSave} style={{ display:'flex', flexDirection:'column', gap:16 }}>
          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:14 }}>
            <div style={FLD}>
              <label style={LBL}>Job Title <span style={{ color:'#f87171' }}>*</span></label>
              <input value={form.title} onChange={e=>setForm(p=>({...p,title:e.target.value}))}
                placeholder="e.g. Senior Backend Engineer" style={INP} required />
            </div>
            <div style={FLD}>
              <label style={LBL}>Department</label>
              <input value={form.department} onChange={e=>setForm(p=>({...p,department:e.target.value}))}
                placeholder="e.g. Engineering" style={INP} />
            </div>
          </div>

          <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:14 }}>
            <div style={FLD}>
              <label style={LBL}>Location</label>
              <input value={form.location} onChange={e=>setForm(p=>({...p,location:e.target.value}))}
                placeholder="e.g. Remote / Bangalore" style={INP} />
            </div>
            <div style={FLD}>
              <label style={LBL}>
                ATS Threshold:{' '}
                <span style={{ color:'#818cf8', fontWeight:700 }}>{form.threshold}%</span>
                <span style={{ fontSize:11, color:'#475569', fontWeight:400, marginLeft:6 }}>
                  (hidden from candidates)
                </span>
              </label>
              <input type="range" min={0} max={100} value={form.threshold}
                onChange={e=>setForm(p=>({...p,threshold:Number(e.target.value)}))}
                style={{ accentColor:'#6366f1', width:'100%', marginTop:6 }} />
            </div>
          </div>

          <div style={FLD}>
            <label style={LBL}>Job Description <span style={{ color:'#f87171' }}>*</span></label>
            <textarea value={form.description}
              onChange={e=>setForm(p=>({...p,description:e.target.value}))}
              rows={9} placeholder="Paste the full job description here. Candidates will see this when they apply."
              style={{ ...INP, resize:'vertical', lineHeight:1.6, minHeight:180 }} required />
            <div style={{ fontSize:11.5, color:'#64748b' }}>{form.description.length} characters</div>
          </div>

          {/* ── Aptitude / Coding Test settings ── */}
          <div style={{
            padding:'16px 18px', borderRadius:14,
            background:'rgba(99,102,241,0.06)', border:'1px solid rgba(99,102,241,0.2)',
          }}>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:14, gap:12 }}>
              <div>
                <div style={{ fontWeight:700, color:'#a5b4fc', fontSize:14 }}>🧠 Coding Aptitude Test</div>
                <div style={{ fontSize:12, color:'#64748b', marginTop:2 }}>
                  When enabled, shortlisted candidates receive a personal link to a coding assessment.
                </div>
              </div>
              {/* Toggle */}
              <div
                onClick={() => setForm(p => ({ ...p, aptitude_enabled:!p.aptitude_enabled }))}
                style={{
                  width:44, height:24, borderRadius:999, cursor:'pointer', flexShrink:0,
                  background: form.aptitude_enabled
                    ? 'linear-gradient(135deg,#6366f1,#8b5cf6)'
                    : 'rgba(30,41,59,0.9)',
                  border: form.aptitude_enabled
                    ? '1px solid rgba(99,102,241,0.6)'
                    : '1px solid #334155',
                  position:'relative', transition:'background 0.2s',
                }}
              >
                <div style={{
                  position:'absolute', top:3,
                  left: form.aptitude_enabled ? 22 : 3,
                  width:16, height:16, borderRadius:'50%',
                  background: form.aptitude_enabled ? '#fff' : '#475569',
                  transition:'left 0.2s',
                }}/>
              </div>
            </div>

            {form.aptitude_enabled && (
              <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:14 }}>
                  <div style={FLD}>
                    <label style={LBL}>Difficulty</label>
                    <select value={form.aptitude_difficulty}
                      onChange={e=>setForm(p=>({...p,aptitude_difficulty:e.target.value}))}
                      style={INP}>
                      <option value="easy">Easy (800–1300)</option>
                      <option value="medium">Medium (1400–2000)</option>
                      <option value="hard">Hard (2100–3500)</option>
                    </select>
                  </div>
                  <div style={FLD}>
                    <label style={LBL}>Number of Questions</label>
                    <select value={form.aptitude_count}
                      onChange={e=>setForm(p=>({...p,aptitude_count:Number(e.target.value)}))}
                      style={INP}>
                      {[10, 15, 20, 25, 30, 40, 50].map(n => (
                        <option key={n} value={n}>{n} questions (~{Math.ceil(n)} min)</option>
                      ))}
                    </select>
                    <div style={{ fontSize:11.5, color:'#64748b', marginTop:3 }}>
                      Each question has a 60-second time limit
                    </div>
                  </div>
                </div>

                <div style={FLD}>
                  <label style={LBL}>
                    Topic Tags
                    <span style={{ fontSize:11, color:'#64748b', fontWeight:400, marginLeft:6 }}>
                      (optional — leave empty for all topics)
                    </span>
                  </label>
                  <div style={{ display:'flex', flexWrap:'wrap', gap:7, marginTop:4 }}>
                    {tags.map(tag => {
                      const active = (form.aptitude_tags||'').split(',').map(t=>t.trim()).filter(Boolean).includes(tag)
                      return (
                        <button type="button" key={tag}
                          onClick={() => {
                            const cur = (form.aptitude_tags||'').split(',').map(t=>t.trim()).filter(Boolean)
                            const next = active ? cur.filter(t=>t!==tag) : [...cur, tag]
                            setForm(p=>({...p, aptitude_tags: next.join(', ')}))
                          }}
                          style={{
                            padding:'4px 11px', borderRadius:999, fontSize:12, fontWeight:600,
                            cursor:'pointer', fontFamily:'inherit',
                            background: active ? 'linear-gradient(135deg,#6366f1,#8b5cf6)' : 'rgba(30,41,59,0.9)',
                            color: active ? '#fff' : '#94a3b8',
                            boxShadow: active ? '0 3px 10px rgba(99,102,241,0.3)' : 'none',
                            border: active ? 'none' : '1px solid #334155',
                            transition:'all 0.12s',
                          }}>
                          {tag}
                        </button>
                      )
                    })}
                  </div>
                  {form.aptitude_tags && (
                    <div style={{ fontSize:11.5, color:'#64748b', marginTop:4 }}>
                      Selected: <strong style={{ color:'#a5b4fc' }}>{form.aptitude_tags}</strong>
                    </div>
                  )}
                </div>

                {/* ── Test window ── */}
                <div style={{
                  padding:'14px 16px', borderRadius:12, marginTop:2,
                  background:'rgba(15,23,42,0.45)', border:'1px solid rgba(148,163,184,0.12)'
                }}>
                  <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', gap:12, flexWrap:'wrap', marginBottom:10 }}>
                    <div>
                      <div style={{ fontWeight:700, color:'#c4b5fd', fontSize:13 }}>⏰ Aptitude Test Window</div>
                      <div style={{ fontSize:11.5, color:'#64748b', marginTop:2 }}>
                        Set when candidates may log in, and when tests must finish. Leave all blank for no deadlines.
                      </div>
                    </div>
                    {/* quick presets */}
                    <div style={{ display:'flex', flexWrap:'wrap', gap:6 }}>
                      {[
                        { label:'+24h', desc:'Login 1 day · Deadline 2 days',
                          fn:() => {
                            const now = new Date(); now.setSeconds(0,0);
                            const op = new Date(now); op.setMinutes(op.getMinutes()+5);
                            const cl = new Date(now); cl.setDate(cl.getDate()+1);
                            const dl = new Date(now); dl.setDate(dl.getDate()+2);
                            setForm(p=>({...p,
                              test_open_at: toLocalInput(op),
                              test_close_at: toLocalInput(cl),
                              aptitude_deadline_at: toLocalInput(dl), }))
                          }},
                        { label:'+3 days', desc:'3-day window',
                          fn:() => {
                            const now = new Date(); now.setSeconds(0,0);
                            const op = new Date(now); op.setMinutes(op.getMinutes()+5);
                            const cl = new Date(now); cl.setDate(cl.getDate()+3);
                            const dl = new Date(now); dl.setDate(dl.getDate()+4);
                            setForm(p=>({...p,
                              test_open_at: toLocalInput(op),
                              test_close_at: toLocalInput(cl),
                              aptitude_deadline_at: toLocalInput(dl), }))
                          }},
                        { label:'+1 week', desc:'7-day window',
                          fn:() => {
                            const now = new Date(); now.setSeconds(0,0);
                            const op = new Date(now); op.setMinutes(op.getMinutes()+5);
                            const cl = new Date(now); cl.setDate(cl.getDate()+7);
                            const dl = new Date(now); dl.setDate(dl.getDate()+8);
                            setForm(p=>({...p,
                              test_open_at: toLocalInput(op),
                              test_close_at: toLocalInput(cl),
                              aptitude_deadline_at: toLocalInput(dl), }))
                          }},
                        { label:'🗑️ Clear', desc:'Remove all dates',
                          fn:() => setForm(p=>({...p, test_open_at:'', test_close_at:'', aptitude_deadline_at:''})) },
                      ].map(p=>(
                        <button key={p.label} type="button" onClick={p.fn} title={p.desc} style={{
                          padding:'5px 10px', borderRadius:8, fontSize:11.5, fontWeight:700, cursor:'pointer',
                          background:p.label==='🗑️ Clear'?'rgba(239,68,68,0.1)':'rgba(168,85,247,0.1)',
                          color:p.label==='🗑️ Clear'?'#f87171':'#c4b5fd',
                          border:`1px solid ${p.label==='🗑️ Clear'?'rgba(239,68,68,0.3)':'rgba(168,85,247,0.3)'}`,
                          fontFamily:'inherit',
                        }}>{p.label}</button>
                      ))}
                    </div>
                  </div>
                  <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:12 }}>
                    <div style={FLD}>
                      <label style={LBL}>🕒 Window opens at</label>
                      <input type="datetime-local" value={form.test_open_at}
                        onChange={e=>setForm(p=>({...p, test_open_at:e.target.value}))}
                        style={INP} />
                      <div style={{ fontSize:10.5, color:'#475569', marginTop:3 }}>Date &amp; time — Earliest login allowed</div>
                    </div>
                    <div style={FLD}>
                      <label style={LBL}>⏰ Last login at</label>
                      <input type="datetime-local" value={form.test_close_at}
                        onChange={e=>setForm(p=>({...p, test_close_at:e.target.value}))}
                        style={INP} />
                      <div style={{ fontSize:10.5, color:'#475569', marginTop:3 }}>Date &amp; time — After this, START is disabled</div>
                    </div>
                    <div style={FLD}>
                      <label style={LBL}>🏁 Must complete by</label>
                      <input type="datetime-local" value={form.aptitude_deadline_at}
                        onChange={e=>setForm(p=>({...p, aptitude_deadline_at:e.target.value}))}
                        style={INP} />
                      <div style={{ fontSize:10.5, color:'#475569', marginTop:3 }}>Date &amp; time — Hard deadline (even if started)</div>
                    </div>
                  </div>

                  {/* Duration summary */}
                  {(form.test_open_at && form.aptitude_deadline_at) && (() => {
                    const ms = new Date(form.aptitude_deadline_at) - new Date(form.test_open_at)
                    if (ms > 0) {
                      const h = Math.floor(ms/3600000); const m = Math.floor((ms%3600000)/60000)
                      const d = Math.floor(h/24); const rh = h%24
                      const dur = d > 0 ? `${d}d ${rh}h ${m}m` : `${h}h ${m}m`
                      return <div style={{ marginTop:6, fontSize:11.5, color:'#818cf8', fontWeight:600 }}>⏱ Total window duration: {dur}</div>
                    }
                    return null
                  })()}

                  {/* live validation summary */}
                  {(() => {
                    const o = form.test_open_at         ? new Date(form.test_open_at).getTime()         : null
                    const c = form.test_close_at        ? new Date(form.test_close_at).getTime()        : null
                    const d = form.aptitude_deadline_at ? new Date(form.aptitude_deadline_at).getTime() : null
                    let msg = '', tone = ''
                    if (!o && !c && !d) { msg = 'No deadlines — candidates can start & finish anytime.'; tone = 'neutral' }
                    else if (o && c && c <= o)           { msg = '❌ Last login must be AFTER window opens.'; tone = 'bad' }
                    else if (c && d && d < c)            { msg = '❌ Completion deadline must be AFTER last login.'; tone = 'bad' }
                    else if (o && d && d <= o)           { msg = '❌ Deadline must be AFTER window opens.'; tone = 'bad' }
                    else {
                      const parts = []
                      if (o) parts.push(`Opens ${fmtWindow(new Date(o))}`)
                      if (c) parts.push(`last login ${fmtWindow(new Date(c))}`)
                      if (d) parts.push(`deadline ${fmtWindow(new Date(d))}`)
                      msg = '🟢 Valid — ' + parts.join(' · ')
                      tone = 'good'
                    }
                    return (
                      <div style={{
                        marginTop:10, padding:'8px 12px', borderRadius:10, fontSize:12, fontWeight:600,
                        background: tone==='good' ? 'rgba(34,197,94,0.08)'
                                  : tone==='bad'  ? 'rgba(239,68,68,0.08)'
                                  :                 'rgba(100,116,139,0.08)',
                        color: tone==='good' ? '#4ade80'
                             : tone==='bad'  ? '#f87171'
                             :                 '#94a3b8',
                        border: `1px solid ${
                          tone==='good' ? 'rgba(34,197,94,0.25)'
                        : tone==='bad'  ? 'rgba(239,68,68,0.3)'
                        :                 '#334155'
                        }`
                      }}>{msg}</div>
                    )
                  })()}

                  <div style={{ marginTop:10, display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
                    <div style={FLD}>
                      <label style={LBL}>
                        Post-window further-shortlist cutoff
                        <span style={{ color:'#c4b5fd', fontWeight:700, marginLeft:6 }}>
                          {form.further_shortlist_cutoff}%
                        </span>
                      </label>
                      <input type="range" min={0} max={100}
                        value={Number(form.further_shortlist_cutoff)||0}
                        onChange={e=>setForm(p=>({...p, further_shortlist_cutoff:Number(e.target.value)}))}
                        style={{ accentColor:'#a855f7', width:'100%', marginTop:4 }} />
                      <div style={{ fontSize:10.5, color:'#475569', marginTop:2 }}>
                        Used by "Close window &amp; auto-apply further shortlist" in Aptitude Tab.
                      </div>
                    </div>
                    <div style={FLD}>
                      <label style={LBL}>Window status</label>
                      <div style={{ ...INP, display:'flex', alignItems:'center', justifyContent:'space-between',
                        background:'rgba(15,23,42,0.45)', cursor:'default' }}>
                        <span style={{ fontSize:12.5,
                          color:form.aptitude_window_closed?'#f87171':'#4ade80', fontWeight:700 }}>
                          {form.aptitude_window_closed ? '🔒 Window Closed' : '🟢 Window Open'}
                        </span>
                        <span style={{ fontSize:11, color:'#475569' }}>(use Aptitude Tab to close)</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* ── Coding Round Configuration ── */}
                <div style={{
                  padding:'14px 16px', borderRadius:12, marginTop:2,
                  background:'rgba(15,23,42,0.45)', border:'1px solid rgba(99,102,241,0.18)'
                }}>
                  <div style={{ display:'flex', alignItems:'center', gap:12, marginBottom:12 }}>
                    <div style={{ fontWeight:700, color:'#818cf8', fontSize:13 }}>💻 Coding Round (Codeforces)</div>
                    <div
                      onClick={() => setForm(p => ({ ...p, coding_enabled:!p.coding_enabled }))}
                      style={{
                        width:44, height:24, borderRadius:999, cursor:'pointer',
                        background: form.coding_enabled
                          ? 'linear-gradient(135deg,#4338ca,#6366f1)'
                          : 'rgba(30,41,59,0.9)',
                        border: form.coding_enabled
                          ? '1px solid rgba(99,102,241,0.6)'
                          : '1px solid #334155',
                        position:'relative', transition:'background 0.2s',
                      }}>
                      <div style={{
                        position:'absolute', top:3,
                        left: form.coding_enabled ? 22 : 3,
                        width:16, height:16, borderRadius:'50%',
                        background: form.coding_enabled ? '#fff' : '#475569',
                        transition:'left 0.2s',
                      }}/>
                    </div>
                    <span style={{ fontSize:12, color: form.coding_enabled ? '#818cf8' : '#475569' }}>
                      {form.coding_enabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </div>

                  {form.coding_enabled && (
                    <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
                      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:12 }}>
                        <div style={FLD}>
                          <label style={LBL}>Difficulty</label>
                          <select value={form.coding_difficulty||'easy'}
                            onChange={e=>setForm(p=>({...p,coding_difficulty:e.target.value}))}
                            style={INP}>
                            <option value="easy">Easy (800–1300)</option>
                            <option value="medium">Medium (1400–2000)</option>
                            <option value="hard">Hard (2100–3500)</option>
                          </select>
                        </div>
                        <div style={FLD}>
                          <label style={LBL}>Number of problems</label>
                          <select value={form.coding_problem_count||3}
                            onChange={e=>setForm(p=>({...p,coding_problem_count:Number(e.target.value)}))}
                            style={INP}>
                            {[1,2,3,4,5,6,7,8,9,10].map(n=>(
                              <option key={n} value={n}>{n} problem{n>1?'s':''}</option>
                            ))}
                          </select>
                        </div>
                        <div style={FLD}>
                          <label style={LBL}>CF Tags (optional, comma-sep)</label>
                          <input type="text" value={form.coding_tags||''}
                            onChange={e=>setForm(p=>({...p,coding_tags:e.target.value}))}
                            placeholder="e.g. dp, greedy, math"
                            style={INP}/>
                          <div style={{ fontSize:10.5, color:'#475569', marginTop:2 }}>Filter problems by Codeforces tag</div>
                        </div>
                      </div>

                      {/* Coding window date+time pickers */}
                      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
                        <div style={FLD}>
                          <label style={LBL}>🕒 Coding window opens</label>
                          <input type="datetime-local" value={form.coding_open_at||''}
                            onChange={e=>setForm(p=>({...p,coding_open_at:e.target.value}))}
                            style={INP}/>
                          <div style={{ fontSize:10.5, color:'#475569', marginTop:3 }}>Date &amp; time — When candidates can start coding</div>
                        </div>
                        <div style={FLD}>
                          <label style={LBL}>⏰ Coding window closes</label>
                          <input type="datetime-local" value={form.coding_close_at||''}
                            onChange={e=>setForm(p=>({...p,coding_close_at:e.target.value}))}
                            style={INP}/>
                          <div style={{ fontSize:10.5, color:'#475569', marginTop:3 }}>Date &amp; time — Submissions after this are not counted</div>
                        </div>
                      </div>

                      {/* Coding window presets */}
                      <div style={{ display:'flex', gap:6, flexWrap:'wrap', alignItems:'center' }}>
                        <span style={{ fontSize:11.5, color:'#64748b' }}>Quick set:</span>
                        {[
                          { label:'+24h', fn:() => { const n=new Date(); n.setSeconds(0,0); const o=new Date(n); o.setMinutes(o.getMinutes()+5); const c=new Date(n); c.setDate(c.getDate()+1); setForm(p=>({...p,coding_open_at:toLocalInput(o),coding_close_at:toLocalInput(c)})) }},
                          { label:'+3 days', fn:() => { const n=new Date(); n.setSeconds(0,0); const o=new Date(n); o.setMinutes(o.getMinutes()+5); const c=new Date(n); c.setDate(c.getDate()+3); setForm(p=>({...p,coding_open_at:toLocalInput(o),coding_close_at:toLocalInput(c)})) }},
                          { label:'+1 week', fn:() => { const n=new Date(); n.setSeconds(0,0); const o=new Date(n); o.setMinutes(o.getMinutes()+5); const c=new Date(n); c.setDate(c.getDate()+7); setForm(p=>({...p,coding_open_at:toLocalInput(o),coding_close_at:toLocalInput(c)})) }},
                          { label:'🗑️ Clear', fn:() => setForm(p=>({...p,coding_open_at:'',coding_close_at:''})) },
                        ].map(p=>(
                          <button key={p.label} type="button" onClick={p.fn} style={{
                            padding:'4px 9px', borderRadius:7, fontSize:11, fontWeight:700, cursor:'pointer',
                            background:p.label==='🗑️ Clear'?'rgba(239,68,68,0.1)':'rgba(99,102,241,0.1)',
                            color:p.label==='🗑️ Clear'?'#f87171':'#818cf8',
                            border:`1px solid ${p.label==='🗑️ Clear'?'rgba(239,68,68,0.3)':'rgba(99,102,241,0.3)'}`,
                            fontFamily:'inherit',
                          }}>{p.label}</button>
                        ))}
                      </div>

                      {/* Coding window duration */}
                      {(form.coding_open_at && form.coding_close_at) && (() => {
                        const ms = new Date(form.coding_close_at) - new Date(form.coding_open_at)
                        if (ms > 0) {
                          const h=Math.floor(ms/3600000); const m=Math.floor((ms%3600000)/60000)
                          const d=Math.floor(h/24); const rh=h%24
                          const dur = d>0 ? `${d}d ${rh}h ${m}m` : `${h}h ${m}m`
                          return <div style={{ fontSize:11.5, color:'#818cf8', fontWeight:600 }}>⏱ Coding window duration: {dur}</div>
                        }
                        return <div style={{ fontSize:11.5, color:'#f87171' }}>❌ Close time must be after open time.</div>
                      })()}
                      <div style={{ fontSize:11.5, color:'#64748b', padding:'8px 12px', borderRadius:8, background:'rgba(15,23,42,0.5)', border:'1px solid #1e293b' }}>
                        💡 After announcing aptitude shortlists, go to the <strong style={{ color:'#818cf8' }}>💻 Coding Round</strong> tab
                        and click <em>Send Invites</em> to email candidates their Codeforces problem set.
                      </div>

                      {/* ── Per-difficulty problem counts + scoring weights ── */}
                      <div style={{ padding:'14px 16px', borderRadius:12, background:'rgba(99,102,241,0.05)', border:'1px solid rgba(99,102,241,0.18)' }}>
                        <div style={{ fontSize:12, fontWeight:700, color:'#a5b4fc', letterSpacing:0.5, marginBottom:12 }}>
                          ⚖️ PROBLEM COUNTS &amp; SCORING WEIGHTS
                        </div>
                        <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:12 }}>
                          {[
                            { diff:'easy',   label:'Easy',   cntKey:'easy_count',   wtKey:'easy_weight',   color:'#4ade80' },
                            { diff:'medium', label:'Medium', cntKey:'medium_count', wtKey:'medium_weight', color:'#fde047' },
                            { diff:'hard',   label:'Hard',   cntKey:'hard_count',   wtKey:'hard_weight',   color:'#f87171' },
                          ].map(({ diff, label, cntKey, wtKey, color }) => (
                            <div key={diff} style={{ display:'flex', flexDirection:'column', gap:8,
                              padding:'12px 14px', borderRadius:10, background:'rgba(15,23,42,0.6)',
                              border:`1px solid ${color}22` }}>
                              <div style={{ fontSize:12, fontWeight:700, color }}>{label}</div>
                              <div style={FLD}>
                                <label style={{ ...LBL, fontSize:11.5 }}>Problems</label>
                                <select value={form[cntKey]??1}
                                  onChange={e=>setForm(p=>({...p,[cntKey]:Number(e.target.value)}))}
                                  style={{ ...INP, padding:'7px 10px', fontSize:13 }}>
                                  {[0,1,2,3,4,5].map(n=>(
                                    <option key={n} value={n}>{n} problem{n!==1?'s':''}</option>
                                  ))}
                                </select>
                              </div>
                              <div style={FLD}>
                                <label style={{ ...LBL, fontSize:11.5 }}>
                                  Points each{' '}
                                  <span style={{ color, fontWeight:800 }}>
                                    {form[wtKey]??(diff==='easy'?1:diff==='medium'?2:3)}
                                  </span>
                                </label>
                                <input type="range" min={0.5} max={10} step={0.5}
                                  value={form[wtKey]??(diff==='easy'?1:diff==='medium'?2:3)}
                                  onChange={e=>setForm(p=>({...p,[wtKey]:Number(e.target.value)}))}
                                  style={{ accentColor:color, width:'100%' }}/>
                              </div>
                            </div>
                          ))}
                        </div>
                        <div style={{ fontSize:11, color:'#475569', marginTop:8 }}>
                          Weighted score = (easy×{form.easy_weight||1} + medium×{form.medium_weight||2} + hard×{form.hard_weight||3}) / max × 100
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {/* ── Technical Interview Configuration ── */}
                <div style={{ padding:'14px 16px', borderRadius:12, marginTop:8,
                  background:'rgba(129,140,248,0.05)', border:'1px solid rgba(129,140,248,0.18)' }}>
                  <div style={{ display:'flex', alignItems:'center', gap:12, marginBottom:12 }}>
                    <div style={{ fontWeight:700, color:'#c4b5fd', fontSize:13 }}>🎤 Technical Interview (AI-powered)</div>
                    <div
                      onClick={() => setForm(p => ({ ...p, technical_enabled:!p.technical_enabled }))}
                      style={{ width:44, height:24, borderRadius:999, cursor:'pointer',
                        background: form.technical_enabled
                          ? 'linear-gradient(135deg,#7c3aed,#a855f7)'
                          : 'rgba(30,41,59,0.9)',
                        border: form.technical_enabled
                          ? '1px solid rgba(168,85,247,0.6)'
                          : '1px solid #334155',
                        position:'relative', transition:'background 0.2s' }}>
                      <div style={{ position:'absolute', top:3,
                        left: form.technical_enabled ? 22 : 3,
                        width:16, height:16, borderRadius:'50%',
                        background: form.technical_enabled ? '#fff' : '#475569',
                        transition:'left 0.2s' }}/>
                    </div>
                    <span style={{ fontSize:12, color: form.technical_enabled ? '#c4b5fd' : '#475569' }}>
                      {form.technical_enabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </div>

                  {form.technical_enabled && (
                    <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
                      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
                        <div style={FLD}>
                          <label style={LBL}>🕒 Interview opens</label>
                          <input type="datetime-local" value={form.technical_open_at||''}
                            onChange={e=>setForm(p=>({...p,technical_open_at:e.target.value}))}
                            style={INP}/>
                        </div>
                        <div style={FLD}>
                          <label style={LBL}>⏰ Interview closes</label>
                          <input type="datetime-local" value={form.technical_close_at||''}
                            onChange={e=>setForm(p=>({...p,technical_close_at:e.target.value}))}
                            style={INP}/>
                        </div>
                      </div>
                      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
                        <div style={FLD}>
                          <label style={LBL}>
                            Questions per interview
                            <strong style={{ color:'#c4b5fd', marginLeft:6 }}>{form.technical_q_count||10}</strong>
                          </label>
                          <input type="range" min={5} max={20} value={form.technical_q_count||10}
                            onChange={e=>setForm(p=>({...p,technical_q_count:Number(e.target.value)}))}
                            style={{ accentColor:'#a855f7', width:'100%', marginTop:6 }}/>
                          <div style={{ display:'flex', justifyContent:'space-between', fontSize:10.5, color:'#475569' }}>
                            <span>5 (quick)</span><span>20 (thorough)</span>
                          </div>
                        </div>
                        <div style={FLD}>
                          <label style={LBL}>Topic Focus (comma-sep, optional)</label>
                          <input type="text" value={form.technical_topics||''}
                            onChange={e=>setForm(p=>({...p,technical_topics:e.target.value}))}
                            placeholder="OS,DBMS,CN,SD,Python (leave blank for all)"
                            style={INP}/>
                          <div style={{ fontSize:10.5, color:'#475569', marginTop:2 }}>
                            Available: OS, DBMS, CN, SD, Java, C, Python, C++, SQL
                          </div>
                        </div>
                      </div>
                      <div style={{ fontSize:11.5, color:'#64748b', padding:'8px 12px', borderRadius:8, background:'rgba(15,23,42,0.5)', border:'1px solid #1e293b' }}>
                        🎤 After the coding round, go to the <strong style={{ color:'#c4b5fd' }}>🎤 Technical Interview</strong> tab
                        and click <em>Send Invites</em>. Qwen AI generates unique questions per candidate.
                      </div>
                    </div>
                  )}
                </div>

                {/* ── HR Interview ── */}
                <div style={{ padding:'14px 16px', borderRadius:12, marginTop:8,
                  background:'rgba(251,191,36,0.05)', border:'1px solid rgba(251,191,36,0.18)' }}>
                  <div style={{ display:'flex', alignItems:'center', gap:12, marginBottom:12 }}>
                    <div style={{ fontWeight:700, color:'#fde047', fontSize:13 }}>🧑‍💼 HR Interview (AI-powered, Speech-to-Text)</div>
                    <div
                      onClick={() => setForm(p => ({ ...p, hr_enabled:!p.hr_enabled }))}
                      style={{ width:44, height:24, borderRadius:999, cursor:'pointer',
                        background: form.hr_enabled
                          ? 'linear-gradient(135deg,#b45309,#d97706)'
                          : 'rgba(30,41,59,0.9)',
                        border: form.hr_enabled
                          ? '1px solid rgba(245,158,11,0.6)'
                          : '1px solid #334155',
                        position:'relative', transition:'background 0.2s' }}>
                      <div style={{ position:'absolute', top:3,
                        left: form.hr_enabled ? 22 : 3,
                        width:16, height:16, borderRadius:'50%',
                        background: form.hr_enabled ? '#fff' : '#475569',
                        transition:'left 0.2s' }}/>
                    </div>
                    <span style={{ fontSize:12, color: form.hr_enabled ? '#fde047' : '#475569' }}>
                      {form.hr_enabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </div>

                  {form.hr_enabled && (
                    <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
                      <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:12 }}>
                        <div style={FLD}>
                          <label style={LBL}>🕒 Interview opens</label>
                          <input type="datetime-local" value={form.hr_open_at||''}
                            onChange={e=>setForm(p=>({...p,hr_open_at:e.target.value}))}
                            style={INP}/>
                        </div>
                        <div style={FLD}>
                          <label style={LBL}>⏰ Interview closes</label>
                          <input type="datetime-local" value={form.hr_close_at||''}
                            onChange={e=>setForm(p=>({...p,hr_close_at:e.target.value}))}
                            style={INP}/>
                        </div>
                      </div>
                      <div style={FLD}>
                        <label style={LBL}>
                          Questions per interview
                          <strong style={{ color:'#fde047', marginLeft:6 }}>{form.hr_q_count||8}</strong>
                        </label>
                        <input type="range" min={4} max={15} value={form.hr_q_count||8}
                          onChange={e=>setForm(p=>({...p,hr_q_count:Number(e.target.value)}))}
                          style={{ accentColor:'#d97706', width:'100%', marginTop:6 }}/>
                        <div style={{ display:'flex', justifyContent:'space-between', fontSize:10.5, color:'#475569' }}>
                          <span>4 (quick)</span><span>15 (thorough)</span>
                        </div>
                      </div>
                      <div style={{ fontSize:11.5, color:'#64748b', padding:'8px 12px', borderRadius:8, background:'rgba(15,23,42,0.5)', border:'1px solid #1e293b' }}>
                        🧑‍💼 After the technical interview round, go to the <strong style={{ color:'#fde047' }}>🧑‍💼 HR Interview</strong> tab
                        and click <em>Send Invites</em>. Qwen AI generates unique questions covering logical, behavioral, situational, and self-introduction types. Candidates answer via <strong>speech-to-text</strong>.
                      </div>
                    </div>
                  )}
                </div>

              </div>
            )}
          </div>

          {saveMsg && <div style={SUCCESS}>{saveMsg}</div>}
          {saveErr && <div style={ERR}>⚠️ {saveErr}</div>}

          <div style={{ display:'flex', gap:10 }}>
            <button type="submit" disabled={saving} style={saving ? BTN_DIS : BTN_PRI}>
              {saving ? <><span className="spinner" style={SPIN}/> Saving…</> : (editing ? '💾 Save Changes' : '🚀 Publish Job Opening')}
            </button>
            {editing && (
              <button type="button" onClick={startCreate} style={BTN_SEC}>Cancel</button>
            )}
          </div>
        </form>
      </section>

      {/* ── Existing jobs list ── */}
      <section style={CARD}>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:18, gap:12, flexWrap:'wrap' }}>
          <h2 style={{ fontSize:18, fontWeight:700, color:'#f8fafc', margin:0 }}>
            All Job Openings
            <span style={{ marginLeft:10, fontSize:13, fontWeight:500, color:'#64748b' }}>
              ({jobs.length})
            </span>
          </h2>
        </div>

        {loading && (
          <div style={{ textAlign:'center', padding:'40px', color:'#64748b' }}>
            <div className="spinner" style={{ width:32, height:32, border:'3px solid rgba(148,163,184,0.2)',
              borderTopColor:'#818cf8', borderRadius:'50%', animation:'spin 0.9s linear infinite',
              display:'inline-block' }} />
          </div>
        )}

        {!loading && err && <div style={ERR}>{err}</div>}

        {!loading && !err && jobs.length === 0 && (
          <div style={{ textAlign:'center', padding:'40px', color:'#475569' }}>
            <div style={{ fontSize:40, marginBottom:10, opacity:0.4 }}>🗂️</div>
            No job openings yet — create your first one above.
          </div>
        )}

        {!loading && !err && jobs.length > 0 && (
          <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
            {jobs.map(j => (
              <div key={j.id} style={{
                display:'flex', alignItems:'flex-start', gap:16,
                padding:'16px 18px', borderRadius:14,
                background: j.is_open ? 'rgba(34,197,94,0.04)' : 'rgba(15,23,42,0.4)',
                border:`1px solid ${j.is_open ? 'rgba(34,197,94,0.2)' : '#1e293b'}`,
                flexWrap:'wrap',
              }}>
                {/* status dot */}
                <div style={{ marginTop:4, flexShrink:0 }}>
                  <div style={{ width:10, height:10, borderRadius:'50%',
                    background: j.is_open ? '#22c55e' : '#475569',
                    boxShadow: j.is_open ? '0 0 8px #22c55e88' : 'none' }} />
                </div>

                {/* info */}
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ fontWeight:700, color:'#f8fafc', fontSize:15 }}>{j.title}</div>

                  {/* meta row */}
                  <div style={{ display:'flex', gap:12, marginTop:4, flexWrap:'wrap', alignItems:'center' }}>
                    {j.department && <span style={{ fontSize:12, color:'#94a3b8' }}>🏢 {j.department}</span>}
                    {j.location   && <span style={{ fontSize:12, color:'#94a3b8' }}>📍 {j.location}</span>}
                    <span style={{ fontSize:12, color:'#64748b' }}>
                      Threshold: <strong style={{ color:'#818cf8' }}>{j.threshold}%</strong>
                    </span>
                    <span style={{ fontSize:12, color:'#64748b' }}>Created {fmt(j.created_at)}</span>
                    {j.aptitude_enabled && j.test_close_at && (
                      <span title={`Open: ${fmt(j.test_open_at)} · Close: ${fmt(j.test_close_at)} · Deadline: ${fmt(j.aptitude_deadline_at)}`}
                        style={{
                          fontSize:11.5, fontWeight:700, cursor:'help',
                          padding:'2px 9px', borderRadius:999,
                          background:j.aptitude_window_closed
                            ? 'rgba(239,68,68,0.12)' : 'rgba(245,158,11,0.1)',
                          color: j.aptitude_window_closed ? '#f87171' : '#fbbf24',
                          border:`1px solid ${j.aptitude_window_closed ? 'rgba(239,68,68,0.3)' : 'rgba(245,158,11,0.3)'}`,
                        }}>
                        {j.aptitude_window_closed ? '🔒 Window Closed' : '⏰ Window Set'}
                      </span>
                    )}
                  </div>

                  {/* ── applicant / shortlist stat badges ── */}
                  <div style={{ display:'flex', gap:8, marginTop:10, flexWrap:'wrap' }}>
                    {/* total applicants */}
                    <div style={{
                      display:'flex', alignItems:'center', gap:6,
                      padding:'5px 12px', borderRadius:10,
                      background:'rgba(99,102,241,0.1)', border:'1px solid rgba(99,102,241,0.25)',
                    }}>
                      <span style={{ fontSize:14 }}>👥</span>
                      <div>
                        <div style={{ fontSize:17, fontWeight:800, color:'#a5b4fc', lineHeight:1 }}>
                          {j.applicants ?? 0}
                        </div>
                        <div style={{ fontSize:10.5, color:'#64748b', marginTop:1 }}>Applied</div>
                      </div>
                    </div>

                    {/* pending */}
                    <div style={{
                      display:'flex', alignItems:'center', gap:6,
                      padding:'5px 12px', borderRadius:10,
                      background:'rgba(234,179,8,0.08)', border:'1px solid rgba(234,179,8,0.25)',
                    }}>
                      <span style={{ fontSize:14 }}>⏳</span>
                      <div>
                        <div style={{ fontSize:17, fontWeight:800, color:'#fde047', lineHeight:1 }}>
                          {j.pending ?? 0}
                        </div>
                        <div style={{ fontSize:10.5, color:'#64748b', marginTop:1 }}>Pending</div>
                      </div>
                    </div>

                    {/* shortlisted */}
                    <div style={{
                      display:'flex', alignItems:'center', gap:6,
                      padding:'5px 12px', borderRadius:10,
                      background:'rgba(34,197,94,0.08)', border:'1px solid rgba(34,197,94,0.25)',
                    }}>
                      <span style={{ fontSize:14 }}>✅</span>
                      <div>
                        <div style={{ fontSize:17, fontWeight:800, color:'#4ade80', lineHeight:1 }}>
                          {j.shortlisted ?? 0}
                        </div>
                        <div style={{ fontSize:10.5, color:'#64748b', marginTop:1 }}>Shortlisted</div>
                      </div>
                    </div>

                    {/* further shortlisted (count from backend / predictions) */}
                    {((j.further_shortlisted ?? 0) > 0 || (j.shortlisted ?? 0) > 0) && (
                      <div style={{
                        display:'flex', alignItems:'center', gap:6,
                        padding:'5px 12px', borderRadius:10,
                        background:'rgba(168,85,247,0.1)', border:'1px solid rgba(168,85,247,0.3)',
                      }}>
                        <span style={{ fontSize:14 }}>🎯</span>
                        <div>
                          <div style={{ fontSize:17, fontWeight:800, color:'#c4b5fd', lineHeight:1 }}>
                            {j.further_shortlisted ?? 0}
                          </div>
                          <div style={{ fontSize:10.5, color:'#64748b', marginTop:1 }}>Further SL</div>
                        </div>
                      </div>
                    )}

                    {/* rejected */}
                    <div style={{
                      display:'flex', alignItems:'center', gap:6,
                      padding:'5px 12px', borderRadius:10,
                      background:'rgba(239,68,68,0.08)', border:'1px solid rgba(239,68,68,0.25)',
                    }}>
                      <span style={{ fontSize:14 }}>❌</span>
                      <div>
                        <div style={{ fontSize:17, fontWeight:800, color:'#f87171', lineHeight:1 }}>
                          {j.rejected ?? 0}
                        </div>
                        <div style={{ fontSize:10.5, color:'#64748b', marginTop:1 }}>Rejected</div>
                      </div>
                    </div>

                    {/* shortlist rate — only show when there are applicants */}
                    {(j.applicants ?? 0) > 0 && (
                      <div style={{
                        display:'flex', alignItems:'center', gap:6,
                        padding:'5px 12px', borderRadius:10,
                        background:'rgba(14,165,233,0.08)', border:'1px solid rgba(14,165,233,0.25)',
                      }}>
                        <span style={{ fontSize:14 }}>📊</span>
                        <div>
                          <div style={{ fontSize:17, fontWeight:800, color:'#38bdf8', lineHeight:1 }}>
                            {Math.round(((j.shortlisted ?? 0) / j.applicants) * 100)}%
                          </div>
                          <div style={{ fontSize:10.5, color:'#64748b', marginTop:1 }}>Rate</div>
                        </div>
                      </div>
                    )}
                  </div>

                  <p style={{ fontSize:12.5, color:'#64748b', marginTop:10, lineHeight:1.5,
                    overflow:'hidden', display:'-webkit-box', WebkitLineClamp:2,
                    WebkitBoxOrient:'vertical' }}>
                    {j.description}
                  </p>
                </div>

                {/* actions */}
                <div style={{ display:'flex', gap:8, flexShrink:0, flexWrap:'wrap', alignItems:'flex-start' }}>
                  <span style={{
                    padding:'3px 10px', borderRadius:999, fontSize:11.5, fontWeight:700,
                    background: j.is_open ? 'rgba(34,197,94,0.12)' : 'rgba(100,116,139,0.15)',
                    color: j.is_open ? '#4ade80' : '#94a3b8',
                    border:`1px solid ${j.is_open ? 'rgba(34,197,94,0.3)' : '#334155'}`,
                  }}>
                    {j.is_open ? '🟢 Open' : '🔴 Closed'}
                  </span>
                  {j.aptitude_enabled && (
                    <span style={{
                      padding:'3px 10px', borderRadius:999, fontSize:11.5, fontWeight:700,
                      background:'rgba(99,102,241,0.12)', color:'#a5b4fc',
                      border:'1px solid rgba(99,102,241,0.3)',
                    }}>🧠 Aptitude ON</span>
                  )}
                  <button onClick={() => startEdit(j)} style={{ ...BTN_SEC, padding:'5px 12px', fontSize:12 }}>
                    ✏️ Edit
                  </button>
                  <button onClick={() => toggleOpen(j)} style={{
                    ...BTN_SEC, padding:'5px 12px', fontSize:12,
                    color: j.is_open ? '#fbbf24' : '#4ade80',
                    borderColor: j.is_open ? 'rgba(251,191,36,0.3)' : 'rgba(74,222,128,0.3)',
                  }}>
                    {j.is_open ? '🔒 Close' : '🔓 Reopen'}
                  </button>
                  {confirmDel === j.id ? (
                    <div style={{ display:'flex', gap:6 }}>
                      <button onClick={() => setConfirmDel(null)} style={{ ...BTN_SEC, padding:'5px 10px', fontSize:12 }}>Cancel</button>
                      <button onClick={() => doDelete(j.id)} style={{ ...BTN_SEC, padding:'5px 10px', fontSize:12, color:'#f87171', borderColor:'rgba(239,68,68,0.3)' }}>
                        Confirm delete
                      </button>
                    </div>
                  ) : (
                    <button onClick={() => setConfirmDel(j.id)} style={{ ...BTN_SEC, padding:'5px 12px', fontSize:12, color:'#f87171', borderColor:'rgba(239,68,68,0.3)' }}>
                      🗑️
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

/* ════════════════════════════════════════════════════════════
   RESULTS TAB  — per-job filter + announce / reject
════════════════════════════════════════════════════════════ */
function ResultsPanel({ records, jobs, onRefresh }) {
  const [jobFilter,    setJobFilter]    = useState('all')
  const [rsFilter,     setRsFilter]     = useState('all')
  const [search,       setSearch]       = useState('')
  const [sortBy,       setSortBy]       = useState('score-desc')
  const [topN,         setTopN]         = useState(0)
  const [selected,     setSelected]     = useState(new Set())
  const [announcing,   setAnnouncing]   = useState(false)
  const [actionMsg,    setActionMsg]    = useState('')
  const [actionErr,    setActionErr]    = useState('')
  const [confirmAct,   setConfirmAct]   = useState(null)

  const filtered = useMemo(() => {
    let out = [...records]
    if (jobFilter !== 'all') out = out.filter(r => r.job_id === jobFilter)
    if (rsFilter  !== 'all') out = out.filter(r => (r.result_status||'pending') === rsFilter)
    const q = search.trim().toLowerCase()
    if (q) out = out.filter(r =>
      (r.candidate_name||'').toLowerCase().includes(q) ||
      (r.candidate_email||'').toLowerCase().includes(q) ||
      (r.job_title||'').toLowerCase().includes(q) ||
      (r.resume_filename||'').toLowerCase().includes(q))
    if (sortBy==='score-desc') out.sort((a,b)=>b.score-a.score)
    if (sortBy==='score-asc')  out.sort((a,b)=>a.score-b.score)
    if (sortBy==='aptitude-desc') out.sort((a,b)=> (b.aptitude_score ?? -1) - (a.aptitude_score ?? -1))
    if (sortBy==='aptitude-asc')  out.sort((a,b)=> (a.aptitude_score ?? Infinity) - (b.aptitude_score ?? Infinity))
    if (sortBy==='date')       out.sort((a,b)=>+new Date(b.created_at)-+new Date(a.created_at))
    if (sortBy==='name')       out.sort((a,b)=>(a.candidate_name||'').localeCompare(b.candidate_name||''))
    if (topN>0) out = out.slice(0,topN)
    return out
  }, [records, jobFilter, rsFilter, search, sortBy, topN])

  const pendingRows = useMemo(() => filtered.filter(r=>(r.result_status||'pending')==='pending'), [filtered])
  const pendingTotal = records.filter(r=>(r.result_status||'pending')==='pending').length

  function toggleOne(id) { setSelected(p=>{ const n=new Set(p); n.has(id)?n.delete(id):n.add(id); return n }) }
  function selectAll()  { setSelected(new Set(filtered.map(r=>r.id))) }
  function clearSel()   { setSelected(new Set()) }

  function autoTop(n) {
    const ids = [...pendingRows].sort((a,b)=>b.score-a.score).slice(0,n).map(r=>r.id)
    setSelected(new Set(ids))
    setActionMsg(`Auto-selected top ${ids.length} pending application${ids.length===1?'':'s'} by ATS score.`)
    setActionErr('')
  }

  /* ── Export helpers for shortlisted candidates ── */
  function _shortlistRows() {
    const rows = jobFilter !== 'all'
      ? records.filter(r => r.job_id === jobFilter && r.result_status === 'shortlisted')
      : records.filter(r => r.result_status === 'shortlisted')
    return rows.sort((a,b) => b.score - a.score)
  }

  function exportShortlistCSV() {
    const rows = _shortlistRows()
    if (!rows.length) { alert('No shortlisted candidates to export.'); return }
    const jobName = jobs.find(j=>j.id===jobFilter)?.title || 'all-jobs'
    const headers = ['#','Candidate Name','Email','Position','ATS Score (%)','Status','Applied Date']
    const lines   = [headers.join(',')]
    rows.forEach((r,i) => {
      const jName = jobs.find(j=>j.id===r.job_id)?.title || ''
      lines.push([
        i+1,
        `"${(r.candidate_name||'').replace(/"/g,'""')}"`,
        `"${(r.candidate_email||'').replace(/"/g,'""')}"`,
        `"${jName.replace(/"/g,'""')}"`,
        r.score != null ? r.score.toFixed(1) : '',
        r.result_status || 'pending',
        r.announced_at || r.created_at || '',
      ].join(','))
    })
    const blob = new Blob([lines.join('\n')], { type:'text/csv;charset=utf-8;' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href = url; a.download = `hira-shortlisted-${jobName.replace(/\s+/g,'-').toLowerCase()}.csv`
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url)
  }

  function exportShortlistExcel() {
    const rows = _shortlistRows()
    if (!rows.length) { alert('No shortlisted candidates to export.'); return }
    const jobName = jobs.find(j=>j.id===jobFilter)?.title || 'all-jobs'
    const esc = v => String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
    const headers = ['#','Candidate Name','Email','Position','ATS Score (%)','Status','Applied Date']
    const headerRow = headers.map(h=>`<Cell ss:StyleID="H"><Data ss:Type="String">${esc(h)}</Data></Cell>`).join('')
    const dataRows  = rows.map((r,i) => {
      const jName = jobs.find(j=>j.id===r.job_id)?.title || ''
      const cells = [
        `<Cell><Data ss:Type="Number">${i+1}</Data></Cell>`,
        `<Cell><Data ss:Type="String">${esc(r.candidate_name)}</Data></Cell>`,
        `<Cell><Data ss:Type="String">${esc(r.candidate_email)}</Data></Cell>`,
        `<Cell><Data ss:Type="String">${esc(jName)}</Data></Cell>`,
        r.score!=null ? `<Cell><Data ss:Type="Number">${r.score.toFixed(1)}</Data></Cell>` : `<Cell><Data ss:Type="String">—</Data></Cell>`,
        `<Cell><Data ss:Type="String">${esc(r.result_status||'pending')}</Data></Cell>`,
        `<Cell><Data ss:Type="String">${esc(r.announced_at||r.created_at||'')}</Data></Cell>`,
      ]
      return `<Row>${cells.join('')}</Row>`
    })
    const xml = `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles><Style ss:ID="H"><Font ss:Bold="1"/><Font ss:Color="#f8fafc" ss:Bold="1"/></Style></Styles>
  <Worksheet ss:Name="Shortlisted Candidates">
    <Table><Row>${headerRow}</Row>${dataRows.join('')}</Table>
  </Worksheet>
</Workbook>`
    const blob = new Blob([xml], { type:'application/vnd.ms-excel;charset=utf-8;' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href = url; a.download = `hira-shortlisted-${jobName.replace(/\s+/g,'-').toLowerCase()}.xls`
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url)
  }

  function exportShortlistPDF() {
    const rows = _shortlistRows()
    if (!rows.length) { alert('No shortlisted candidates to export.'); return }
    const jobName = jobs.find(j=>j.id===jobFilter)?.title || 'All Positions'
    const rowsHtml = rows.map((r,i) => {
      const jName = jobs.find(j=>j.id===r.job_id)?.title || ''
      return `<tr>
        <td>${i+1}</td>
        <td>${r.candidate_name||'(unnamed)'}</td>
        <td>${r.candidate_email||'—'}</td>
        <td>${jName}</td>
        <td>${r.score!=null?r.score.toFixed(1)+'%':'—'}</td>
        <td>${r.announced_at||r.created_at||'—'}</td>
      </tr>`
    }).join('')
    const win = window.open('', '_blank')
    win.document.write(`<!DOCTYPE html><html><head><title>HIRA Shortlist — ${jobName}</title>
<style>
  body{font-family:sans-serif;padding:32px;color:#111}
  h1{font-size:22px;margin-bottom:4px}p{color:#666;font-size:13px;margin-bottom:20px}
  table{width:100%;border-collapse:collapse;font-size:13px}
  th{background:#1e293b;color:#f8fafc;padding:9px 12px;text-align:left;font-weight:700}
  td{padding:8px 12px;border-bottom:1px solid #e2e8f0}
  tr:nth-child(even) td{background:#f8fafc}
  @media print{body{padding:0}}
</style></head><body>
<h1>HIRA ATS — Shortlisted Candidates</h1>
<p>Position: <strong>${jobName}</strong> &nbsp;·&nbsp; Total: <strong>${rows.length}</strong> &nbsp;·&nbsp; Generated: ${new Date().toLocaleString()}</p>
<table><thead><tr><th>#</th><th>Name</th><th>Email</th><th>Position</th><th>ATS Score</th><th>Shortlisted At</th></tr></thead>
<tbody>${rowsHtml}</tbody></table>
<script>window.onload=()=>{window.print()}<\/script></body></html>`)
    win.document.close()
  }

  async function runAction(action) {
    if (!selected.size) { setActionErr('No applications selected.'); return }
    setAnnouncing(true); setActionMsg(''); setActionErr(''); setConfirmAct(null)
    try {
      const res  = await fetch('/admin/announce', { method:'POST', credentials:'include',
        headers:{'Content-Type':'application/json'}, body:JSON.stringify({ ids:[...selected], action }) })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error||'Action failed')
      const verb = action==='shortlist' ? 'shortlisted'
                 : action==='further_shortlist' ? 'further shortlisted'
                 : 'rejected'
      setActionMsg(`✅ ${data.updated} application${data.updated===1?'':'s'} ${verb}.`+
        ((action==='shortlist'||action==='further_shortlist')&&data.emails_sent ? ` ${data.emails_sent} email${data.emails_sent===1?'':'s'} sent.` : ''))
      clearSel(); onRefresh()
    } catch(e) { setActionErr(`⚠️ ${e.message}`) }
    finally { setAnnouncing(false) }
  }

  const shortlistedRows = useMemo(() =>
    filtered.filter(r=>(r.result_status||'pending')==='shortlisted'), [filtered])

  const someSelected = selected.size > 0
  const allSel = filtered.length>0 && filtered.every(r=>selected.has(r.id))

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:20 }}>

      {/* toolbar */}
      <section style={{ ...CARD, padding:'20px 22px' }}>
        <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:16, flexWrap:'wrap' }}>
          <div style={{ width:44, height:44, borderRadius:12, flexShrink:0,
            background:'linear-gradient(135deg,#0369a1,#0ea5e9)',
            display:'grid', placeItems:'center', fontSize:20 }}>📋</div>
          <div>
            <h2 style={{ fontSize:18, fontWeight:700, color:'#f8fafc', margin:0 }}>Results Management</h2>
            <p style={{ color:'#94a3b8', fontSize:13, marginTop:1 }}>
              Select candidates manually or by ATS score, then announce results.
              {pendingTotal>0 && (
                <span style={{ marginLeft:8, background:'rgba(234,179,8,0.15)', color:'#fde047',
                  border:'1px solid rgba(234,179,8,0.3)', borderRadius:999, padding:'2px 9px',
                  fontSize:11.5, fontWeight:700 }}>{pendingTotal} pending</span>
              )}
            </p>
          </div>
        </div>

        {/* auto-select block — ATS only */}
        <div style={{ padding:'13px 15px', borderRadius:12, marginBottom:16,
          background:'rgba(99,102,241,0.06)', border:'1px solid rgba(99,102,241,0.18)' }}>
          <div style={{ fontSize:12, fontWeight:700, color:'#a5b4fc', marginBottom:8, letterSpacing:0.5 }}>
            ⚡ AUTO-SELECT BY ATS SCORE (pending only)
          </div>
          <div style={{ display:'flex', gap:8, flexWrap:'wrap', alignItems:'center' }}>
            {[5,10,15,20].map(n=>(
              <button key={n} onClick={()=>autoTop(n)} style={BTN_AUTO}>Top {n}</button>
            ))}
            <span style={{ fontSize:12.5, color:'#64748b' }}>or top</span>
            <input type="number" min={1} max={999} placeholder="N"
              style={{ ...INP, width:60, padding:'6px 8px', fontSize:13 }}
              onKeyDown={e=>{ if(e.key==='Enter'){ const v=parseInt(e.target.value); if(v>0) autoTop(v); e.target.value='' }}} />
            <span style={{ fontSize:11.5, color:'#475569' }}>↵</span>
          </div>
        </div>

        {/* action buttons */}
        <div style={{ display:'flex', gap:10, flexWrap:'wrap', alignItems:'center' }}>
          <div style={{ fontSize:13, color:'#64748b', marginRight:4 }}>
            {selected.size>0 ? <strong style={{ color:'#e2e8f0' }}>{selected.size}</strong> : 'No'} selected
          </div>

          {confirmAct?.action==='shortlist' ? (
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={()=>setConfirmAct(null)} style={BTN_SEC}>Cancel</button>
              <button onClick={()=>runAction('shortlist')} disabled={announcing} style={BTN_SHORTLIST}>
                {announcing ? <><span className="spinner" style={SPIN}/> Sending…</> : `✅ Confirm — Shortlist ${selected.size}`}
              </button>
            </div>
          ) : (
            <button onClick={()=>{ if(!selected.size){setActionErr('Select at least one.'); return} setConfirmAct({action:'shortlist'}) }}
              disabled={announcing} style={someSelected?BTN_SHORTLIST:BTN_DIS}>
              ✅ Announce Shortlist
            </button>
          )}

          {confirmAct?.action==='reject' ? (
            <div style={{ display:'flex', gap:8 }}>
              <button onClick={()=>setConfirmAct(null)} style={BTN_SEC}>Cancel</button>
              <button onClick={()=>runAction('reject')} disabled={announcing} style={BTN_REJECT}>
                {announcing ? <><span className="spinner" style={SPIN}/> Sending…</> : `❌ Confirm — Reject ${selected.size}`}
              </button>
            </div>
          ) : (
            <button onClick={()=>{ if(!selected.size){setActionErr('Select at least one.'); return} setConfirmAct({action:'reject'}) }}
              disabled={announcing} style={someSelected?BTN_REJECT:BTN_DIS}>
              ❌ Reject Selected
            </button>
          )}

          <div style={{ flex:1 }}/>
          <button onClick={selectAll}  style={BTN_SEC}>Select All</button>
          <button onClick={clearSel}   style={BTN_SEC}>Clear</button>

          {/* ── Export shortlisted ── */}
          <div style={{ display:'flex', flexDirection:'column', gap:4 }}>
            <div style={{ fontSize:10.5, color:'#64748b', textAlign:'center', letterSpacing:0.5 }}>EXPORT SHORTLISTED</div>
            <div style={{ display:'flex', gap:6 }}>
              <button onClick={exportShortlistCSV}
                style={{ ...BTN_BASE, padding:'7px 12px', fontSize:12.5,
                  background:'rgba(34,197,94,0.1)', color:'#4ade80', border:'1px solid rgba(34,197,94,0.3)' }}>
                📄 CSV
              </button>
              <button onClick={exportShortlistExcel}
                style={{ ...BTN_BASE, padding:'7px 12px', fontSize:12.5,
                  background:'rgba(14,165,233,0.1)', color:'#38bdf8', border:'1px solid rgba(14,165,233,0.3)' }}>
                📊 Excel
              </button>
              <button onClick={exportShortlistPDF}
                style={{ ...BTN_BASE, padding:'7px 12px', fontSize:12.5,
                  background:'rgba(239,68,68,0.1)', color:'#f87171', border:'1px solid rgba(239,68,68,0.25)' }}>
                🖨️ PDF
              </button>
            </div>
          </div>
        </div>

        {actionMsg && <div style={{ ...SUCCESS, marginTop:14 }}>{actionMsg}</div>}
        {actionErr && <div style={{ ...ERR,     marginTop:14 }}>{actionErr}</div>}
      </section>

      {/* filters row */}
      <div style={{ display:'flex', gap:10, flexWrap:'wrap', alignItems:'center' }}>
        {/* job filter */}
        <select value={jobFilter} onChange={e=>{ setJobFilter(e.target.value); clearSel() }} style={INP}>
          <option value="all">All positions ({records.length})</option>
          {jobs.map(j=>{
            const total = records.filter(r=>r.job_id===j.id).length
            const short = records.filter(r=>r.job_id===j.id && r.result_status==='shortlisted').length
            const pend  = records.filter(r=>r.job_id===j.id && (r.result_status||'pending')==='pending').length
            return (
              <option key={j.id} value={j.id}>
                {j.is_open ? '🟢' : '🔴'} {j.title}  —  {total} applied · {short} shortlisted · {pend} pending
              </option>
            )
          })}
        </select>

        <select value={rsFilter} onChange={e=>{ setRsFilter(e.target.value); clearSel() }} style={INP}>
          <option value="all">All statuses</option>
          <option value="pending">Pending</option>
          <option value="shortlisted">Shortlisted</option>
          <option value="further_shortlisted">Further Shortlisted</option>
          <option value="rejected">Rejected</option>
        </select>

        <div style={{ position:'relative', flex:'1 1 200px' }}>
          <span style={{ position:'absolute', left:10, top:'50%', transform:'translateY(-50%)', color:'#64748b', fontSize:13 }}>🔍</span>
          <input value={search} onChange={e=>setSearch(e.target.value)}
            placeholder="Search name / email / role…"
            style={{ ...INP, paddingLeft:32 }} />
        </div>

        <select value={sortBy} onChange={e=>{setSortBy(e.target.value); clearSel()}} style={INP}>
          <option value="score-desc">ATS Score ↓</option>
          <option value="score-asc">ATS Score ↑</option>
          <option value="date">Newest first</option>
          <option value="name">Name A–Z</option>
        </select>

        <div style={{ display:'flex', alignItems:'center', gap:8 }}>
          <span style={{ fontSize:13, color:'#64748b', whiteSpace:'nowrap' }}>Show top:</span>
          <select value={topN} onChange={e=>{ setTopN(Number(e.target.value)); clearSel() }} style={{ ...INP, width:90 }}>
            <option value={0}>All</option>
            {[5,10,15,20,25,50].map(n=><option key={n} value={n}>Top {n}</option>)}
          </select>
        </div>

        <span style={{ fontSize:12.5, color:'#64748b', whiteSpace:'nowrap' }}>
          {filtered.length} / {records.length}
        </span>
      </div>

      {/* table */}
      <div style={{ overflowX:'auto', borderRadius:16, border:'1px solid #1e293b' }}>
        <table style={{ width:'100%', borderCollapse:'separate', borderSpacing:0, fontSize:13.5 }}>
          <thead>
            <tr style={{ background:'rgba(15,23,42,0.65)' }}>
              <th style={TH}>
                <input type="checkbox" checked={allSel}
                  onChange={e=>e.target.checked?selectAll():clearSel()}
                  style={{ accentColor:'#6366f1', width:15, height:15, cursor:'pointer' }} />
              </th>
              {['#','Candidate','Email','Position','File','ATS Score','Status','Applied','Actions'].map(h=>(
                <th key={h} style={TH}>{h.toUpperCase()}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.length===0 ? (
              <tr><td colSpan={11} style={{ padding:'60px 24px', textAlign:'center', color:'#64748b' }}>
                <div style={{ fontSize:40, marginBottom:10, opacity:0.4 }}>📭</div>
                {records.length===0 ? 'No applications yet.' : 'No records match your filters.'}
              </td></tr>
            ) : filtered.map((r,i)=>{
              const rs  = RS[r.result_status||'pending']||RS.pending
              const pct = Math.min(Math.max(r.score||0,0),100)
              const sel = selected.has(r.id)
              const isShort = (r.result_status||'pending')==='shortlisted'
              const isRej   = (r.result_status||'pending')==='rejected'
              return (
                <tr key={r.id} onClick={()=>toggleOne(r.id)}
                  style={{ borderBottom:'1px solid rgba(30,41,59,0.6)', cursor:'pointer',
                    background:sel?'rgba(99,102,241,0.1)':i%2===0?'rgba(15,23,42,0.2)':'transparent',
                    outline:sel?'1px solid rgba(99,102,241,0.4)':'none', transition:'background 0.1s' }}
                  onMouseEnter={e=>{ if(!sel) e.currentTarget.style.background='rgba(99,102,241,0.06)' }}
                  onMouseLeave={e=>{ if(!sel) e.currentTarget.style.background=i%2===0?'rgba(15,23,42,0.2)':'transparent' }}>

                  <td style={TD} onClick={e=>{e.stopPropagation();toggleOne(r.id)}}>
                    <input type="checkbox" checked={sel} onChange={()=>toggleOne(r.id)}
                      style={{ accentColor:'#6366f1', width:15, height:15, cursor:'pointer' }} />
                  </td>
                  <td style={TD}><span style={{ color:'#64748b' }}>{i+1}</span></td>
                  <td style={TD}>
                    <div style={{ fontWeight:600, color:'#e2e8f0' }}>{r.candidate_name||<span style={{ color:'#475569' }}>(unnamed)</span>}</div>
                    <div style={{ fontSize:11, color:'#475569', marginTop:1 }}>{r.id?.slice(0,8)}</div>
                  </td>
                  <td style={TD}><span style={{ color:'#94a3b8', fontSize:12 }}>{r.candidate_email||'—'}</span></td>
                  <td style={TD}>
                    <div style={{ fontWeight:500, color:'#cbd5e1', fontSize:13 }}>{r.job_title||'—'}</div>
                  </td>
                  <td style={TD}><span style={{ color:'#94a3b8', fontSize:12 }}>📄 {r.resume_filename}</span></td>
                  <td style={{ ...TD, minWidth:160 }}>
                    <div style={{ display:'flex', alignItems:'center', gap:9 }}>
                      <div style={{ flex:1, height:8, background:'#0f172a', borderRadius:999, overflow:'hidden', border:'1px solid #1e293b' }}>
                        <div style={{ width:`${pct}%`, height:'100%', borderRadius:999,
                          background:pct>=75?'linear-gradient(90deg,#22c55e,#10b981)':pct>=55?'linear-gradient(90deg,#f59e0b,#f97316)':'linear-gradient(90deg,#f97316,#ef4444)' }} />
                      </div>
                      <span style={{ fontWeight:700, fontSize:13, minWidth:44, textAlign:'right',
                        color:pct>=75?'#4ade80':pct>=55?'#fb923c':'#f87171' }}>{r.score??'—'}%</span>
                    </div>
                    <div style={{ fontSize:11, color:'#475569', marginTop:2 }}>Threshold: {r.threshold??'—'}%</div>
                  </td>
                  <td style={TD}>
                    <span style={{ display:'inline-flex', alignItems:'center', gap:5, padding:'4px 10px',
                      borderRadius:999, fontSize:11.5, fontWeight:700,
                      background:rs.bg, color:rs.text, border:`1px solid ${rs.border}` }}>{rs.label}</span>
                    {r.announced_at && <div style={{ fontSize:10.5, color:'#475569', marginTop:2 }}>{fmt(r.announced_at)}</div>}
                  </td>
                  <td style={{ ...TD, whiteSpace:'nowrap', color:'#cbd5e1', fontSize:12 }}>{fmt(r.created_at)}</td>
                  <td style={TD} onClick={e=>e.stopPropagation()}>
                    <div style={{ display:'flex', gap:5 }}>
                      {!isShort && (
                        <button title="Shortlist"
                          onClick={()=>{ setSelected(new Set([r.id])); setConfirmAct({action:'shortlist'}) }}
                          style={{ background:'rgba(34,197,94,0.1)', color:'#4ade80', border:'1px solid rgba(34,197,94,0.25)',
                            borderRadius:7, padding:'4px 9px', cursor:'pointer', fontSize:12, fontWeight:600 }}>✅</button>
                      )}
                      {!isRej && (
                        <button title="Reject"
                          onClick={()=>{ setSelected(new Set([r.id])); setConfirmAct({action:'reject'}) }}
                          style={{ background:'rgba(239,68,68,0.1)', color:'#f87171', border:'1px solid rgba(239,68,68,0.25)',
                            borderRadius:7, padding:'4px 9px', cursor:'pointer', fontSize:12, fontWeight:600 }}>❌</button>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/* ════════════════════════════════════════════════════════════
   APTITUDE TAB  — per-job MCQ aptitude session results
════════════════════════════════════════════════════════════ */
function AptitudeTab({ jobs, records, onRefreshJobs }) {
  const [jobFilter, setJobFilter] = useState('all')
  const [sessions,  setSessions]  = useState([])
  const [loading,   setLoading]   = useState(false)
  const [err,       setErr]       = useState('')
  const [detail,    setDetail]    = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [closeCutoff, setCloseCutoff] = useState(60)
  const [closeAutoApply, setCloseAutoApply] = useState(true)
  const [closing, setClosing] = useState(false)
  const [closeMsg, setCloseMsg] = useState('')
  const [closeErr, setCloseErr] = useState('')
  const [sessionSearch, setSessionSearch] = useState('')
  const [sessionSort,   setSessionSort]   = useState('score-desc')

  /* ── Further Shortlist state ── */
  const [furtherSelected, setFurtherSelected] = useState(new Set())
  const [furtherMsg, setFurtherMsg] = useState('')
  const [furtherErr, setFurtherErr] = useState('')
  const [furtherAnnouncing, setFurtherAnnouncing] = useState(false)
  const [furtherConfirm, setFurtherConfirm] = useState(false)
  const [furtherCutoff, setFurtherCutoff] = useState(60)

  /* Auto-select submitted sessions above cutoff */
  function autoSelectAboveCutoff() {
    const ids = new Set(
      sessions
        .filter(s => s.status === 'submitted' && s.score != null && s.score >= furtherCutoff)
        .map(s => s.prediction_id)
        .filter(Boolean)
    )
    setFurtherSelected(ids)
    setFurtherMsg(`Auto-selected ${ids.size} candidate${ids.size===1?'':'s'} with MCQ score ≥ ${furtherCutoff}%.`)
    setFurtherErr('')
  }

  function toggleFurther(predId) {
    if (!predId) return
    setFurtherSelected(prev => {
      const n = new Set(prev); n.has(predId) ? n.delete(predId) : n.add(predId); return n
    })
  }

  async function runFurtherShortlist() {
    if (!furtherSelected.size) { setFurtherErr('Select at least one candidate.'); return }
    setFurtherAnnouncing(true); setFurtherMsg(''); setFurtherErr(''); setFurtherConfirm(false)
    try {
      const res  = await fetch('/admin/announce', {
        method:'POST', credentials:'include',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ ids:[...furtherSelected], action:'further_shortlist' }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Action failed')
      setFurtherMsg(`✅ ${data.updated} candidate${data.updated===1?'':'s'} further shortlisted. ${data.emails_sent||0} email${data.emails_sent===1?'':'s'} sent.`)
      setFurtherSelected(new Set())
      if (onRefreshJobs) onRefreshJobs()
    } catch(e) { setFurtherErr(`⚠️ ${e.message}`) }
    finally { setFurtherAnnouncing(false) }
  }

  function loadSessions(jid) {
    setLoading(true); setErr('')
    const url = jid && jid !== 'all'
      ? `/aptitude/sessions?job_id=${jid}`
      : '/aptitude/sessions'
    fetch(url, { credentials:'include' })
      .then(r => r.ok ? r.json() : Promise.reject(`HTTP ${r.status}`))
      .then(d => setSessions(d.sessions || []))
      .catch(e => setErr(String(e)))
      .finally(() => setLoading(false))
  }

  useEffect(() => { loadSessions('all') }, [])

  function handleJobChange(jid) { setJobFilter(jid); loadSessions(jid) }

  async function handleCloseWindow() {
    if (!jobFilter || jobFilter === 'all') { setCloseErr('Select a specific job first.'); return }
    const job = jobs.find(j => j.id === jobFilter)
    if (!job) { setCloseErr('Job not found.'); return }
    if (!job.aptitude_enabled) { setCloseErr('Aptitude is not enabled for this job.'); return }

    setClosing(true); setCloseMsg(''); setCloseErr('')
    try {
      const res = await fetch(`/admin/aptitude/close-window/${jobFilter}`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cutoff_pct: Number(closeCutoff) || 0,
          auto_apply_further_shortlist: closeAutoApply,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed')
      const parts = []
      parts.push(`✅ Window closed. Submitted: ${data.submitted_sessions}, Expired: ${data.expired_sessions}`)
      if (closeAutoApply) {
        parts.push(`🎯 Further shortlisted: ${data.further_shortlisted}. Auto-rejected: ${data.auto_rejected}. Emails: ${data.emails_sent}`)
      }
      setCloseMsg(parts.join(' '))
      loadSessions(jobFilter)
      if (onRefreshJobs) onRefreshJobs()
    } catch(e) { setCloseErr(e.message || 'Close window failed') }
    finally { setClosing(false) }
  }

  async function openDetail(s) {
    if (s.status !== 'submitted') {
      setDetail({ session: s, result: null }); return
    }
    setDetailLoading(true)
    try {
      const r = await fetch(`/aptitude/${s.token}/result`, { credentials:'include' })
      const d = await r.json()
      setDetail({ session: s, result: d.result || null })
    } catch { setDetail({ session: s, result: null }) }
    finally { setDetailLoading(false) }
  }

  /* stats */
  const total     = sessions.length
  const submitted = sessions.filter(s => s.status === 'submitted').length
  const pending   = sessions.filter(s => s.status === 'pending').length
  const started   = sessions.filter(s => s.status === 'started').length
  const scores    = sessions.filter(s => s.score != null).map(s => s.score)
  const avgScore  = scores.length ? (scores.reduce((a,b)=>a+b,0)/scores.length).toFixed(1) : '—'
  const topScore  = scores.length ? Math.max(...scores).toFixed(1) : '—'

  /* ── sorted + filtered sessions list ── */
  const sortedSessions = useMemo(() => {
    let out = [...sessions]
    const q = sessionSearch.trim().toLowerCase()
    if (q) out = out.filter(s =>
      (s.candidate_name  || '').toLowerCase().includes(q) ||
      (s.candidate_email || '').toLowerCase().includes(q)
    )
    if (sessionSort === 'score-desc') out.sort((a,b) => (b.score ?? -1)   - (a.score ?? -1))
    if (sessionSort === 'score-asc')  out.sort((a,b) => (a.score ?? Infinity) - (b.score ?? Infinity))
    if (sessionSort === 'name')       out.sort((a,b) => (a.candidate_name||'').localeCompare(b.candidate_name||''))
    if (sessionSort === 'date')       out.sort((a,b) => +new Date(b.created_at) - +new Date(a.created_at))
    return out
  }, [sessions, sessionSearch, sessionSort])

  /* ── Export helpers ── */
  function exportData(filter) {
    // filter: 'all' | 'submitted' | 'above_cutoff'
    let rows = sortedSessions
    if (filter === 'submitted')    rows = rows.filter(s => s.status === 'submitted')
    if (filter === 'above_cutoff') rows = rows.filter(s => s.score != null && s.score >= closeCutoff)
    return rows
  }

  function gradeFrom(pct) {
    if (pct == null) return '—'
    if (pct >= 90) return 'Excellent'
    if (pct >= 80) return 'Very Good'
    if (pct >= 70) return 'Good'
    if (pct >= 60) return 'Average'
    return 'Needs Improvement'
  }

  function downloadCSV(filter = 'submitted') {
    const rows = exportData(filter)
    if (!rows.length) { alert('No data to export.'); return }
    const jobName = jobs.find(j => j.id === jobFilter)?.title || 'all-jobs'

    const headers = ['#','Candidate Name','Email','Position','Status','MCQ Score (%)','Grade','Submitted At','Token']
    const lines   = [headers.join(',')]
    rows.forEach((s, i) => {
      const jName = jobs.find(j => j.id === s.job_id)?.title || ''
      const pct   = s.score != null ? s.score.toFixed(1) : ''
      const row   = [
        i+1,
        `"${(s.candidate_name||'').replace(/"/g,'""')}"`,
        `"${(s.candidate_email||'').replace(/"/g,'""')}"`,
        `"${jName.replace(/"/g,'""')}"`,
        s.status,
        pct,
        gradeFrom(s.score),
        s.submitted_at || '',
        s.token,
      ]
      lines.push(row.join(','))
    })

    const blob = new Blob([lines.join('\n')], { type:'text/csv;charset=utf-8;' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href = url
    a.download = `hira-aptitude-${jobName.replace(/\s+/g,'-').toLowerCase()}-${filter}.csv`
    document.body.appendChild(a); a.click(); a.remove()
    URL.revokeObjectURL(url)
  }

  function downloadExcel(filter = 'submitted') {
    // Pure-browser XLSX using the SpreadsheetML XML format (no library needed).
    const rows = exportData(filter)
    if (!rows.length) { alert('No data to export.'); return }
    const jobName = jobs.find(j => j.id === jobFilter)?.title || 'all-jobs'

    const headers = ['#','Candidate Name','Email','Position','Status','MCQ Score (%)','Grade','Submitted At']
    const esc = v => String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')

    const headerRow = headers.map(h => `<Cell ss:StyleID="H"><Data ss:Type="String">${esc(h)}</Data></Cell>`).join('')
    const dataRows  = rows.map((s, i) => {
      const jName = jobs.find(j => j.id === s.job_id)?.title || ''
      const cells  = [
        `<Cell><Data ss:Type="Number">${i+1}</Data></Cell>`,
        `<Cell><Data ss:Type="String">${esc(s.candidate_name)}</Data></Cell>`,
        `<Cell><Data ss:Type="String">${esc(s.candidate_email)}</Data></Cell>`,
        `<Cell><Data ss:Type="String">${esc(jName)}</Data></Cell>`,
        `<Cell><Data ss:Type="String">${esc(s.status)}</Data></Cell>`,
        s.score != null
          ? `<Cell><Data ss:Type="Number">${s.score.toFixed(1)}</Data></Cell>`
          : `<Cell><Data ss:Type="String">—</Data></Cell>`,
        `<Cell><Data ss:Type="String">${esc(gradeFrom(s.score))}</Data></Cell>`,
        `<Cell><Data ss:Type="String">${esc(s.submitted_at||'')}</Data></Cell>`,
      ]
      return `<Row>${cells.join('')}</Row>`
    })

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
          xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="H"><Font ss:Bold="1"/><Interior ss:Color="#1e293b" ss:Pattern="Solid"/>
      <Font ss:Color="#f8fafc" ss:Bold="1"/></Style>
  </Styles>
  <Worksheet ss:Name="Aptitude Results">
    <Table>
      <Row>${headerRow}</Row>
      ${dataRows.join('\n      ')}
    </Table>
  </Worksheet>
</Workbook>`

    const blob = new Blob([xml], { type:'application/vnd.ms-excel;charset=utf-8;' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href = url
    a.download = `hira-aptitude-${jobName.replace(/\s+/g,'-').toLowerCase()}-${filter}.xls`
    document.body.appendChild(a); a.click(); a.remove()
    URL.revokeObjectURL(url)
  }

  const statusStyle = {
    pending:   { bg:'rgba(234,179,8,0.1)',  border:'rgba(234,179,8,0.3)',  text:'#fde047', label:'⏳ Pending'      },
    started:   { bg:'rgba(14,165,233,0.1)', border:'rgba(14,165,233,0.3)', text:'#38bdf8', label:'🔄 In Progress'  },
    submitted: { bg:'rgba(34,197,94,0.1)',  border:'rgba(34,197,94,0.3)',  text:'#4ade80', label:'✅ Submitted'    },
    expired:   { bg:'rgba(239,68,68,0.1)',  border:'rgba(239,68,68,0.3)',  text:'#f87171', label:'❌ Expired'      },
  }

  /* ── Detail panel ── */
  function DetailPanel({ session: s, result: res }) {
    if (!s) return null
    const st  = statusStyle[s.status] || statusStyle.pending
    const pct = s.score != null ? Math.min(Math.max(s.score, 0), 100) : null
    const scoreColor  = pct >= 70 ? '#4ade80' : pct >= 45 ? '#fde047' : '#f87171'
    const scoreBorder = pct >= 70 ? '#16a34a' : pct >= 45 ? '#ca8a04' : '#dc2626'
    const circ = 2 * Math.PI * 40

    return (
      <div style={{
        position:'fixed', inset:0, zIndex:200,
        background:'rgba(0,0,0,0.65)', backdropFilter:'blur(4px)',
        display:'flex', alignItems:'center', justifyContent:'center', padding:24,
      }} onClick={() => setDetail(null)}>
        <div style={{
          width:'100%', maxWidth:720, maxHeight:'90vh', overflowY:'auto',
          background:'#0f172a', border:'1px solid #1e293b', borderRadius:20,
          padding:'28px 30px', boxShadow:'0 32px 80px rgba(0,0,0,0.7)',
        }} onClick={e => e.stopPropagation()}>

          {/* header */}
          <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', marginBottom:22 }}>
            <div>
              <div style={{ fontSize:11, letterSpacing:2, color:'#818cf8', fontWeight:700, marginBottom:4 }}>
                APTITUDE RESULT
              </div>
              <h2 style={{ fontSize:20, fontWeight:800, color:'#f8fafc', margin:0 }}>
                {s.candidate_name || '(unnamed)'}
              </h2>
              <div style={{ fontSize:13, color:'#64748b', marginTop:3 }}>
                {s.candidate_email}
                {s.submitted_at && <span> · Submitted {fmt(s.submitted_at)}</span>}
              </div>
            </div>
            <button onClick={() => setDetail(null)} style={{
              background:'none', border:'none', color:'#64748b',
              fontSize:22, cursor:'pointer', lineHeight:1, padding:4,
            }}>✕</button>
          </div>

          {detailLoading ? (
            <div style={{ textAlign:'center', padding:'40px' }}>
              <div className="spinner" style={{ width:36, height:36, border:'3px solid rgba(148,163,184,0.2)',
                borderTopColor:'#818cf8', borderRadius:'50%', animation:'spin 0.9s linear infinite',
                display:'inline-block' }} />
              <div style={{ marginTop:12, color:'#64748b', fontSize:13.5 }}>Loading result…</div>
            </div>
          ) : s.status !== 'submitted' ? (
            <div style={{ textAlign:'center', padding:'40px', color:'#475569' }}>
              <div style={{ fontSize:44, marginBottom:10, opacity:0.4 }}>⏳</div>
              <div style={{ fontSize:15, color:'#64748b' }}>
                This candidate has not submitted the assessment yet.
              </div>
              <div style={{ marginTop:12 }}>
                <span style={{
                  padding:'5px 14px', borderRadius:999, fontSize:12.5, fontWeight:700,
                  background:st.bg, color:st.text, border:`1px solid ${st.border}`,
                }}>{st.label}</span>
              </div>
            </div>
          ) : (
            <div style={{ display:'flex', flexDirection:'column', gap:20 }}>

              {/* Score hero */}
              <div style={{
                display:'flex', alignItems:'center', gap:28, padding:'22px 24px',
                background:`rgba(${pct>=70?'34,197,94':pct>=45?'234,179,8':'239,68,68'},0.07)`,
                border:`1px solid ${scoreBorder}44`, borderRadius:16, flexWrap:'wrap',
              }}>
                {/* donut */}
                <div style={{ position:'relative', display:'inline-flex', flexShrink:0 }}>
                  <svg width={100} height={100} viewBox="0 0 100 100">
                    <circle cx={50} cy={50} r={40} fill="none" stroke="#1e293b" strokeWidth={9}/>
                    {pct != null && (
                      <circle cx={50} cy={50} r={40} fill="none"
                        stroke={scoreBorder} strokeWidth={9}
                        strokeDasharray={circ}
                        strokeDashoffset={circ*(1-pct/100)}
                        strokeLinecap="round" transform="rotate(-90 50 50)"
                        style={{ transition:'stroke-dashoffset 1s ease' }}
                      />
                    )}
                  </svg>
                  <div style={{ position:'absolute', inset:0, display:'flex', flexDirection:'column',
                    alignItems:'center', justifyContent:'center' }}>
                    <div style={{ fontSize:20, fontWeight:900, color:scoreColor }}>
                      {pct != null ? `${pct.toFixed(1)}%` : '—'}
                    </div>
                    <div style={{ fontSize:10, color:'#64748b' }}>Score</div>
                  </div>
                </div>

                {res ? (
                  <div style={{ display:'flex', flexDirection:'column', gap:8 }}>
                    <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
                      {[
                        ['Grade',      res.grade,               '#a5b4fc'],
                        ['Correct',   `${res.correct}/${res.total_questions}`, '#4ade80'],
                        ['Incorrect', res.incorrect,            '#f87171'],
                        ['Skipped',   res.skipped,              '#94a3b8'],
                        ['Accuracy',  `${res.accuracy}%`,       '#38bdf8'],
                      ].map(([l,v,c]) => (
                        <div key={l} style={{
                          padding:'5px 12px', borderRadius:10,
                          background:'rgba(255,255,255,0.04)', border:'1px solid #1e293b',
                          fontSize:12.5,
                        }}>
                          <span style={{ color:'#64748b' }}>{l}: </span>
                          <strong style={{ color:c }}>{v}</strong>
                        </div>
                      ))}
                    </div>
                    {/* score breakdown bars */}
                    <div style={{ display:'flex', flexDirection:'column', gap:8, marginTop:4 }}>
                      {[
                        ['Aptitude',   res.overall_aptitude_score   || 0],
                        ['Reasoning',  res.overall_reasoning_score  || 0],
                        ['Assessment', res.overall_assessment_score || 0],
                      ].map(([label, val]) => (
                        <div key={label} style={{ display:'flex', alignItems:'center', gap:10 }}>
                          <div style={{ fontSize:12, color:'#64748b', width:72, flexShrink:0 }}>{label}</div>
                          <div style={{ flex:1, height:7, background:'#0f172a', borderRadius:999, overflow:'hidden', border:'1px solid #0f172a' }}>
                            <div style={{
                              width:`${Math.min(100,val)}%`, height:'100%', borderRadius:999,
                              background:'linear-gradient(90deg,#06b6d4,#10b981)',
                              transition:'width 0.9s ease',
                            }}/>
                          </div>
                          <div style={{ fontSize:12, fontWeight:700, color:'#38bdf8', width:40, textAlign:'right', flexShrink:0 }}>
                            {val}%
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div style={{ color:'#64748b', fontSize:13.5 }}>Score recorded but detailed result unavailable.</div>
                )}
              </div>

              {res && (
                <>
                  {/* Strong / Weak */}
                  {((res.strong_topics||[]).length > 0 || (res.weak_topics||[]).length > 0) && (
                    <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:14 }}>
                      {[
                        ['💪 Strong Areas', res.strong_topics||[], 'rgba(34,197,94,0.08)', 'rgba(34,197,94,0.3)', '#4ade80'],
                        ['⚠️ Weak Areas',   res.weak_topics||[],   'rgba(239,68,68,0.08)', 'rgba(239,68,68,0.3)', '#f87171'],
                      ].map(([title, items, bg, border, color]) => (
                        <div key={title} style={{ background:'rgba(15,23,42,0.6)', border:'1px solid #1e293b', borderRadius:14, padding:'16px 18px' }}>
                          <div style={{ fontSize:12.5, fontWeight:700, color:'#94a3b8', marginBottom:10 }}>{title}</div>
                          {items.length===0
                            ? <div style={{ color:'#334155', fontSize:13 }}>—</div>
                            : items.map(t=>(
                              <div key={t} style={{
                                padding:'6px 10px', borderRadius:8, marginBottom:6,
                                background:bg, border:`1px solid ${border}`,
                                fontSize:12.5, color,
                              }}>{t}</div>
                            ))
                          }
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Topic breakdown table */}
                  {(res.topic_scores||[]).length > 0 && (
                    <div style={{ background:'rgba(15,23,42,0.6)', border:'1px solid #1e293b', borderRadius:14, overflow:'hidden' }}>
                      <div style={{ padding:'12px 16px', borderBottom:'1px solid #1e293b', fontSize:12, fontWeight:700, color:'#94a3b8', letterSpacing:1 }}>
                        TOPIC BREAKDOWN
                      </div>
                      <div style={{ overflowX:'auto' }}>
                        <table style={{ width:'100%', borderCollapse:'separate', borderSpacing:0, fontSize:12.5 }}>
                          <thead>
                            <tr style={{ background:'rgba(15,23,42,0.5)' }}>
                              {['Topic','Correct','Incorrect','Skipped','Accuracy'].map(h => (
                                <th key={h} style={{ padding:'9px 12px', textAlign:'left', color:'#64748b', fontSize:11, fontWeight:700, borderBottom:'1px solid #1e293b' }}>
                                  {h.toUpperCase()}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {res.topic_scores.map((t, i) => (
                              <tr key={t.topic} style={{ borderBottom:'1px solid rgba(30,41,59,0.6)',
                                background: i%2===0 ? 'rgba(15,23,42,0.2)' : 'transparent' }}>
                                <td style={{ padding:'9px 12px', color:'#cbd5e1', fontWeight:500 }}>{t.topic}</td>
                                <td style={{ padding:'9px 12px', color:'#4ade80', fontWeight:700 }}>{t.correct}</td>
                                <td style={{ padding:'9px 12px', color:'#f87171' }}>{t.incorrect}</td>
                                <td style={{ padding:'9px 12px', color:'#94a3b8' }}>{t.skipped}</td>
                                <td style={{ padding:'9px 12px' }}>
                                  <div style={{ display:'flex', alignItems:'center', gap:7 }}>
                                    <div style={{ flex:1, height:6, background:'#1e293b', borderRadius:999, overflow:'hidden', minWidth:50 }}>
                                      <div style={{
                                        width:`${t.accuracy}%`, height:'100%', borderRadius:999,
                                        background: t.accuracy>=70 ? '#22c55e' : t.accuracy>=45 ? '#f59e0b' : '#ef4444',
                                      }}/>
                                    </div>
                                    <span style={{
                                      fontWeight:700, fontSize:12, minWidth:38, textAlign:'right',
                                      color: t.accuracy>=70 ? '#4ade80' : t.accuracy>=45 ? '#fde047' : '#f87171',
                                    }}>{t.accuracy}%</span>
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Recommendations */}
                  {(res.recommendations||[]).length > 0 && (
                    <div style={{ background:'rgba(15,23,42,0.6)', border:'1px solid #1e293b', borderRadius:14, padding:'16px 18px' }}>
                      <div style={{ fontSize:12.5, fontWeight:700, color:'#94a3b8', marginBottom:10 }}>💡 Recommendations</div>
                      {res.recommendations.map((r,i) => (
                        <div key={i} style={{
                          padding:'9px 12px', borderRadius:9, marginBottom:7,
                          background:'rgba(99,102,241,0.07)', border:'1px solid rgba(99,102,241,0.2)',
                          fontSize:13, color:'#cbd5e1',
                        }}>{r}</div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {/* Open test link */}
              <div style={{ textAlign:'right' }}>
                <a href={`/aptitude/${s.token}`} target="_blank" rel="noreferrer" style={{
                  fontSize:13, color:'#818cf8', fontWeight:600,
                  textDecoration:'none', padding:'8px 16px',
                  border:'1px solid rgba(99,102,241,0.3)', borderRadius:9,
                  display:'inline-flex', alignItems:'center', gap:6,
                }}>📊 Open Full Report ↗</a>
              </div>
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:22 }}>

      {/* Detail drawer */}
      {detail && <DetailPanel session={detail.session} result={detail.result} />}

      {/* header */}
      <section style={CARD}>
        <div style={{ display:'flex', alignItems:'flex-start', gap:12, marginBottom:18 }}>
          <div style={{ width:44, height:44, borderRadius:12, flexShrink:0,
            background:'linear-gradient(135deg,#0369a1,#0ea5e9)',
            display:'grid', placeItems:'center', fontSize:20,
            boxShadow:'0 8px 20px rgba(14,165,233,0.3)' }}>🧠</div>
          <div>
            <h2 style={{ fontSize:19, fontWeight:700, color:'#f8fafc', margin:0 }}>Aptitude Assessment Results</h2>
            <p style={{ color:'#94a3b8', fontSize:13, marginTop:2 }}>
              MCQ aptitude scores for shortlisted candidates. Click any row to see the full breakdown.
            </p>
          </div>
          <button onClick={() => loadSessions(jobFilter)} style={{ ...BTN_SEC, marginLeft:'auto', flexShrink:0 }}>
            🔄 Refresh
          </button>
        </div>

        {/* job filter + close window controls */}
        <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
          <div style={{ display:'flex', gap:10, flexWrap:'wrap', alignItems:'center' }}>
            <select value={jobFilter} onChange={e => handleJobChange(e.target.value)} style={INP}>
              <option value="all">All positions</option>
              {jobs.filter(j => j.aptitude_enabled).map(j => (
                <option key={j.id} value={j.id}>
                  {j.title}{j.aptitude_window_closed ? ' 🔒' : ''}
                </option>
              ))}
            </select>
            {jobs.filter(j => j.aptitude_enabled).length === 0 && (
              <span style={{ fontSize:13, color:'#64748b' }}>
                ⚠️ No jobs have aptitude enabled yet — configure one in the Job Openings tab.
              </span>
            )}
          </div>

          {/* ── Close window panel ── */}
          {jobFilter !== 'all' && jobs.find(j=>j.id===jobFilter)?.aptitude_enabled && (
            <div style={{
              padding:'14px 16px', borderRadius:12,
              background: jobs.find(j=>j.id===jobFilter)?.aptitude_window_closed
                ? 'rgba(239,68,68,0.06)' : 'rgba(234,179,8,0.06)',
              border: `1px solid ${jobs.find(j=>j.id===jobFilter)?.aptitude_window_closed
                ? 'rgba(239,68,68,0.25)' : 'rgba(234,179,8,0.25)'}`,
            }}>
              <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, flexWrap:'wrap', marginBottom:10 }}>
                <div>
                  <div style={{ fontSize:12.5, fontWeight:700,
                    color: jobs.find(j=>j.id===jobFilter)?.aptitude_window_closed ? '#f87171' : '#fbbf24' }}>
                    {jobs.find(j=>j.id===jobFilter)?.aptitude_window_closed
                      ? '🔒 Test Window is CLOSED'
                      : '⏰ Close Test Window & Apply Further Shortlist'}
                  </div>
                  <div style={{ fontSize:11.5, color:'#64748b', marginTop:2 }}>
                    Closes pending sessions (expires unstarted tests) and optionally applies a cutoff threshold.
                  </div>
                </div>
              </div>

              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr auto', gap:12, alignItems:'end' }}>
                <div style={FLD}>
                  <label style={LBL}>
                    Further Shortlist Cutoff
                    <span style={{ color:'#c4b5fd', fontWeight:700, marginLeft:6 }}>{closeCutoff}%</span>
                  </label>
                  <input type="range" min={0} max={100} value={closeCutoff}
                    onChange={e=>setCloseCutoff(Number(e.target.value))}
                    style={{ accentColor:'#a855f7', width:'100%', marginTop:6 }} />
                  <div style={{ fontSize:10.5, color:'#475569', marginTop:2 }}>
                    Candidates with aptitude score ≥ this get further shortlisted; others are rejected.
                  </div>
                </div>

                <div style={FLD}>
                  <label style={LBL}>Action Mode</label>
                  <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between',
                    padding:'10px 14px', borderRadius:10,
                    background:'rgba(15,23,42,0.45)', border:'1px solid #334155' }}>
                    <div>
                      <div style={{ fontSize:13, fontWeight:600, color:closeAutoApply?'#c4b5fd':'#94a3b8' }}>
                        {closeAutoApply ? '✅ Auto apply results + send emails' : 'ℹ️ Close window only (manual review later)'}
                      </div>
                    </div>
                    <div
                      onClick={()=>setCloseAutoApply(v=>!v)}
                      style={{
                        width:44, height:24, borderRadius:999, cursor:'pointer', flexShrink:0,
                        background: closeAutoApply
                          ? 'linear-gradient(135deg,#7c3aed,#a855f7)'
                          : 'rgba(30,41,59,0.9)',
                        border: closeAutoApply
                          ? '1px solid rgba(168,85,247,0.6)'
                          : '1px solid #334155',
                        position:'relative', transition:'background 0.2s',
                      }}>
                      <div style={{
                        position:'absolute', top:3,
                        left: closeAutoApply ? 22 : 3,
                        width:16, height:16, borderRadius:'50%',
                        background: closeAutoApply ? '#fff' : '#475569',
                        transition:'left 0.2s',
                      }}/>
                    </div>
                  </div>
                </div>

                <button onClick={handleCloseWindow} disabled={closing || jobs.find(j=>j.id===jobFilter)?.aptitude_window_closed}
                  style={closing || jobs.find(j=>j.id===jobFilter)?.aptitude_window_closed ? BTN_DIS : {
                    ...BTN_BASE, background:'linear-gradient(135deg,#b45309,#d97706)', color:'#fff',
                    boxShadow:'0 6px 16px rgba(217,119,6,0.3)'
                  }}>
                  {closing ? <><span className="spinner" style={SPIN}/> Closing…</> : '🔒 Close Window'}
                </button>
              </div>

              {closeMsg && <div style={{ ...SUCCESS, marginTop:12 }}>{closeMsg}</div>}
              {closeErr && <div style={{ ...ERR, marginTop:12 }}>⚠️ {closeErr}</div>}
            </div>
          )}
        </div>
      </section>

      {/* stat cards */}
      <section style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(160px,1fr))', gap:14 }}>
        <StatCard icon="👥" label="Total Sent"    value={total}     tone="indigo" />
        <StatCard icon="✅" label="Submitted"     value={submitted} tone="emerald" />
        <StatCard icon="🔄" label="In Progress"  value={started}   tone="sky" />
        <StatCard icon="⏳" label="Not Started"  value={pending}   tone="yellow" />
        <StatCard icon="📈" label="Avg Score"    value={avgScore === '—' ? '—' : `${avgScore}%`} tone="violet" />
        <StatCard icon="🏆" label="Top Score"    value={topScore === '—' ? '—' : `${topScore}%`} tone="amber" />
      </section>

      {/* ── Per-job candidate score comparison (ATS + Aptitude) ── */}
      {jobFilter !== 'all' && records && (() => {
        const jobRecs = records.filter(r => r.job_id === jobFilter)
        const job = jobs.find(j => j.id === jobFilter)
        if (jobRecs.length === 0) return null

        const scored = jobRecs
          .filter(r => typeof r.aptitude_score === 'number')
          .sort((a,b) => (b.aptitude_score ?? -1) - (a.aptitude_score ?? -1))

        const aboveCutoff = scored.filter(r => (r.aptitude_score ?? 0) >= closeCutoff).length
        const belowCutoff = scored.filter(r => (r.aptitude_score ?? 0) < closeCutoff).length

        return (
          <section style={{ ...CARD, padding:'18px 22px' }}>
            <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', gap:14, flexWrap:'wrap', marginBottom:14 }}>
              <div>
                <h3 style={{ fontSize:16, fontWeight:700, color:'#f8fafc', margin:0 }}>
                  📊 All Candidates — {job?.title || 'Selected Job'}
                </h3>
                <p style={{ color:'#94a3b8', fontSize:12.5, marginTop:3, marginBottom:0 }}>
                  Side-by-side ATS and Aptitude scores. Current cutoff: <strong style={{ color:'#c4b5fd' }}>{closeCutoff}%</strong> — {aboveCutoff} pass / {belowCutoff} fail / {jobRecs.length - scored.length} pending test.
                </p>
              </div>
            </div>

            <div style={{ overflowX:'auto', borderRadius:14, border:'1px solid #1e293b' }}>
              <table style={{ width:'100%', borderCollapse:'separate', borderSpacing:0, fontSize:13 }}>
                <thead>
                  <tr style={{ background:'rgba(15,23,42,0.65)' }}>
                    {['#','Candidate','Email','ATS Score','Aptitude Score','Combined','Result'].map(h => (
                      <th key={h} style={{ ...TH, padding:'10px 14px' }}>{h.toUpperCase()}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {jobRecs.map((r, i) => {
                    const ats = Math.min(100, Math.max(0, r.score ?? 0))
                    const apt = typeof r.aptitude_score === 'number' ? Math.min(100, Math.max(0, r.aptitude_score)) : null
                    const combined = apt != null ? Math.round(ats * 0.4 + apt * 0.6) : null
                    const passes = apt != null && apt >= closeCutoff
                    const statusLabel =
                      r.result_status === 'further_shortlisted' ? 'further_shortlisted'
                      : r.result_status === 'shortlisted' ? 'shortlisted'
                      : r.result_status === 'rejected' ? 'rejected' : 'pending'
                    const rs = RS[statusLabel] || RS.pending
                    return (
                      <tr key={r.id} style={{ borderBottom:'1px solid rgba(30,41,59,0.6)',
                        background: i%2===0 ? 'rgba(15,23,42,0.2)' : 'transparent' }}>
                        <td style={{ ...TD, padding:'10px 14px' }}><span style={{ color:'#64748b' }}>{i+1}</span></td>
                        <td style={{ ...TD, padding:'10px 14px' }}>
                          <div style={{ fontWeight:600, color:'#e2e8f0' }}>{r.candidate_name || '(unnamed)'}</div>
                        </td>
                        <td style={{ ...TD, padding:'10px 14px' }}><span style={{ color:'#94a3b8', fontSize:12 }}>{r.candidate_email || '—'}</span></td>
                        <td style={{ ...TD, padding:'10px 14px', minWidth:140 }}>
                          <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                            <div style={{ flex:1, height:6, background:'#0f172a', borderRadius:999, overflow:'hidden', border:'1px solid #1e293b' }}>
                              <div style={{ width:`${ats}%`, height:'100%', borderRadius:999,
                                background: ats>=75 ? '#22c55e' : ats>=55 ? '#f59e0b' : '#ef4444' }} />
                            </div>
                            <span style={{ fontWeight:700, fontSize:12, minWidth:40, textAlign:'right',
                              color: ats>=75 ? '#4ade80' : ats>=55 ? '#fde047' : '#f87171' }}>{ats.toFixed(1)}%</span>
                          </div>
                        </td>
                        <td style={{ ...TD, padding:'10px 14px', minWidth:140 }}>
                          {apt != null ? (
                            <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                              <div style={{ flex:1, height:6, background:'#0f172a', borderRadius:999, overflow:'hidden', border:'1px solid #1e293b' }}>
                                <div style={{ width:`${apt}%`, height:'100%', borderRadius:999,
                                  background: passes ? 'linear-gradient(90deg,#7c3aed,#a855f7)' : apt>=45 ? 'linear-gradient(90deg,#f59e0b,#eab308)' : 'linear-gradient(90deg,#f97316,#ef4444)' }} />
                              </div>
                              <span style={{ fontWeight:700, fontSize:12, minWidth:40, textAlign:'right',
                                color: passes ? '#c4b5fd' : apt>=45 ? '#fde047' : '#f87171' }}>{apt.toFixed(1)}%</span>
                            </div>
                          ) : (
                            <span style={{ fontSize:11, color:'#64748b' }}>
                              {r.aptitude_token ? '⏳ test pending' : '— N/A'}
                            </span>
                          )}
                        </td>
                        <td style={{ ...TD, padding:'10px 14px', width:90 }}>
                          {combined != null ? (
                            <span style={{
                              fontWeight:800, fontSize:13,
                              padding:'3px 10px', borderRadius:999,
                              background: passes ? 'rgba(168,85,247,0.1)' : 'rgba(100,116,139,0.08)',
                              color: passes ? '#c4b5fd' : '#94a3b8',
                              border: `1px solid ${passes ? 'rgba(168,85,247,0.35)' : '#334155'}`,
                            }}>
                              {combined}%
                            </span>
                          ) : <span style={{ color:'#475569', fontSize:12 }}>—</span>}
                        </td>
                        <td style={{ ...TD, padding:'10px 14px' }}>
                          <span style={{ display:'inline-flex', alignItems:'center', gap:4, padding:'3px 9px',
                            borderRadius:999, fontSize:11, fontWeight:700,
                            background:rs.bg, color:rs.text, border:`1px solid ${rs.border}` }}>
                            {rs.label}
                          </span>
                          {apt != null && (
                            <div style={{ marginTop:3 }}>
                              <span style={{
                                fontSize:10.5, fontWeight:600,
                                padding:'1px 7px', borderRadius:999,
                                background: passes ? 'rgba(34,197,94,0.1)' : 'rgba(239,68,68,0.1)',
                                color: passes ? '#4ade80' : '#f87171',
                                border: `1px solid ${passes ? 'rgba(34,197,94,0.3)' : 'rgba(239,68,68,0.3)'}`,
                              }}>
                                {passes ? '✓ Above cutoff' : '✗ Below cutoff'}
                              </span>
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )
      })()}

      {/* sessions table */}
      <section style={{ ...CARD, padding:'18px 20px' }}>
        {err && <div style={{ ...ERR, marginBottom:14 }}>⚠️ {err}</div>}

        {/* ── Toolbar: search + sort + export ── */}
        <div style={{ display:'flex', gap:10, flexWrap:'wrap', alignItems:'center', marginBottom:16 }}>
          {/* Search */}
          <div style={{ position:'relative', flex:'1 1 200px' }}>
            <span style={{ position:'absolute', left:10, top:'50%', transform:'translateY(-50%)', color:'#64748b', fontSize:13 }}>🔍</span>
            <input value={sessionSearch} onChange={e => setSessionSearch(e.target.value)}
              placeholder="Search name / email…"
              style={{ ...INP, paddingLeft:32 }} />
          </div>

          {/* Sort */}
          <select value={sessionSort} onChange={e => setSessionSort(e.target.value)} style={{ ...INP, width:'auto', minWidth:180 }}>
            <option value="score-desc">Sort: Score ↓ (highest first)</option>
            <option value="score-asc">Sort: Score ↑ (lowest first)</option>
            <option value="name">Sort: Name A–Z</option>
            <option value="date">Sort: Newest first</option>
          </select>

          <div style={{ color:'#64748b', fontSize:12.5, whiteSpace:'nowrap' }}>
            {sortedSessions.length} / {sessions.length}
          </div>

          {/* Export buttons */}
          <div style={{ display:'flex', gap:6, marginLeft:'auto', flexShrink:0 }}>
            <div style={{ display:'flex', flexDirection:'column', gap:4 }}>
              <div style={{ fontSize:10.5, color:'#64748b', textAlign:'center', letterSpacing:0.5 }}>EXPORT</div>
              <div style={{ display:'flex', gap:6 }}>
                {/* CSV */}
                <div style={{ position:'relative' }} className="export-group">
                  <button
                    title="Download CSV"
                    onClick={() => {
                      const which = jobFilter !== 'all' ? 'above_cutoff' : 'submitted'
                      downloadCSV(which)
                    }}
                    style={{
                      ...BTN_BASE, padding:'7px 12px', fontSize:12.5,
                      background:'rgba(34,197,94,0.1)', color:'#4ade80',
                      border:'1px solid rgba(34,197,94,0.3)',
                    }}>
                    📄 CSV
                  </button>
                </div>
                {/* Excel */}
                <button
                  title="Download Excel (.xls)"
                  onClick={() => {
                    const which = jobFilter !== 'all' ? 'above_cutoff' : 'submitted'
                    downloadExcel(which)
                  }}
                  style={{
                    ...BTN_BASE, padding:'7px 12px', fontSize:12.5,
                    background:'rgba(14,165,233,0.1)', color:'#38bdf8',
                    border:'1px solid rgba(14,165,233,0.3)',
                  }}>
                  📊 Excel
                </button>
                {/* All data CSV */}
                <button
                  title="Download ALL sessions (CSV)"
                  onClick={() => downloadCSV('all')}
                  style={{
                    ...BTN_BASE, padding:'7px 12px', fontSize:12.5,
                    background:'rgba(100,116,139,0.1)', color:'#94a3b8',
                    border:'1px solid #334155',
                  }}>
                  All ↓
                </button>
              </div>
              <div style={{ fontSize:10, color:'#475569', textAlign:'center' }}>
                {jobFilter !== 'all' ? `≥${closeCutoff}% cutoff` : 'submitted only'}
              </div>
            </div>
          </div>
        </div>

        {/* ── Further Shortlist Panel ── */}
        <div style={{
          padding:'16px 18px', borderRadius:14, marginBottom:4,
          background:'rgba(168,85,247,0.06)', border:'1px solid rgba(168,85,247,0.22)',
        }}>
          <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', gap:14, flexWrap:'wrap', marginBottom:12 }}>
            <div>
              <div style={{ fontSize:12, fontWeight:700, color:'#c4b5fd', letterSpacing:0.5, marginBottom:3 }}>
                🎯 FURTHER SHORTLIST BY MCQ SCORE
              </div>
              <div style={{ fontSize:12.5, color:'#64748b' }}>
                Select submitted candidates above a score cutoff, then promote them to "Further Shortlisted".
              </div>
            </div>
            <div style={{ display:'flex', alignItems:'center', gap:10, flexWrap:'wrap' }}>
              <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                <label style={{ fontSize:12.5, color:'#94a3b8', whiteSpace:'nowrap' }}>
                  Cutoff: <strong style={{ color:'#c4b5fd' }}>{furtherCutoff}%</strong>
                </label>
                <input type="range" min={0} max={100} value={furtherCutoff}
                  onChange={e=>setFurtherCutoff(Number(e.target.value))}
                  style={{ accentColor:'#a855f7', width:100 }} />
              </div>
              <button onClick={autoSelectAboveCutoff}
                style={{ ...BTN_BASE, padding:'7px 14px', fontSize:12.5,
                  background:'rgba(168,85,247,0.15)', color:'#c4b5fd', border:'1px solid rgba(168,85,247,0.35)' }}>
                ⚡ Auto-Select ≥{furtherCutoff}%
              </button>
              <button onClick={()=>setFurtherSelected(new Set())}
                style={{ ...BTN_BASE, padding:'7px 12px', fontSize:12.5,
                  background:'rgba(100,116,139,0.1)', color:'#94a3b8', border:'1px solid #334155' }}>
                Clear
              </button>

              {furtherConfirm ? (
                <div style={{ display:'flex', gap:8 }}>
                  <button onClick={()=>setFurtherConfirm(false)} style={BTN_SEC}>Cancel</button>
                  <button onClick={runFurtherShortlist} disabled={furtherAnnouncing}
                    style={{ ...BTN_BASE, background:'linear-gradient(135deg,#7c3aed,#a855f7)', color:'#fff',
                      boxShadow:'0 6px 16px rgba(168,85,247,0.3)', padding:'8px 16px' }}>
                    {furtherAnnouncing
                      ? <><span className="spinner" style={SPIN}/> Sending…</>
                      : `🎯 Confirm — Further Shortlist ${furtherSelected.size}`}
                  </button>
                </div>
              ) : (
                <button
                  onClick={()=>{ if(!furtherSelected.size){setFurtherErr('Select at least one.'); return} setFurtherConfirm(true) }}
                  disabled={furtherAnnouncing}
                  style={furtherSelected.size>0 ? {
                    ...BTN_BASE, background:'linear-gradient(135deg,#7c3aed,#a855f7)', color:'#fff',
                    boxShadow:'0 6px 16px rgba(168,85,247,0.3)', padding:'8px 18px' } : BTN_DIS}>
                  🎯 Further Shortlist ({furtherSelected.size})
                </button>
              )}
            </div>
          </div>
          {furtherMsg && <div style={{ ...SUCCESS, fontSize:13 }}>{furtherMsg}</div>}
          {furtherErr && <div style={{ ...ERR, fontSize:13 }}>{furtherErr}</div>}
        </div>

        {loading ? (
          <div style={{ textAlign:'center', padding:'40px' }}>
            <div className="spinner" style={{ width:36, height:36, border:'3px solid rgba(148,163,184,0.2)',
              borderTopColor:'#818cf8', borderRadius:'50%', animation:'spin 0.9s linear infinite',
              display:'inline-block' }} />
          </div>
        ) : sessions.length === 0 ? (
          <div style={{ textAlign:'center', padding:'50px', color:'#475569' }}>
            <div style={{ fontSize:42, marginBottom:10, opacity:0.4 }}>🧠</div>
            <div style={{ fontSize:15, fontWeight:600, color:'#64748b', marginBottom:6 }}>No aptitude sessions yet</div>
            <div style={{ fontSize:13.5, color:'#475569' }}>
              Aptitude links are sent automatically when you shortlist a candidate
              for a job that has aptitude testing enabled.
            </div>
          </div>
        ) : (
          <div style={{ overflowX:'auto', borderRadius:14, border:'1px solid #1e293b' }}>
            <table style={{ width:'100%', borderCollapse:'separate', borderSpacing:0, fontSize:13.5 }}>
              <thead>
                <tr style={{ background:'rgba(15,23,42,0.65)' }}>
                  <th style={TH}>
                    <input type="checkbox"
                      checked={sortedSessions.filter(s=>s.status==='submitted'&&s.prediction_id).every(s=>furtherSelected.has(s.prediction_id)) && sortedSessions.some(s=>s.status==='submitted'&&s.prediction_id)}
                      onChange={e => {
                        const eligible = sortedSessions.filter(s=>s.status==='submitted'&&s.prediction_id).map(s=>s.prediction_id)
                        setFurtherSelected(e.target.checked ? new Set(eligible) : new Set())
                      }}
                      style={{ accentColor:'#a855f7', width:15, height:15, cursor:'pointer' }}
                    />
                  </th>
                  {['#','Candidate','Email','Position','Status','MCQ Score','Grade','Submitted','Actions'].map(h => (
                    <th key={h} style={TH}>{h.toUpperCase()}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sortedSessions.map((s, i) => {
                  const st  = statusStyle[s.status] || statusStyle.pending
                  const pct = s.score != null ? Math.min(Math.max(s.score, 0), 100) : null
                  const jobName = jobs.find(j => j.id === s.job_id)?.title || '—'
                  const grade = pct == null ? '—'
                    : pct >= 90 ? 'Excellent'
                    : pct >= 80 ? 'Very Good'
                    : pct >= 70 ? 'Good'
                    : pct >= 60 ? 'Average'
                    : 'Needs Improvement'
                  const gradeColor = pct == null ? '#475569'
                    : pct >= 80 ? '#4ade80'
                    : pct >= 60 ? '#fde047'
                    : '#f87171'
                  const isFurtherSel = s.prediction_id && furtherSelected.has(s.prediction_id)

                  return (
                    <tr key={s.id}
                      onClick={() => {
                        // Clicking the row toggles the further-shortlist checkbox
                        // for submitted sessions; for others it opens the detail panel.
                        if (s.status === 'submitted' && s.prediction_id) toggleFurther(s.prediction_id)
                        else openDetail(s)
                      }}
                      style={{
                        borderBottom:'1px solid rgba(30,41,59,0.6)',
                        background: isFurtherSel ? 'rgba(168,85,247,0.09)' : i%2===0 ? 'rgba(15,23,42,0.2)' : 'transparent',
                        cursor: 'pointer',
                        outline: isFurtherSel ? '1px solid rgba(168,85,247,0.35)' : 'none',
                      }}
                      onMouseEnter={e => (e.currentTarget.style.background = isFurtherSel ? 'rgba(168,85,247,0.12)' : 'rgba(99,102,241,0.07)')}
                      onMouseLeave={e => (e.currentTarget.style.background = isFurtherSel ? 'rgba(168,85,247,0.09)' : i%2===0 ? 'rgba(15,23,42,0.2)' : 'transparent')}
                    >

                      <td style={TD} onClick={e=>{e.stopPropagation(); toggleFurther(s.prediction_id)}}>
                        {s.status === 'submitted' && s.prediction_id ? (
                          <input type="checkbox" checked={isFurtherSel} onChange={()=>toggleFurther(s.prediction_id)}
                            style={{ accentColor:'#a855f7', width:15, height:15, cursor:'pointer' }} />
                        ) : <span style={{ color:'#334155', fontSize:11 }}>—</span>}
                      </td>
                      <td style={TD}><span style={{ color:'#64748b' }}>{i+1}</span></td>
                      <td style={TD}>
                        <div style={{ fontWeight:600, color:'#e2e8f0' }}>
                          {s.candidate_name || <span style={{ color:'#475569' }}>(unnamed)</span>}
                        </div>
                        <div style={{ fontSize:11, color:'#475569', marginTop:1 }}>{s.id.slice(0,8)}</div>
                      </td>
                      <td style={TD}><span style={{ color:'#94a3b8', fontSize:12 }}>{s.candidate_email || '—'}</span></td>
                      <td style={TD}><span style={{ color:'#cbd5e1', fontSize:13 }}>{jobName}</span></td>
                      <td style={TD}>
                        <span style={{
                          display:'inline-flex', alignItems:'center', gap:5,
                          padding:'4px 10px', borderRadius:999, fontSize:11.5, fontWeight:700,
                          background:st.bg, color:st.text, border:`1px solid ${st.border}`,
                        }}>{st.label}</span>
                      </td>
                      <td style={{ ...TD, minWidth:160 }}>
                        {pct != null ? (
                          <div style={{ display:'flex', alignItems:'center', gap:9 }}>
                            <div style={{ flex:1, height:8, background:'#0f172a', borderRadius:999,
                              overflow:'hidden', border:'1px solid #1e293b' }}>
                              <div style={{
                                width:`${pct}%`, height:'100%', borderRadius:999,
                                background: pct>=70
                                  ? 'linear-gradient(90deg,#22c55e,#10b981)'
                                  : pct>=45
                                  ? 'linear-gradient(90deg,#f59e0b,#eab308)'
                                  : 'linear-gradient(90deg,#f97316,#ef4444)',
                              }}/>
                            </div>
                            <span style={{
                              fontWeight:700, fontSize:13, minWidth:44, textAlign:'right',
                              color: pct>=70 ? '#4ade80' : pct>=45 ? '#fde047' : '#f87171',
                            }}>{pct.toFixed(1)}%</span>
                          </div>
                        ) : (
                          <span style={{ color:'#475569', fontSize:12 }}>Not submitted</span>
                        )}
                      </td>
                      <td style={TD}>
                        <span style={{ fontWeight:700, fontSize:13, color:gradeColor }}>{grade}</span>
                      </td>
                      <td style={{ ...TD, whiteSpace:'nowrap', color:'#cbd5e1', fontSize:12 }}>
                        {fmt(s.submitted_at) || <span style={{ color:'#475569' }}>—</span>}
                      </td>
                      <td style={TD} onClick={e => e.stopPropagation()}>
                        <div style={{ display:'flex', gap:6 }}>
                          <button onClick={() => openDetail(s)} style={{
                            fontSize:12, color:'#818cf8', fontWeight:600,
                            textDecoration:'none', padding:'4px 10px',
                            border:'1px solid rgba(99,102,241,0.3)',
                            borderRadius:7, whiteSpace:'nowrap',
                            background:'none', cursor:'pointer', fontFamily:'inherit',
                          }}>
                            {s.status === 'submitted' ? '📊 Details' : '🔗 Open'}
                          </button>
                          <a href={`/aptitude/${s.token}`} target="_blank" rel="noreferrer"
                            style={{
                              fontSize:12, color:'#64748b', fontWeight:600,
                              textDecoration:'none', padding:'4px 10px',
                              border:'1px solid #334155', borderRadius:7,
                              whiteSpace:'nowrap', display:'inline-block',
                            }}>↗</a>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

/* ════════════════════════════════════════════════════════════
   CODING ROUND TAB
════════════════════════════════════════════════════════════ */
function CodingRoundTab({ jobs, records }) {
  const [jobFilter,     setJobFilter]     = useState('all')
  const [sessions,      setSessions]      = useState([])
  const [loading,       setLoading]       = useState(false)
  const [sending,       setSending]       = useState(false)
  const [fetching,      setFetching]      = useState(false)
  const [sendMsg,       setSendMsg]       = useState('')
  const [sendErr,       setSendErr]       = useState('')
  const [fetchMsg,      setFetchMsg]      = useState('')
  const [fetchErr,      setFetchErr]      = useState('')
  const [sessionSearch, setSessionSearch] = useState('')
  const [sessionSort,   setSessionSort]   = useState('weighted-desc')
  // Announce / disqualify
  const [selected,       setSelected]       = useState(new Set())
  const [cutoffPct,      setCutoffPct]      = useState(50)
  const [announcing,     setAnnouncing]     = useState(false)
  const [announceMsg,    setAnnounceMsg]    = useState('')
  const [announceErr,    setAnnounceErr]    = useState('')
  const [confirmAct,     setConfirmAct]     = useState(null)  // 'shortlist' | 'disqualify'
  const [disqReason,     setDisqReason]     = useState('')
  // Disqualified sub-tab
  const [subTab,         setSubTab]         = useState('results')   // 'results' | 'disqualified'
  const [disqualified,   setDisqualified]   = useState([])
  const [disqLoading,    setDisqLoading]    = useState(false)

  const codingJobs = jobs.filter(j => j.coding_enabled)

  async function loadSessions(jid) {
    setLoading(true); setSendMsg(''); setSendErr(''); setFetchMsg(''); setFetchErr('')
    try {
      const url  = jid && jid !== 'all' ? `/admin/coding/sessions?job_id=${jid}` : '/admin/coding/sessions'
      const res  = await fetch(url, { credentials:'include' })
      const data = await res.json()
      setSessions(data.sessions || [])
    } catch { setSessions([]) }
    finally { setLoading(false) }
  }

  async function loadDisqualified(jid) {
    setDisqLoading(true)
    try {
      const url = jid && jid !== 'all'
        ? `/admin/disqualified?job_id=${jid}&stage=coding`
        : '/admin/disqualified?stage=coding'
      const res  = await fetch(url, { credentials:'include' })
      const data = await res.json()
      setDisqualified(data.disqualified || [])
    } catch { setDisqualified([]) }
    finally { setDisqLoading(false) }
  }

  function handleJobChange(v) {
    setJobFilter(v)
    loadSessions(v)
    if (subTab === 'disqualified') loadDisqualified(v)
    setSelected(new Set())
    setAnnounceMsg(''); setAnnounceErr('')
  }

  function handleSubTab(tab) {
    setSubTab(tab)
    if (tab === 'disqualified') loadDisqualified(jobFilter)
  }

  useEffect(() => { loadSessions(jobFilter) }, []) // eslint-disable-line

  async function handleSendInvites() {
    if (jobFilter === 'all' || !jobFilter) { setSendErr('Please select a specific job first.'); return }
    setSending(true); setSendMsg(''); setSendErr('')
    try {
      const res  = await fetch(`/admin/coding/send-invites/${jobFilter}`, { method:'POST', credentials:'include' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to send invites')
      setSendMsg(`✅ Invites sent! Created: ${data.created}, Emails sent: ${data.emails_sent}, Skipped (already invited): ${data.skipped}.`)
      loadSessions(jobFilter)
    } catch(e) { setSendErr(e.message) }
    finally { setSending(false) }
  }

  async function handleFetchResults() {
    if (jobFilter === 'all' || !jobFilter) { setFetchErr('Please select a specific job first.'); return }
    setFetching(true); setFetchMsg(''); setFetchErr('')
    try {
      const res  = await fetch(`/admin/coding/fetch-results/${jobFilter}`, { method:'POST', credentials:'include' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to fetch results')
      let msg = `✅ Results updated for ${data.updated} candidate${data.updated !== 1 ? 's' : ''}.`
      if (data.errors?.length) msg += ` ⚠️ Errors: ${data.errors.slice(0,3).join(', ')}`
      setFetchMsg(msg)
      loadSessions(jobFilter)
    } catch(e) { setFetchErr(e.message) }
    finally { setFetching(false) }
  }

  const sortedSessions = useMemo(() => {
    let out = [...sessions]
    const q = sessionSearch.trim().toLowerCase()
    if (q) out = out.filter(s =>
      (s.candidate_name||'').toLowerCase().includes(q) ||
      (s.candidate_email||'').toLowerCase().includes(q) ||
      (s.cf_handle||'').toLowerCase().includes(q)
    )
    if (sessionSort === 'weighted-desc') out.sort((a,b) => (b.weighted_score??b.score??-1) - (a.weighted_score??a.score??-1))
    if (sessionSort === 'weighted-asc')  out.sort((a,b) => (a.weighted_score??a.score??Infinity) - (b.weighted_score??b.score??Infinity))
    if (sessionSort === 'score-desc') out.sort((a,b) => (b.score ?? -1) - (a.score ?? -1))
    if (sessionSort === 'score-asc')  out.sort((a,b) => (a.score ?? Infinity) - (b.score ?? Infinity))
    if (sessionSort === 'name')       out.sort((a,b) => (a.candidate_name||'').localeCompare(b.candidate_name||''))
    if (sessionSort === 'date')       out.sort((a,b) => +new Date(b.created_at) - +new Date(a.created_at))
    return out
  }, [sessions, sessionSearch, sessionSort])

  function toggleSelect(id) {
    setSelected(prev => { const n=new Set(prev); n.has(id)?n.delete(id):n.add(id); return n })
  }
  function autoSelectAbove() {
    const ids = new Set(
      sessions
        .filter(s => s.status === 'results_fetched' && !s.disqualified &&
                     (s.weighted_score ?? s.score ?? 0) >= cutoffPct)
        .map(s => s.id)
    )
    setSelected(ids)
    setAnnounceMsg(`Auto-selected ${ids.size} candidate${ids.size!==1?'s':''} with weighted score ≥ ${cutoffPct}%.`)
  }

  async function runAnnounce(action) {
    if (!selected.size) { setAnnounceErr('Select at least one candidate.'); return }
    if (jobFilter === 'all') { setAnnounceErr('Select a specific job first.'); return }
    setAnnouncing(true); setAnnounceMsg(''); setAnnounceErr(''); setConfirmAct(null)
    try {
      const res = await fetch(`/admin/coding/announce/${jobFilter}`, {
        method:'POST', credentials:'include',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ ids:[...selected], action, reason: disqReason }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Announce failed')
      const verb = action === 'shortlist' ? 'shortlisted for next round' : 'disqualified'
      setAnnounceMsg(`✅ ${data.updated} candidate${data.updated!==1?'s':''} ${verb}. ${data.emails_sent} email${data.emails_sent!==1?'s':''} sent.`)
      setSelected(new Set())
      loadSessions(jobFilter)
    } catch(e) { setAnnounceErr(`⚠️ ${e.message}`) }
    finally { setAnnouncing(false) }
  }

  // Stats
  const totalInvited   = sessions.length
  const handleSet      = sessions.filter(s => s.cf_handle).length
  const resultsReady   = sessions.filter(s => s.status === 'results_fetched').length
  const disqCount      = sessions.filter(s => s.disqualified).length
  const weightedArr    = sessions.filter(s => s.weighted_score != null).map(s => s.weighted_score)
  const avgWScore      = weightedArr.length ? (weightedArr.reduce((a,b)=>a+b,0)/weightedArr.length).toFixed(1) : '—'
  const topWScore      = weightedArr.length ? Math.max(...weightedArr).toFixed(1) : '—'

  const statusStyle = {
    invited:         { bg:'rgba(234,179,8,0.1)',  border:'rgba(234,179,8,0.3)',  text:'#fde047', label:'📧 Invited'         },
    handle_set:      { bg:'rgba(14,165,233,0.1)', border:'rgba(14,165,233,0.3)', text:'#38bdf8', label:'🔗 Handle Set'      },
    results_fetched: { bg:'rgba(34,197,94,0.1)',  border:'rgba(34,197,94,0.3)',  text:'#4ade80', label:'✅ Results Fetched' },
    disqualified:    { bg:'rgba(239,68,68,0.1)',  border:'rgba(239,68,68,0.3)',  text:'#f87171', label:'🚫 Disqualified'    },
    expired:         { bg:'rgba(100,116,139,0.1)','border':'rgba(100,116,139,0.3)', text:'#94a3b8', label:'⏰ Expired'      },
  }

  function downloadCSV() {
    const rows = sortedSessions
    if (!rows.length) { alert('No data to export.'); return }
    const jobName = jobs.find(j => j.id === jobFilter)?.title || 'all-jobs'
    const headers = ['#','Candidate Name','Email','CF Handle','Easy Solved','Medium Solved','Hard Solved',
                     'Problems Solved','Total Problems','Score (%)','Weighted Score (%)','Status','Invited At']
    const lines   = [headers.join(',')]
    rows.forEach((s, i) => {
      const row = [
        i+1,
        `"${(s.candidate_name||'').replace(/"/g,'""')}"`,
        `"${(s.candidate_email||'').replace(/"/g,'""')}"`,
        s.cf_handle || '—',
        s.easy_solved   ?? 0,
        s.medium_solved ?? 0,
        s.hard_solved   ?? 0,
        s.problems_solved ?? '—',
        s.total_problems  ?? '—',
        s.score          != null ? s.score.toFixed(1)          : '—',
        s.weighted_score != null ? s.weighted_score.toFixed(1) : '—',
        s.disqualified ? 'disqualified' : s.status,
        s.email_sent_at || '',
      ]
      lines.push(row.join(','))
    })
    const blob = new Blob([lines.join('\n')], { type:'text/csv;charset=utf-8;' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href = url
    a.download = `hira-coding-${jobName.replace(/\s+/g,'-').toLowerCase()}.csv`
    document.body.appendChild(a); a.click(); a.remove()
    URL.revokeObjectURL(url)
  }

  function downloadExcel() {
    const rows = sortedSessions
    if (!rows.length) { alert('No data to export.'); return }
    const jobName = jobs.find(j => j.id === jobFilter)?.title || 'all-jobs'
    const headers = ['#','Candidate Name','Email','CF Handle','Problems Solved','Total Problems','Score (%)','Status']
    const esc = v => String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
    const headerRow = headers.map(h => `<Cell ss:StyleID="H"><Data ss:Type="String">${esc(h)}</Data></Cell>`).join('')
    const dataRows  = rows.map((s, i) => {
      const cells = [
        `<Cell><Data ss:Type="Number">${i+1}</Data></Cell>`,
        `<Cell><Data ss:Type="String">${esc(s.candidate_name)}</Data></Cell>`,
        `<Cell><Data ss:Type="String">${esc(s.candidate_email)}</Data></Cell>`,
        `<Cell><Data ss:Type="String">${esc(s.cf_handle||'')}</Data></Cell>`,
        `<Cell><Data ss:Type="${s.problems_solved!=null?'Number':'String'}">${s.problems_solved??'—'}</Data></Cell>`,
        `<Cell><Data ss:Type="${s.total_problems!=null?'Number':'String'}">${s.total_problems??'—'}</Data></Cell>`,
        s.score != null
          ? `<Cell><Data ss:Type="Number">${s.score.toFixed(1)}</Data></Cell>`
          : `<Cell><Data ss:Type="String">—</Data></Cell>`,
        `<Cell><Data ss:Type="String">${esc(s.status)}</Data></Cell>`,
      ]
      return `<Row>${cells.join('')}</Row>`
    })
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
          xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Styles>
    <Style ss:ID="H"><Font ss:Bold="1"/><Interior ss:Color="#1e293b" ss:Pattern="Solid"/>
      <Font ss:Color="#f8fafc" ss:Bold="1"/></Style>
  </Styles>
  <Worksheet ss:Name="Coding Round Results">
    <Table>
      <Row>${headerRow}</Row>
      ${dataRows.join('\n      ')}
    </Table>
  </Worksheet>
</Workbook>`
    const blob = new Blob([xml], { type:'application/vnd.ms-excel;charset=utf-8;' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href = url
    a.download = `hira-coding-${jobName.replace(/\s+/g,'-').toLowerCase()}.xls`
    document.body.appendChild(a); a.click(); a.remove()
    URL.revokeObjectURL(url)
  }

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:22 }}>

      {/* Header */}
      <section style={CARD}>
        <div style={{ display:'flex', alignItems:'flex-start', gap:12, marginBottom:18 }}>
          <div style={{ width:44, height:44, borderRadius:12, flexShrink:0,
            background:'linear-gradient(135deg,#4338ca,#6366f1)',
            display:'grid', placeItems:'center', fontSize:20,
            boxShadow:'0 8px 20px rgba(99,102,241,0.3)' }}>💻</div>
          <div>
            <h2 style={{ fontSize:19, fontWeight:700, color:'#f8fafc', margin:0 }}>Coding Round</h2>
            <p style={{ color:'#94a3b8', fontSize:13, marginTop:2 }}>
              Send Codeforces problems to further-shortlisted candidates, track results, and announce final shortlists.
            </p>
          </div>
          <button onClick={() => { loadSessions(jobFilter); if (subTab==='disqualified') loadDisqualified(jobFilter) }}
            style={{ ...BTN_SEC, marginLeft:'auto', flexShrink:0 }}>
            🔄 Refresh
          </button>
        </div>

        {/* Job filter */}
        <div style={{ display:'flex', gap:10, flexWrap:'wrap', alignItems:'center', marginBottom:14 }}>
          <select value={jobFilter} onChange={e => handleJobChange(e.target.value)} style={INP}>
            <option value="all">All coding-enabled jobs</option>
            {codingJobs.map(j => (
              <option key={j.id} value={j.id}>{j.title}</option>
            ))}
          </select>
          {codingJobs.length === 0 && (
            <span style={{ fontSize:13, color:'#64748b' }}>
              ⚠️ No jobs have coding round enabled — configure one in the Job Openings tab.
            </span>
          )}
        </div>

        {/* Action buttons */}
        {jobFilter !== 'all' && (
          <div style={{ display:'flex', flexDirection:'column', gap:12 }}>
            <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
              <button onClick={handleSendInvites} disabled={sending}
                style={sending ? BTN_DIS : { ...BTN_BASE,
                  background:'linear-gradient(135deg,#0369a1,#0ea5e9)', color:'#fff',
                  boxShadow:'0 6px 16px rgba(14,165,233,0.3)' }}>
                {sending ? <><span className="spinner" style={SPIN}/> Sending…</> : '📧 Send Invites to Further-Shortlisted'}
              </button>
              <button onClick={handleFetchResults} disabled={fetching}
                style={fetching ? BTN_DIS : { ...BTN_BASE,
                  background:'linear-gradient(135deg,#15803d,#16a34a)', color:'#fff',
                  boxShadow:'0 6px 16px rgba(22,163,74,0.3)' }}>
                {fetching ? <><span className="spinner" style={SPIN}/> Fetching…</> : '🔄 Fetch Results from Codeforces'}
              </button>
            </div>
            {sendMsg  && <div style={{ ...SUCCESS, fontSize:13 }}>{sendMsg}</div>}
            {sendErr  && <div style={{ ...ERR,     fontSize:13 }}>⚠️ {sendErr}</div>}
            {fetchMsg && <div style={{ ...SUCCESS, fontSize:13 }}>{fetchMsg}</div>}
            {fetchErr && <div style={{ ...ERR,     fontSize:13 }}>⚠️ {fetchErr}</div>}
            <div style={{ fontSize:12, color:'#64748b', padding:'8px 12px', borderRadius:8,
              background:'rgba(15,23,42,0.4)', border:'1px solid #1e293b' }}>
              💡 1. Send Invites → 2. Candidates solve on CF + register handle → 3. Fetch Results → 4. Announce below
            </div>
          </div>
        )}
      </section>

      {/* ── Announce / Disqualify Panel ── */}
      {jobFilter !== 'all' && (
        <section style={{ ...CARD, padding:'20px 22px' }}>
          <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:14 }}>
            <div style={{ width:38, height:38, borderRadius:10, flexShrink:0,
              background:'linear-gradient(135deg,#15803d,#16a34a)',
              display:'grid', placeItems:'center', fontSize:18 }}>🏆</div>
            <div>
              <h3 style={{ fontSize:16, fontWeight:700, color:'#f8fafc', margin:0 }}>Announce Results</h3>
              <p style={{ color:'#94a3b8', fontSize:12, margin:0 }}>
                Select candidates to shortlist or disqualify based on coding scores.
              </p>
            </div>
          </div>

          {/* Auto-select row */}
          <div style={{ padding:'12px 14px', borderRadius:10, marginBottom:14,
            background:'rgba(99,102,241,0.06)', border:'1px solid rgba(99,102,241,0.18)' }}>
            <div style={{ fontSize:12, fontWeight:700, color:'#a5b4fc', marginBottom:8, letterSpacing:0.5 }}>
              ⚡ AUTO-SELECT BY WEIGHTED SCORE
            </div>
            <div style={{ display:'flex', gap:10, flexWrap:'wrap', alignItems:'center' }}>
              <div style={{ display:'flex', flexDirection:'column', gap:4, flex:'1 1 200px' }}>
                <div style={{ display:'flex', justifyContent:'space-between', fontSize:12.5, color:'#cbd5e1' }}>
                  <span>Min weighted score</span>
                  <strong style={{ color:'#818cf8' }}>{cutoffPct}%</strong>
                </div>
                <input type="range" min={0} max={100} value={cutoffPct}
                  onChange={e => setCutoffPct(Number(e.target.value))}
                  style={{ accentColor:'#6366f1', width:'100%' }}/>
              </div>
              <button onClick={autoSelectAbove} style={{ ...BTN_AUTO, flexShrink:0 }}>
                ⚡ Select ≥{cutoffPct}%
              </button>
            </div>
          </div>

          {/* Action buttons */}
          <div style={{ display:'flex', gap:10, flexWrap:'wrap', alignItems:'flex-start' }}>
            <div style={{ fontSize:13, color:'#64748b', alignSelf:'center' }}>
              {selected.size > 0
                ? <strong style={{ color:'#e2e8f0' }}>{selected.size}</strong>
                : 'No'} selected
            </div>

            {confirmAct === 'shortlist' ? (
              <div style={{ display:'flex', gap:8 }}>
                <button onClick={() => setConfirmAct(null)} style={BTN_SEC}>Cancel</button>
                <button onClick={() => runAnnounce('shortlist')} disabled={announcing}
                  style={{ ...BTN_BASE, background:'linear-gradient(135deg,#15803d,#16a34a)', color:'#fff' }}>
                  {announcing ? <><span className="spinner" style={SPIN}/> Sending…</> : `✅ Confirm Shortlist ${selected.size}`}
                </button>
              </div>
            ) : (
              <button onClick={() => { if (!selected.size){ setAnnounceErr('Select at least one.'); return } setConfirmAct('shortlist') }}
                disabled={announcing}
                style={selected.size ? { ...BTN_BASE, background:'linear-gradient(135deg,#15803d,#16a34a)', color:'#fff', boxShadow:'0 6px 16px rgba(22,163,74,0.3)' } : BTN_DIS}>
                ✅ Shortlist Selected
              </button>
            )}

            {confirmAct === 'disqualify' ? (
              <div style={{ display:'flex', flexDirection:'column', gap:8, flex:'1 1 300px' }}>
                <input
                  value={disqReason}
                  onChange={e => setDisqReason(e.target.value)}
                  placeholder="Reason for disqualification (optional)…"
                  style={{ ...INP, fontSize:13 }}
                />
                <div style={{ display:'flex', gap:8 }}>
                  <button onClick={() => { setConfirmAct(null); setDisqReason('') }} style={BTN_SEC}>Cancel</button>
                  <button onClick={() => runAnnounce('disqualify')} disabled={announcing}
                    style={{ ...BTN_BASE, background:'linear-gradient(135deg,#991b1b,#dc2626)', color:'#fff' }}>
                    {announcing ? <><span className="spinner" style={SPIN}/> Sending…</> : `🚫 Confirm Disqualify ${selected.size}`}
                  </button>
                </div>
              </div>
            ) : (
              <button onClick={() => { if (!selected.size){ setAnnounceErr('Select at least one.'); return } setConfirmAct('disqualify') }}
                disabled={announcing}
                style={selected.size ? { ...BTN_BASE, background:'linear-gradient(135deg,#991b1b,#dc2626)', color:'#fff', boxShadow:'0 6px 16px rgba(220,38,38,0.3)' } : BTN_DIS}>
                🚫 Disqualify Selected
              </button>
            )}

            <div style={{ flex:1 }}/>
            <button onClick={() => setSelected(new Set(sortedSessions.filter(s=>s.status==='results_fetched'&&!s.disqualified).map(s=>s.id)))}
              style={BTN_SEC}>Select All With Results</button>
            <button onClick={() => setSelected(new Set())} style={BTN_SEC}>Clear</button>
          </div>

          {announceMsg && <div style={{ ...SUCCESS, marginTop:12 }}>{announceMsg}</div>}
          {announceErr && <div style={{ ...ERR,     marginTop:12 }}>⚠️ {announceErr}</div>}
        </section>
      )}

      {/* Stats */}
      <section style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))', gap:14 }}>
        <StatCard icon="📧" label="Total Invited"     value={totalInvited}  tone="indigo"  />
        <StatCard icon="🔗" label="Handle Registered" value={handleSet}     tone="sky"     />
        <StatCard icon="✅" label="Results Fetched"   value={resultsReady}  tone="emerald" />
        <StatCard icon="�" label="Disqualified"      value={disqCount}     tone="rose"    />
        <StatCard icon="📈" label="Avg Weighted"      value={avgWScore==='—'?'—':`${avgWScore}%`} tone="violet" />
        <StatCard icon="🏆" label="Top Weighted"      value={topWScore==='—'?'—':`${topWScore}%`} tone="amber"  />
      </section>

      {/* Sub-tab switcher */}
      <div style={{ display:'flex', gap:8 }}>
        {[['results','📋 Results'],['disqualified','🚫 Disqualified']].map(([id,label]) => (
          <button key={id} onClick={() => handleSubTab(id)} style={{
            padding:'8px 16px', borderRadius:9, fontSize:13.5, fontWeight:600,
            cursor:'pointer', border:'none', fontFamily:'inherit',
            background: subTab===id ? 'linear-gradient(135deg,#6366f1,#8b5cf6)' : 'rgba(30,41,59,0.7)',
            color: subTab===id ? '#fff' : '#94a3b8',
            boxShadow: subTab===id ? '0 4px 12px rgba(99,102,241,0.3)' : 'none',
          }}>{label}</button>
        ))}
      </div>

      {/* ── DISQUALIFIED sub-tab ── */}
      {subTab === 'disqualified' && (
        <section style={{ ...CARD, padding:'18px 20px' }}>
          <div style={{ fontSize:15, fontWeight:700, color:'#f8fafc', marginBottom:14 }}>
            🚫 Disqualified Candidates — Coding Round
          </div>
          {disqLoading ? (
            <div style={{ textAlign:'center', padding:'40px' }}>
              <div className="spinner" style={{ width:32, height:32, border:'3px solid rgba(148,163,184,0.2)',
                borderTopColor:'#818cf8', borderRadius:'50%', animation:'spin 0.9s linear infinite', display:'inline-block' }}/>
            </div>
          ) : disqualified.length === 0 ? (
            <div style={{ textAlign:'center', padding:'40px', color:'#475569' }}>
              <div style={{ fontSize:36, marginBottom:8, opacity:0.4 }}>🚫</div>
              <div style={{ fontSize:14, color:'#64748b' }}>No disqualified candidates yet.</div>
            </div>
          ) : (
            <div style={{ overflowX:'auto', borderRadius:12, border:'1px solid #1e293b' }}>
              <table style={{ width:'100%', borderCollapse:'separate', borderSpacing:0, fontSize:13 }}>
                <thead>
                  <tr style={{ background:'rgba(15,23,42,0.65)' }}>
                    {['#','Candidate','Email','Stage','ATS Score','Aptitude Score','Coding Score','Reason','Disqualified At'].map(h => (
                      <th key={h} style={TH}>{h.toUpperCase()}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {disqualified.map((d, i) => (
                    <tr key={d.id} style={{ borderBottom:'1px solid rgba(30,41,59,0.6)',
                      background: i%2===0 ? 'rgba(15,23,42,0.2)' : 'transparent' }}>
                      <td style={TD}><span style={{ color:'#64748b' }}>{i+1}</span></td>
                      <td style={TD}><div style={{ fontWeight:600, color:'#e2e8f0' }}>{d.candidate_name||'(unnamed)'}</div></td>
                      <td style={TD}><span style={{ color:'#94a3b8', fontSize:12 }}>{d.candidate_email}</span></td>
                      <td style={TD}>
                        <span style={{
                          padding:'3px 9px', borderRadius:999, fontSize:11.5, fontWeight:700,
                          background:'rgba(239,68,68,0.1)', color:'#f87171', border:'1px solid rgba(239,68,68,0.3)',
                        }}>{d.stage}</span>
                      </td>
                      {[d.ats_score, d.aptitude_score, d.coding_score].map((sc, si) => (
                        <td key={si} style={TD}>
                          <span style={{ color: sc!=null ? (sc>=60?'#4ade80':sc>=40?'#fde047':'#f87171') : '#475569',
                            fontWeight:700, fontSize:13 }}>
                            {sc != null ? `${sc.toFixed(1)}%` : '—'}
                          </span>
                        </td>
                      ))}
                      <td style={{ ...TD, maxWidth:200, color:'#94a3b8', fontSize:12 }}>
                        {d.reason || '—'}
                      </td>
                      <td style={{ ...TD, whiteSpace:'nowrap', color:'#94a3b8', fontSize:12 }}>
                        {fmt(d.disqualified_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Results table */}
      {subTab === 'results' && (
      <section style={{ ...CARD, padding:'18px 20px' }}>
        {/* Toolbar */}
        <div style={{ display:'flex', gap:10, flexWrap:'wrap', alignItems:'center', marginBottom:16 }}>
          <div style={{ position:'relative', flex:'1 1 200px' }}>
            <span style={{ position:'absolute', left:10, top:'50%', transform:'translateY(-50%)', color:'#64748b', fontSize:13 }}>🔍</span>
            <input value={sessionSearch} onChange={e => setSessionSearch(e.target.value)}
              placeholder="Search name / email / CF handle…"
              style={{ ...INP, paddingLeft:32 }} />
          </div>
          <select value={sessionSort} onChange={e => setSessionSort(e.target.value)} style={{ ...INP, width:'auto', minWidth:200 }}>
            <option value="weighted-desc">Sort: Weighted Score ↓</option>
            <option value="weighted-asc">Sort: Weighted Score ↑</option>
            <option value="score-desc">Sort: Raw Score ↓</option>
            <option value="score-asc">Sort: Raw Score ↑</option>
            <option value="name">Sort: Name A–Z</option>
            <option value="date">Sort: Newest first</option>
          </select>
          <div style={{ color:'#64748b', fontSize:12.5, whiteSpace:'nowrap' }}>
            {sortedSessions.length} / {sessions.length}
          </div>
          {/* Export */}
          <div style={{ display:'flex', gap:6, marginLeft:'auto', flexShrink:0 }}>
            <button onClick={downloadCSV} style={{ ...BTN_BASE, padding:'7px 12px', fontSize:12.5,
              background:'rgba(34,197,94,0.1)', color:'#4ade80', border:'1px solid rgba(34,197,94,0.3)' }}>
              📄 CSV
            </button>
            <button onClick={downloadExcel} style={{ ...BTN_BASE, padding:'7px 12px', fontSize:12.5,
              background:'rgba(14,165,233,0.1)', color:'#38bdf8', border:'1px solid rgba(14,165,233,0.3)' }}>
              📊 Excel
            </button>
          </div>
        </div>

        {loading ? (
          <div style={{ textAlign:'center', padding:'40px' }}>
            <div className="spinner" style={{ width:36, height:36, border:'3px solid rgba(148,163,184,0.2)',
              borderTopColor:'#818cf8', borderRadius:'50%', animation:'spin 0.9s linear infinite',
              display:'inline-block' }} />
          </div>
        ) : sessions.length === 0 ? (
          <div style={{ textAlign:'center', padding:'50px', color:'#475569' }}>
            <div style={{ fontSize:42, marginBottom:10, opacity:0.4 }}>💻</div>
            <div style={{ fontSize:15, fontWeight:600, color:'#64748b', marginBottom:6 }}>No coding round sessions yet</div>
            <div style={{ fontSize:13.5, color:'#475569' }}>
              Enable the coding round on a job opening, announce aptitude shortlists, then click "Send Invites".
            </div>
          </div>
        ) : (
          <div style={{ overflowX:'auto', borderRadius:14, border:'1px solid #1e293b' }}>
            <table style={{ width:'100%', borderCollapse:'separate', borderSpacing:0, fontSize:12.5 }}>
              <thead>
                <tr style={{ background:'rgba(15,23,42,0.65)' }}>
                  <th style={TH}>
                    <input type="checkbox"
                      checked={sortedSessions.length>0 && sortedSessions.every(s=>selected.has(s.id))}
                      onChange={e => {
                        if (e.target.checked) setSelected(new Set(sortedSessions.map(s=>s.id)))
                        else setSelected(new Set())
                      }}
                      style={{ accentColor:'#6366f1', width:14, height:14, cursor:'pointer' }}/>
                  </th>
                  {['#','Candidate','CF Handle','Easy','Med','Hard','Raw %','Weighted %','Status','Invited','Problems'].map(h => (
                    <th key={h} style={TH}>{h.toUpperCase()}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sortedSessions.map((s, i) => {
                  const st   = statusStyle[s.disqualified ? 'disqualified' : s.status] || statusStyle.invited
                  const wpct = s.weighted_score != null ? Math.min(Math.max(s.weighted_score,0),100) : null
                  const pct  = s.score          != null ? Math.min(Math.max(s.score,0),100)          : null
                  const isSel = selected.has(s.id)
                  const problems = Array.isArray(s.problems) ? s.problems : []
                  return (
                    <tr key={s.id}
                      style={{
                        borderBottom:'1px solid rgba(30,41,59,0.6)',
                        background: isSel ? 'rgba(99,102,241,0.08)' : i%2===0 ? 'rgba(15,23,42,0.2)' : 'transparent',
                        cursor:'pointer',
                      }}
                      onClick={() => toggleSelect(s.id)}
                      onMouseEnter={e => { if (!isSel) e.currentTarget.style.background='rgba(99,102,241,0.05)' }}
                      onMouseLeave={e => { if (!isSel) e.currentTarget.style.background=i%2===0?'rgba(15,23,42,0.2)':'transparent' }}
                    >
                      <td style={TD} onClick={e=>e.stopPropagation()}>
                        <input type="checkbox" checked={isSel} onChange={()=>toggleSelect(s.id)}
                          style={{ accentColor:'#6366f1', width:14, height:14, cursor:'pointer' }}/>
                      </td>
                      <td style={TD}><span style={{ color:'#64748b' }}>{i+1}</span></td>
                      <td style={TD}>
                        <div style={{ fontWeight:600, color:'#e2e8f0', fontSize:13 }}>{s.candidate_name || '(unnamed)'}</div>
                        <div style={{ fontSize:11, color:'#475569' }}>{s.candidate_email}</div>
                      </td>
                      <td style={TD}>
                        {s.cf_handle ? (
                          <a href={`https://codeforces.com/profile/${s.cf_handle}`}
                            target="_blank" rel="noreferrer" onClick={e=>e.stopPropagation()}
                            style={{ color:'#818cf8', fontWeight:700, fontSize:13, textDecoration:'none' }}>
                            {s.cf_handle} ↗
                          </a>
                        ) : <span style={{ color:'#475569', fontSize:12 }}>—</span>}
                      </td>
                      {/* Per-difficulty solved */}
                      {[
                        [s.easy_solved,   '#4ade80'],
                        [s.medium_solved, '#fde047'],
                        [s.hard_solved,   '#f87171'],
                      ].map(([val, color], ci) => (
                        <td key={ci} style={{ ...TD, textAlign:'center' }}>
                          <span style={{ fontWeight:700, color: val>0 ? color : '#475569' }}>
                            {val ?? '—'}
                          </span>
                        </td>
                      ))}
                      {/* Raw score */}
                      <td style={{ ...TD, minWidth:80 }}>
                        {pct != null ? (
                          <span style={{ fontWeight:700, fontSize:12.5,
                            color: pct>=60?'#4ade80':pct>=30?'#fde047':'#f87171' }}>
                            {pct.toFixed(1)}%
                          </span>
                        ) : <span style={{ color:'#475569' }}>—</span>}
                      </td>
                      {/* Weighted score */}
                      <td style={{ ...TD, minWidth:120 }}>
                        {wpct != null ? (
                          <div style={{ display:'flex', alignItems:'center', gap:7 }}>
                            <div style={{ flex:1, height:7, background:'#0f172a', borderRadius:999, overflow:'hidden', border:'1px solid #1e293b' }}>
                              <div style={{
                                width:`${wpct}%`, height:'100%', borderRadius:999,
                                background: wpct>=70 ? 'linear-gradient(90deg,#22c55e,#10b981)'
                                           : wpct>=40 ? 'linear-gradient(90deg,#f59e0b,#eab308)'
                                           : 'linear-gradient(90deg,#f97316,#ef4444)',
                              }}/>
                            </div>
                            <span style={{ fontWeight:800, fontSize:12.5, minWidth:40, textAlign:'right',
                              color: wpct>=70?'#4ade80':wpct>=40?'#fde047':'#f87171' }}>
                              {wpct.toFixed(1)}%
                            </span>
                          </div>
                        ) : <span style={{ color:'#475569', fontSize:12 }}>—</span>}
                      </td>
                      <td style={TD}>
                        <span style={{ display:'inline-flex', alignItems:'center', gap:4, padding:'3px 9px',
                          borderRadius:999, fontSize:11, fontWeight:700,
                          background:st.bg, color:st.text, border:`1px solid ${st.border}` }}>
                          {st.label}
                        </span>
                      </td>
                      <td style={{ ...TD, whiteSpace:'nowrap', color:'#94a3b8', fontSize:11.5 }}>
                        {fmt(s.email_sent_at) || '—'}
                      </td>
                      <td style={TD} onClick={e=>e.stopPropagation()}>
                        {problems.length > 0 ? (
                          <div style={{ display:'flex', flexDirection:'column', gap:3 }}>
                            {problems.map((p, pi) => {
                              const dc = {easy:'#4ade80',medium:'#fde047',hard:'#f87171'}[p.difficulty||'easy']||'#818cf8'
                              return (
                                <a key={pi} href={p.url} target="_blank" rel="noreferrer"
                                  style={{ color:dc, fontSize:11, fontWeight:600, textDecoration:'none',
                                    padding:'2px 6px', borderRadius:5, background:`${dc}14`,
                                    border:`1px solid ${dc}33`, whiteSpace:'nowrap', display:'inline-block' }}>
                                  {p.title||`P${pi+1}`} ↗
                                </a>
                              )
                            })}
                          </div>
                        ) : <span style={{ color:'#475569', fontSize:12 }}>—</span>}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}
    </div>
  )
}

/* ════════════════════════════════════════════════════════════
   HR INTERVIEW TAB
════════════════════════════════════════════════════════════ */
function HRInterviewTab({ jobs, records }) {
  const [sessions,     setSessions]     = useState([])
  const [loading,      setLoading]      = useState(false)
  const [jobFilter,    setJobFilter]    = useState('all')
  const [sending,      setSending]      = useState(false)
  const [sendMsg,      setSendMsg]      = useState('')
  const [sendErr,      setSendErr]      = useState('')
  const [sessionSearch, setSessionSearch] = useState('')
  const [sessionSort,  setSessionSort]  = useState('date')
  const [detail,       setDetail]       = useState(null)
  // ── Announce ──
  const [selected,     setSelected]     = useState(new Set())
  const [cutoffPct,    setCutoffPct]    = useState(60)
  const [announcing,   setAnnouncing]   = useState(false)
  const [announceMsg,  setAnnounceMsg]  = useState('')
  const [announceErr,  setAnnounceErr]  = useState('')
  const [confirmAct,   setConfirmAct]   = useState(null)   // 'shortlist' | 'disqualify'
  const [disqReason,   setDisqReason]   = useState('')

  const hrJobs = jobs.filter(j => j.hr_enabled)

  async function loadSessions(jid) {
    setLoading(true); setSendMsg(''); setSendErr('')
    try {
      const url = jid && jid !== 'all'
        ? `/hr/sessions?job_id=${jid}`
        : '/hr/sessions'
      const r = await fetch(url, { credentials:'include' })
      const d = await r.json()
      setSessions(d.sessions || [])
    } catch { setSessions([]) }
    finally { setLoading(false) }
  }

  function handleJobChange(v) { setJobFilter(v); loadSessions(v) }
  useEffect(() => { loadSessions('all') }, []) // eslint-disable-line

  async function handleSendInvites() {
    if (!jobFilter || jobFilter === 'all') { setSendErr('Select a specific job first.'); return }
    setSending(true); setSendMsg(''); setSendErr('')
    try {
      const r = await fetch(`/admin/hr/send-invites/${jobFilter}`, { method:'POST', credentials:'include' })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Failed')
      setSendMsg(`✅ Invites sent! Created: ${d.created}, Emails: ${d.emails_sent}, Skipped: ${d.skipped}`)
      loadSessions(jobFilter)
    } catch(e) { setSendErr(e.message) }
    finally { setSending(false) }
  }

  const sortedSessions = useMemo(() => {
    let out = [...sessions]
    const q = sessionSearch.trim().toLowerCase()
    if (q) out = out.filter(s =>
      (s.candidate_name||'').toLowerCase().includes(q) ||
      (s.candidate_email||'').toLowerCase().includes(q)
    )
    if (sessionSort === 'score-desc') out.sort((a,b) => (b.score??-1)-(a.score??-1))
    if (sessionSort === 'score-asc')  out.sort((a,b) => (a.score??Infinity)-(b.score??Infinity))
    if (sessionSort === 'name')       out.sort((a,b) => (a.candidate_name||'').localeCompare(b.candidate_name||''))
    if (sessionSort === 'date')       out.sort((a,b) => +new Date(b.created_at)-+new Date(a.created_at))
    return out
  }, [sessions, sessionSearch, sessionSort])

  function toggleSelect(id) {
    setSelected(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  }
  function autoSelectAboveCutoff() {
    const ids = new Set(
      sessions.filter(s => s.status === 'submitted' && (s.score ?? 0) >= cutoffPct).map(s => s.id)
    )
    setSelected(ids)
    setAnnounceMsg(`Auto-selected ${ids.size} candidate${ids.size !== 1 ? 's' : ''} with score ≥ ${cutoffPct}%.`)
  }

  async function runAnnounce(action) {
    if (!selected.size) { setAnnounceErr('Select at least one candidate.'); return }
    if (!jobFilter || jobFilter === 'all') { setAnnounceErr('Select a specific job first.'); return }
    setAnnouncing(true); setAnnounceMsg(''); setAnnounceErr(''); setConfirmAct(null)
    try {
      const r = await fetch(`/admin/hr/announce/${jobFilter}`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [...selected], action, reason: disqReason }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Failed')
      setAnnounceMsg(`✅ ${d.updated} candidate${d.updated !== 1 ? 's' : ''} ${action === 'shortlist' ? 'shortlisted' : 'disqualified'}. ${d.emails_sent} email${d.emails_sent !== 1 ? 's' : ''} sent.`)
      setSelected(new Set()); loadSessions(jobFilter)
    } catch (e) { setAnnounceErr(`⚠️ ${e.message}`) }
    finally { setAnnouncing(false) }
  }

  function downloadCSV() {
    if (!sortedSessions.length) { alert('No data to export.'); return }
    const job = jobs.find(j => j.id === Number(jobFilter))?.title || 'all-jobs'
    const headers = ['#', 'Candidate Name', 'Email', 'Score (%)', 'Status', 'Submitted At']
    const lines = [headers.join(',')]
    sortedSessions.forEach((s, i) => {
      lines.push([
        i + 1,
        `"${(s.candidate_name || '').replace(/"/g, '""')}"`,
        `"${(s.candidate_email || '').replace(/"/g, '""')}"`,
        s.score != null ? s.score.toFixed(1) : '—',
        s.status,
        s.submitted_at || '',
      ].join(','))
    })
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = `hira-hr-${job.replace(/\s+/g, '-').toLowerCase()}.csv`
    document.body.appendChild(a); a.click(); a.remove()
    URL.revokeObjectURL(url)
  }

  // Stats
  const total      = sessions.length
  const submitted  = sessions.filter(s => s.status === 'submitted').length
  const started    = sessions.filter(s => s.status === 'started').length
  const invited    = sessions.filter(s => s.status === 'invited').length
  const shortlisted = sessions.filter(s => s.status === 'shortlisted').length
  const scores     = sessions.filter(s => s.score != null).map(s => s.score)
  const avgScore   = scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1) : '—'

  const TYPE_COLOR = {
    logical:      '#38bdf8', behavioral: '#a78bfa',
    introduction: '#4ade80', situational: '#fbbf24',
  }

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:22 }}>

      {/* ── Controls ── */}
      <section style={{ background:'rgba(15,23,42,0.85)', border:'1px solid #1e293b', borderRadius:18, padding:'22px 24px' }}>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:14, marginBottom:16 }}>
          <div style={{ fontSize:16, fontWeight:800, color:'#f8fafc' }}>🧑‍💼 HR Interview Sessions</div>
          <div style={{ display:'flex', gap:10, flexWrap:'wrap', alignItems:'center' }}>
            <select value={jobFilter} onChange={e=>handleJobChange(e.target.value)}
              style={{ background:'#0f172a', border:'1px solid #334155', borderRadius:9, color:'#e2e8f0', padding:'8px 12px', fontSize:13, fontFamily:'inherit' }}>
              <option value="all">All Jobs</option>
              {hrJobs.map(j => <option key={j.id} value={j.id}>{j.title}</option>)}
            </select>
            <button onClick={handleSendInvites} disabled={sending || !jobFilter || jobFilter==='all'} style={sending ? BTN_DIS : BTN_PRI}>
              {sending ? <><span className="spinner" style={SPIN}/>Sending…</> : '📨 Send Invites'}
            </button>
            <button onClick={() => loadSessions(jobFilter)} style={BTN_SEC}>🔄 Refresh</button>
            <button onClick={downloadCSV} disabled={!sortedSessions.length} style={sortedSessions.length ? BTN_SEC : BTN_DIS}>
              ⬇ CSV
            </button>
          </div>
        </div>

        {sendMsg && <div style={SUCCESS}>{sendMsg}</div>}
        {sendErr && <div style={{ ...ERR, marginTop:8 }}>⚠️ {sendErr}</div>}

        <div style={{ fontSize:12, color:'#475569', marginTop:8, lineHeight:1.7 }}>
          HR invites are sent to <strong style={{ color:'#fde047' }}>final-shortlisted</strong> candidates after the technical interview round.
          Qwen AI generates a randomised question mix (logical / behavioral / situational / self-introduction) unique to each candidate.
          Candidates answer via <strong style={{ color:'#4ade80' }}>speech-to-text</strong> in their browser.
        </div>
      </section>

      {/* ── Stats ── */}
      <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(130px,1fr))', gap:14 }}>
        {[
          { label:'Total',       value:total,       tone:'indigo'  },
          { label:'Invited',     value:invited,     tone:'sky'     },
          { label:'In Progress', value:started,     tone:'amber'   },
          { label:'Submitted',   value:submitted,   tone:'emerald' },
          { label:'Shortlisted', value:shortlisted, tone:'violet'  },
          { label:'Avg Score',   value:avgScore,    tone:'rose'    },
        ].map(({ label, value, tone }) => (
          <StatCard key={label} icon={label==='Avg Score'?'📊':'👥'} label={label} value={value} tone={tone} />
        ))}
      </div>

      {/* ── Search & sort ── */}
      <div style={{ display:'flex', gap:10, flexWrap:'wrap', alignItems:'center' }}>
        <input
          value={sessionSearch} onChange={e=>setSessionSearch(e.target.value)}
          placeholder="Search name or email…"
          style={{ flex:1, minWidth:200, background:'#0f172a', border:'1px solid #334155',
            borderRadius:9, color:'#e2e8f0', padding:'9px 13px', fontSize:13, fontFamily:'inherit' }}
        />
        <select value={sessionSort} onChange={e=>setSessionSort(e.target.value)}
          style={{ background:'#0f172a', border:'1px solid #334155', borderRadius:9, color:'#e2e8f0', padding:'9px 12px', fontSize:13, fontFamily:'inherit' }}>
          <option value="date">Sort: Recent</option>
          <option value="score-desc">Sort: Score ↓</option>
          <option value="score-asc">Sort: Score ↑</option>
          <option value="name">Sort: Name A–Z</option>
        </select>
      </div>

      {/* ── Announce Panel ── */}
      {sessions.filter(s => s.status === 'submitted').length > 0 && (
        <section style={{ background:'rgba(15,23,42,0.85)', border:'1px solid #1e293b', borderRadius:18, padding:'20px 24px' }}>
          <div style={{ fontSize:14, fontWeight:800, color:'#f8fafc', marginBottom:14 }}>📋 Shortlist / Disqualify</div>

          {/* Cutoff + auto-select */}
          <div style={{ display:'flex', alignItems:'center', gap:14, flexWrap:'wrap', marginBottom:14 }}>
            <div style={{ display:'flex', alignItems:'center', gap:8 }}>
              <span style={{ fontSize:12, color:'#94a3b8' }}>Score cutoff:</span>
              <input type="range" min={0} max={100} value={cutoffPct} onChange={e=>setCutoffPct(+e.target.value)}
                style={{ width:100, accentColor:'#818cf8' }} />
              <span style={{ fontSize:13, fontWeight:700, color:'#c4b5fd', minWidth:36 }}>{cutoffPct}%</span>
            </div>
            <button onClick={autoSelectAboveCutoff} style={BTN_AUTO}>⚡ Auto-select ≥ {cutoffPct}%</button>
            <button onClick={() => setSelected(new Set(sessions.filter(s=>s.status==='submitted').map(s=>s.id)))} style={BTN_SEC}>
              ☑ Select All Submitted
            </button>
            <button onClick={() => setSelected(new Set())} style={BTN_SEC}>✕ Clear</button>
            <span style={{ fontSize:12, color:'#64748b' }}>{selected.size} selected</span>
          </div>

          {/* Disqualify reason */}
          <div style={{ marginBottom:12 }}>
            <input value={disqReason} onChange={e=>setDisqReason(e.target.value)}
              placeholder="Disqualify reason (optional, shown in email)…"
              style={{ width:'100%', background:'#0f172a', border:'1px solid #334155',
                borderRadius:9, color:'#e2e8f0', padding:'9px 13px', fontSize:13, fontFamily:'inherit', boxSizing:'border-box' }} />
          </div>

          {/* Action buttons */}
          <div style={{ display:'flex', gap:10, flexWrap:'wrap', alignItems:'center' }}>
            {confirmAct === 'shortlist' ? (
              <>
                <span style={{ fontSize:13, color:'#fde047' }}>Shortlist {selected.size} candidate{selected.size!==1?'s':''}?</span>
                <button onClick={() => runAnnounce('shortlist')} disabled={announcing} style={announcing?BTN_DIS:BTN_SHORTLIST}>
                  {announcing ? <><span className="spinner" style={SPIN}/>Processing…</> : '✅ Confirm'}
                </button>
                <button onClick={() => setConfirmAct(null)} style={BTN_SEC}>Cancel</button>
              </>
            ) : confirmAct === 'disqualify' ? (
              <>
                <span style={{ fontSize:13, color:'#fca5a5' }}>Disqualify {selected.size} candidate{selected.size!==1?'s':''}?</span>
                <button onClick={() => runAnnounce('disqualify')} disabled={announcing} style={announcing?BTN_DIS:BTN_REJECT}>
                  {announcing ? <><span className="spinner" style={SPIN}/>Processing…</> : '❌ Confirm'}
                </button>
                <button onClick={() => setConfirmAct(null)} style={BTN_SEC}>Cancel</button>
              </>
            ) : (
              <>
                <button onClick={() => { setAnnounceErr(''); setAnnounceMsg(''); setConfirmAct('shortlist') }}
                  disabled={!selected.size} style={selected.size ? BTN_SHORTLIST : BTN_DIS}>
                  ✅ Shortlist Selected
                </button>
                <button onClick={() => { setAnnounceErr(''); setAnnounceMsg(''); setConfirmAct('disqualify') }}
                  disabled={!selected.size} style={selected.size ? BTN_REJECT : BTN_DIS}>
                  ❌ Disqualify Selected
                </button>
              </>
            )}
          </div>

          {announceMsg && <div style={{ ...SUCCESS, marginTop:10 }}>{announceMsg}</div>}
          {announceErr && <div style={{ ...ERR, marginTop:10 }}>{announceErr}</div>}
        </section>
      )}

      {/* ── Sessions table ── */}
      {loading ? (
        <div style={{ textAlign:'center', padding:'40px 0' }}>
          <div className="spinner" style={{ width:36,height:36,border:'3px solid rgba(148,163,184,0.2)',borderTopColor:'#818cf8',borderRadius:'50%',animation:'spin 0.9s linear infinite',display:'inline-block' }}/>
        </div>
      ) : sortedSessions.length === 0 ? (
        <div style={{ textAlign:'center', padding:'48px', color:'#475569', fontSize:15 }}>
          No HR interview sessions found. Send invites to final-shortlisted candidates.
        </div>
      ) : (
        <div style={{ background:'rgba(15,23,42,0.8)', border:'1px solid #1e293b', borderRadius:16, overflow:'hidden' }}>
          <table style={{ width:'100%', borderCollapse:'collapse' }}>
            <thead>
              <tr style={{ background:'rgba(30,41,59,0.5)' }}>
                <th style={TH}><input type="checkbox"
                  checked={selected.size > 0 && sessions.filter(s=>s.status==='submitted').every(s=>selected.has(s.id))}
                  onChange={e => {
                    if (e.target.checked) setSelected(new Set(sessions.filter(s=>s.status==='submitted').map(s=>s.id)))
                    else setSelected(new Set())
                  }} /></th>
                {['Candidate','Email','Status','Score','Submitted'].map(h=>(
                  <th key={h} style={TH}>{h}</th>
                ))}
                <th style={TH}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {sortedSessions.map((s, i) => {
                const pct    = s.score != null ? Math.round(s.score) : null
                const scoreColor = pct==null ? '#64748b' : pct>=70?'#4ade80':pct>=45?'#fde047':'#f87171'
                const statusInfo = {
                  invited:      { bg:'rgba(14,165,233,0.1)',  border:'rgba(14,165,233,0.3)',  text:'#38bdf8', label:'📨 Invited'      },
                  started:      { bg:'rgba(245,158,11,0.1)',  border:'rgba(245,158,11,0.3)',  text:'#fbbf24', label:'⏳ In Progress'  },
                  submitted:    { bg:'rgba(34,197,94,0.1)',   border:'rgba(34,197,94,0.3)',   text:'#4ade80', label:'✅ Submitted'    },
                  shortlisted:  { bg:'rgba(99,102,241,0.15)', border:'rgba(99,102,241,0.4)',  text:'#818cf8', label:'🏆 Shortlisted'  },
                  disqualified: { bg:'rgba(239,68,68,0.1)',   border:'rgba(239,68,68,0.3)',   text:'#f87171', label:'❌ Disqualified' },
                }[s.status] || { bg:'rgba(100,116,139,0.1)', border:'#334155', text:'#94a3b8', label:s.status }
                return (
                  <tr key={s.id} style={{ borderTop:i>0?'1px solid #1e293b':'none',
                    background: selected.has(s.id) ? 'rgba(99,102,241,0.08)' : i%2===0?'transparent':'rgba(30,41,59,0.25)' }}>
                    <td style={TD}>
                      {s.status === 'submitted' && (
                        <input type="checkbox" checked={selected.has(s.id)} onChange={() => toggleSelect(s.id)} />
                      )}
                    </td>
                    <td style={TD}>
                      <div style={{ fontWeight:600, color:'#e2e8f0', fontSize:13 }}>{s.candidate_name||'—'}</div>
                    </td>
                    <td style={TD}>
                      <div style={{ fontSize:12, color:'#64748b' }}>{s.candidate_email||'—'}</div>
                    </td>
                    <td style={TD}>
                      <span style={{ padding:'3px 10px', borderRadius:999, fontSize:11.5, fontWeight:700,
                        background:statusInfo.bg, border:`1px solid ${statusInfo.border}`, color:statusInfo.text }}>
                        {statusInfo.label}
                      </span>
                    </td>
                    <td style={TD}>
                      {pct != null ? (
                        <span style={{ fontWeight:700, color:scoreColor, fontSize:14 }}>{pct}%</span>
                      ) : <span style={{ color:'#475569' }}>—</span>}
                    </td>
                    <td style={TD}>
                      <span style={{ fontSize:12, color:'#64748b' }}>
                        {s.submitted_at ? fmt(s.submitted_at) : '—'}
                      </span>
                    </td>
                    <td style={TD}>
                      {(s.status==='submitted' || s.status==='shortlisted' || s.status==='disqualified') && (
                        <button onClick={()=>setDetail(s)} style={{ ...BTN_SEC, padding:'5px 10px', fontSize:12 }}>
                          🔍 Detail
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Detail modal ── */}
      {detail && (
        <div style={{ position:'fixed', inset:0, zIndex:200, display:'flex', alignItems:'center', justifyContent:'center',
          background:'rgba(0,0,0,0.7)', backdropFilter:'blur(6px)' }}
          onClick={e=>{ if(e.target===e.currentTarget) setDetail(null) }}>
          <div style={{ background:'#0f172a', border:'1px solid #1e293b', borderRadius:20,
            padding:'32px', maxWidth:740, width:'100%', maxHeight:'85vh', overflow:'auto',
            margin:'20px', boxShadow:'0 24px 60px rgba(0,0,0,0.7)' }}>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:20 }}>
              <div>
                <div style={{ fontSize:18, fontWeight:800, color:'#f8fafc' }}>HR Interview Detail</div>
                <div style={{ fontSize:13, color:'#64748b' }}>{detail.candidate_name} — {detail.candidate_email}</div>
              </div>
              <button onClick={()=>setDetail(null)} style={{ background:'none', border:'none', color:'#94a3b8', fontSize:22, cursor:'pointer' }}>×</button>
            </div>

            {/* Score summary */}
            <div style={{ display:'flex', gap:14, marginBottom:24, flexWrap:'wrap' }}>
              <div style={{ padding:'12px 20px', borderRadius:12, background:'rgba(99,102,241,0.1)', border:'1px solid rgba(99,102,241,0.25)', textAlign:'center', minWidth:100 }}>
                <div style={{ fontSize:24, fontWeight:900, color: (detail.score??0)>=70?'#4ade80':(detail.score??0)>=45?'#fde047':'#f87171' }}>
                  {detail.score != null ? `${Math.round(detail.score)}%` : '—'}
                </div>
                <div style={{ fontSize:11, color:'#64748b' }}>Overall</div>
              </div>
              <div style={{ padding:'12px 20px', borderRadius:12, background:'rgba(14,165,233,0.08)', border:'1px solid rgba(14,165,233,0.2)', textAlign:'center', minWidth:100 }}>
                <div style={{ fontSize:20, fontWeight:700, color:'#38bdf8' }}>{(detail.questions||[]).length}</div>
                <div style={{ fontSize:11, color:'#64748b' }}>Questions</div>
              </div>
              <div style={{ padding:'12px 20px', borderRadius:12, background:'rgba(34,197,94,0.07)', border:'1px solid rgba(34,197,94,0.2)', textAlign:'center', minWidth:100 }}>
                <div style={{ fontSize:20, fontWeight:700, color:'#4ade80' }}>{(detail.answers||[]).length}</div>
                <div style={{ fontSize:11, color:'#64748b' }}>Answered</div>
              </div>
              <div style={{ padding:'12px 20px', borderRadius:12, background:'rgba(251,191,36,0.07)', border:'1px solid rgba(251,191,36,0.2)', flex:1, minWidth:160 }}>
                <div style={{ fontSize:12, fontWeight:700, color:'#fbbf24', marginBottom:4 }}>Experience Level</div>
                <div style={{ fontSize:13, color:'#e2e8f0' }}>{detail.candidate_exp || '—'}</div>
              </div>
            </div>

            {/* Q&A breakdown */}
            <div style={{ fontSize:12, fontWeight:700, color:'#64748b', letterSpacing:1, marginBottom:12 }}>Q&A BREAKDOWN</div>
            <div style={{ display:'flex', flexDirection:'column', gap:14 }}>
              {(detail.questions||[]).map((q, qi) => {
                const ans = (detail.answers||[]).find(a => a.id === q.id)
                const pct = ans ? Math.round(ans.score/ans.max_score*100) : null
                const qColor = TYPE_COLOR[q.type] || '#94a3b8'
                return (
                  <div key={q.id} style={{ background:'rgba(30,41,59,0.5)', border:'1px solid #1e293b', borderRadius:12, padding:'16px 18px' }}>
                    <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', gap:12, marginBottom:8 }}>
                      <div style={{ flex:1 }}>
                        <div style={{ display:'flex', alignItems:'center', gap:6, marginBottom:6 }}>
                          <span style={{ fontSize:11, padding:'2px 8px', borderRadius:999,
                            background:`${qColor}15`, color:qColor, fontWeight:700, border:`1px solid ${qColor}40` }}>
                            {q.category || q.type}
                          </span>
                          <span style={{ fontSize:11, color:'#475569' }}>Q{qi+1}</span>
                        </div>
                        <div style={{ fontSize:13.5, color:'#e2e8f0', lineHeight:1.5 }}>{q.question}</div>
                      </div>
                      <div style={{ textAlign:'right', flexShrink:0 }}>
                        <div style={{ fontSize:16, fontWeight:800,
                          color: pct==null?'#475569':pct>=70?'#4ade80':pct>=45?'#fde047':'#f87171' }}>
                          {ans ? `${ans.score}/${ans.max_score}` : '—'}
                        </div>
                        {pct != null && <div style={{ fontSize:11, color:'#64748b' }}>{pct}%</div>}
                      </div>
                    </div>
                    {ans?.answer && (
                      <div style={{ fontSize:12.5, color:'#94a3b8', background:'rgba(15,23,42,0.6)',
                        borderRadius:8, padding:'8px 12px', marginBottom:8, lineHeight:1.6,
                        borderLeft:'3px solid #334155' }}>
                        "{ans.answer}"
                      </div>
                    )}
                    {ans?.feedback && (
                      <div style={{ fontSize:12, color:'#64748b', fontStyle:'italic' }}>💬 {ans.feedback}</div>
                    )}
                    {ans?.competencies?.length > 0 && (
                      <div style={{ display:'flex', flexWrap:'wrap', gap:5, marginTop:6 }}>
                        {ans.competencies.map(c => (
                          <span key={c} style={{ fontSize:11, padding:'2px 7px', borderRadius:999,
                            background:'rgba(99,102,241,0.1)', border:'1px solid rgba(99,102,241,0.2)', color:'#a5b4fc' }}>
                            {c}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/* ════════════════════════════════════════════════════════════
   TECHNICAL INTERVIEW TAB
════════════════════════════════════════════════════════════ */
function TechnicalInterviewTab({ jobs, records }) {
  const [jobFilter,    setJobFilter]    = useState('all')
  const [sessions,     setSessions]     = useState([])
  const [loading,      setLoading]      = useState(false)
  const [sending,      setSending]      = useState(false)
  const [sendMsg,      setSendMsg]      = useState('')
  const [sendErr,      setSendErr]      = useState('')
  const [sessionSearch,setSessionSearch]= useState('')
  const [sessionSort,  setSessionSort]  = useState('score-desc')
  // Announce
  const [selected,     setSelected]     = useState(new Set())
  const [cutoffPct,    setCutoffPct]    = useState(60)
  const [announcing,   setAnnouncing]   = useState(false)
  const [announceMsg,  setAnnounceMsg]  = useState('')
  const [announceErr,  setAnnounceErr]  = useState('')
  const [confirmAct,   setConfirmAct]   = useState(null)
  const [disqReason,   setDisqReason]   = useState('')
  // Detail modal
  const [detail,       setDetail]       = useState(null)

  const techJobs = jobs.filter(j => j.technical_enabled)

  async function loadSessions(jid) {
    setLoading(true); setSendMsg(''); setSendErr('')
    try {
      const url = jid && jid !== 'all'
        ? `/technical/sessions?job_id=${jid}`
        : '/technical/sessions'
      const r = await fetch(url, { credentials:'include' })
      const d = await r.json()
      setSessions(d.sessions || [])
    } catch { setSessions([]) }
    finally { setLoading(false) }
  }

  function handleJobChange(v) { setJobFilter(v); loadSessions(v); setSelected(new Set()) }
  useEffect(() => { loadSessions('all') }, []) // eslint-disable-line

  async function handleSendInvites() {
    if (!jobFilter || jobFilter === 'all') { setSendErr('Select a specific job first.'); return }
    setSending(true); setSendMsg(''); setSendErr('')
    try {
      const r = await fetch(`/admin/technical/send-invites/${jobFilter}`, { method:'POST', credentials:'include' })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Failed')
      setSendMsg(`✅ Invites sent! Created: ${d.created}, Emails: ${d.emails_sent}, Skipped: ${d.skipped}`)
      loadSessions(jobFilter)
    } catch(e) { setSendErr(e.message) }
    finally { setSending(false) }
  }

  const sortedSessions = useMemo(() => {
    let out = [...sessions]
    const q = sessionSearch.trim().toLowerCase()
    if (q) out = out.filter(s =>
      (s.candidate_name||'').toLowerCase().includes(q) ||
      (s.candidate_email||'').toLowerCase().includes(q)
    )
    if (sessionSort === 'score-desc') out.sort((a,b)=>(b.score??-1)-(a.score??-1))
    if (sessionSort === 'score-asc')  out.sort((a,b)=>(a.score??Infinity)-(b.score??Infinity))
    if (sessionSort === 'name')       out.sort((a,b)=>(a.candidate_name||'').localeCompare(b.candidate_name||''))
    if (sessionSort === 'date')       out.sort((a,b)=>+new Date(b.created_at)-+new Date(a.created_at))
    return out
  }, [sessions, sessionSearch, sessionSort])

  function toggleSelect(id) {
    setSelected(prev => { const n=new Set(prev); n.has(id)?n.delete(id):n.add(id); return n })
  }
  function autoSelect() {
    const ids = new Set(
      sessions.filter(s => s.status==='submitted' && (s.score??0) >= cutoffPct).map(s=>s.id)
    )
    setSelected(ids)
    setAnnounceMsg(`Auto-selected ${ids.size} candidate${ids.size!==1?'s':''} with score ≥ ${cutoffPct}%.`)
  }

  async function runAnnounce(action) {
    if (!selected.size) { setAnnounceErr('Select at least one candidate.'); return }
    if (!jobFilter || jobFilter==='all') { setAnnounceErr('Select a specific job first.'); return }
    setAnnouncing(true); setAnnounceMsg(''); setAnnounceErr(''); setConfirmAct(null)
    try {
      const r = await fetch(`/admin/technical/announce/${jobFilter}`, {
        method:'POST', credentials:'include',
        headers:{'Content-Type':'application/json'},
        body: JSON.stringify({ ids:[...selected], action, reason:disqReason }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'Failed')
      setAnnounceMsg(`✅ ${d.updated} candidate${d.updated!==1?'s':''} ${action==='shortlist'?'final shortlisted':'disqualified'}. ${d.emails_sent} email${d.emails_sent!==1?'s':''} sent.`)
      setSelected(new Set()); loadSessions(jobFilter)
    } catch(e) { setAnnounceErr(`⚠️ ${e.message}`) }
    finally { setAnnouncing(false) }
  }

  // Stats
  const total      = sessions.length
  const started    = sessions.filter(s=>s.status==='started').length
  const submitted  = sessions.filter(s=>s.status==='submitted').length
  const scores     = sessions.filter(s=>s.score!=null).map(s=>s.score)
  const avgScore   = scores.length ? (scores.reduce((a,b)=>a+b,0)/scores.length).toFixed(1) : '—'
  const topScore   = scores.length ? Math.max(...scores).toFixed(1) : '—'

  const stStyle = {
    invited:   { bg:'rgba(234,179,8,0.1)',  border:'rgba(234,179,8,0.3)',  text:'#fde047', label:'📧 Invited'  },
    started:   { bg:'rgba(14,165,233,0.1)', border:'rgba(14,165,233,0.3)', text:'#38bdf8', label:'🔄 In Progress'},
    submitted: { bg:'rgba(34,197,94,0.1)',  border:'rgba(34,197,94,0.3)',  text:'#4ade80', label:'✅ Submitted' },
  }

  function downloadCSV() {
    if (!sortedSessions.length) { alert('No data to export.'); return }
    const job = jobs.find(j=>j.id===jobFilter)?.title || 'all-jobs'
    const headers = ['#','Candidate Name','Email','Language','Score (%)','Status','Submitted At']
    const lines   = [headers.join(',')]
    sortedSessions.forEach((s,i) => {
      lines.push([
        i+1,
        `"${(s.candidate_name||'').replace(/"/g,'""')}"`,
        `"${(s.candidate_email||'').replace(/"/g,'""')}"`,
        s.language||'—',
        s.score!=null?s.score.toFixed(1):'—',
        s.status,
        s.submitted_at||'',
      ].join(','))
    })
    const blob = new Blob([lines.join('\n')], {type:'text/csv;charset=utf-8;'})
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href=url; a.download=`hira-technical-${job.replace(/\s+/g,'-').toLowerCase()}.csv`
    document.body.appendChild(a); a.click(); a.remove()
    URL.revokeObjectURL(url)
  }

  /* ── Detail modal ── */
  function DetailModal({ s }) {
    if (!s) return null
    const qs = s.questions || []
    const as = s.answers   || []
    const pct = s.score != null ? Math.min(100, Math.max(0, s.score)) : null
    const scoreColor = pct>=70?'#4ade80':pct>=45?'#fde047':'#f87171'

    return (
      <div style={{ position:'fixed', inset:0, zIndex:200, background:'rgba(0,0,0,0.7)',
        backdropFilter:'blur(4px)', display:'flex', alignItems:'center', justifyContent:'center', padding:24 }}
        onClick={() => setDetail(null)}>
        <div style={{ width:'100%', maxWidth:780, maxHeight:'90vh', overflowY:'auto',
          background:'#0f172a', border:'1px solid #1e293b', borderRadius:20,
          padding:'28px 30px', boxShadow:'0 32px 80px rgba(0,0,0,0.7)' }}
          onClick={e=>e.stopPropagation()}>

          <div style={{ display:'flex', justifyContent:'space-between', marginBottom:20 }}>
            <div>
              <div style={{ fontSize:11, letterSpacing:2, color:'#818cf8', fontWeight:700, marginBottom:4 }}>
                TECHNICAL INTERVIEW RESULT
              </div>
              <h2 style={{ fontSize:19, fontWeight:800, color:'#f8fafc', margin:0 }}>
                {s.candidate_name || '(unnamed)'}
              </h2>
              <div style={{ fontSize:13, color:'#64748b', marginTop:3 }}>
                {s.candidate_email} · Language: <strong style={{ color:'#c4b5fd' }}>{s.language||'—'}</strong>
              </div>
            </div>
            <div style={{ display:'flex', alignItems:'flex-start', gap:10 }}>
              {pct != null && (
                <div style={{ textAlign:'center', padding:'12px 18px', borderRadius:12,
                  background:`rgba(${pct>=70?'34,197,94':pct>=45?'234,179,8':'239,68,68'},0.1)`,
                  border:`1px solid rgba(${pct>=70?'34,197,94':pct>=45?'234,179,8':'239,68,68'},0.3)` }}>
                  <div style={{ fontSize:26, fontWeight:900, color:scoreColor }}>{pct.toFixed(1)}%</div>
                  <div style={{ fontSize:11, color:'#64748b' }}>Overall Score</div>
                </div>
              )}
              <button onClick={() => setDetail(null)} style={{ background:'none', border:'none',
                color:'#64748b', fontSize:22, cursor:'pointer', padding:4 }}>✕</button>
            </div>
          </div>

          {qs.length === 0 ? (
            <div style={{ color:'#475569', fontSize:14, textAlign:'center', padding:'30px' }}>
              No questions recorded yet.
            </div>
          ) : (
            <div style={{ display:'flex', flexDirection:'column', gap:16 }}>
              {qs.map((q, i) => {
                const ans = as.find(a => a.id === q.id)
                const dc  = {easy:'rgba(34,197,94,0.1)',medium:'rgba(234,179,8,0.1)',hard:'rgba(239,68,68,0.1)'}[q.difficulty]||'rgba(99,102,241,0.1)'
                const dcB = {easy:'rgba(34,197,94,0.3)',medium:'rgba(234,179,8,0.3)',hard:'rgba(239,68,68,0.3)'}[q.difficulty]||'rgba(99,102,241,0.3)'
                const dcT = {easy:'#4ade80',medium:'#fde047',hard:'#f87171'}[q.difficulty]||'#a5b4fc'
                return (
                  <div key={q.id} style={{ padding:'16px 18px', borderRadius:12,
                    background: ans?.correct ? 'rgba(34,197,94,0.05)' : 'rgba(239,68,68,0.04)',
                    border:`1px solid ${ans?.correct ? 'rgba(34,197,94,0.2)' : 'rgba(239,68,68,0.15)'}` }}>
                    <div style={{ display:'flex', justifyContent:'space-between', marginBottom:8, gap:8, flexWrap:'wrap' }}>
                      <div style={{ display:'flex', gap:7, alignItems:'center' }}>
                        <span style={{ fontSize:12.5, fontWeight:700, color:'#64748b' }}>Q{i+1}</span>
                        <span style={{ fontSize:11.5, padding:'2px 8px', borderRadius:999,
                          background:'rgba(129,140,248,0.1)', border:'1px solid rgba(129,140,248,0.25)', color:'#818cf8', fontWeight:600 }}>
                          {q.topic}
                        </span>
                        <span style={{ fontSize:11, padding:'2px 7px', borderRadius:999,
                          background:dc, border:`1px solid ${dcB}`, color:dcT, fontWeight:600, textTransform:'uppercase' }}>
                          {q.difficulty}
                        </span>
                      </div>
                      {ans && (
                        <span style={{ fontWeight:800, fontSize:14,
                          color: ans.correct ? '#4ade80' : '#f87171' }}>
                          {ans.score} / {ans.max_score}
                        </span>
                      )}
                    </div>
                    <p style={{ fontSize:14, color:'#e2e8f0', fontWeight:500, margin:'0 0 10px', lineHeight:1.5 }}>{q.question}</p>
                    {ans ? (
                      <>
                        <div style={{ fontSize:12.5, color:'#64748b', fontWeight:600, marginBottom:4 }}>Candidate's Answer:</div>
                        <div style={{ fontSize:13, color:'#94a3b8', lineHeight:1.65, padding:'10px 12px',
                          borderRadius:9, background:'rgba(15,23,42,0.5)', border:'1px solid #1e293b', marginBottom:8 }}>
                          {ans.answer || '(No answer provided)'}
                        </div>
                        <div style={{ fontSize:12.5, color:'#64748b', fontWeight:600, marginBottom:4 }}>AI Feedback:</div>
                        <div style={{ fontSize:13, color:'#94a3b8', lineHeight:1.6 }}>{ans.feedback}</div>
                      </>
                    ) : (
                      <div style={{ fontSize:13, color:'#475569' }}>Not yet answered.</div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:22 }}>

      {/* Detail modal */}
      {detail && <DetailModal s={detail}/>}

      {/* Header */}
      <section style={CARD}>
        <div style={{ display:'flex', alignItems:'flex-start', gap:12, marginBottom:16 }}>
          <div style={{ width:44, height:44, borderRadius:12, flexShrink:0,
            background:'linear-gradient(135deg,#7c3aed,#a855f7)',
            display:'grid', placeItems:'center', fontSize:20,
            boxShadow:'0 8px 20px rgba(124,58,237,0.3)' }}>🎤</div>
          <div>
            <h2 style={{ fontSize:19, fontWeight:700, color:'#f8fafc', margin:0 }}>Technical Interview</h2>
            <p style={{ color:'#94a3b8', fontSize:13, marginTop:2 }}>
              AI-powered technical interviews. Qwen generates unique questions per candidate and evaluates written answers.
            </p>
          </div>
          <button onClick={() => loadSessions(jobFilter)} style={{ ...BTN_SEC, marginLeft:'auto', flexShrink:0 }}>
            🔄 Refresh
          </button>
        </div>

        {/* Job filter */}
        <div style={{ display:'flex', gap:10, flexWrap:'wrap', alignItems:'center', marginBottom:12 }}>
          <select value={jobFilter} onChange={e => handleJobChange(e.target.value)} style={INP}>
            <option value="all">All technical-enabled jobs</option>
            {techJobs.map(j => <option key={j.id} value={j.id}>{j.title}</option>)}
          </select>
          {techJobs.length === 0 && (
            <span style={{ fontSize:13, color:'#64748b' }}>
              ⚠️ No jobs have technical interview enabled — configure one in the Job Openings tab.
            </span>
          )}
        </div>

        {/* Send invites */}
        {jobFilter !== 'all' && (
          <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
            <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
              <button onClick={handleSendInvites} disabled={sending}
                style={sending ? BTN_DIS : { ...BTN_BASE,
                  background:'linear-gradient(135deg,#7c3aed,#a855f7)', color:'#fff',
                  boxShadow:'0 6px 16px rgba(124,58,237,0.3)' }}>
                {sending ? <><span className="spinner" style={SPIN}/> Sending…</> : '🎤 Send Interview Invites'}
              </button>
            </div>
            {sendMsg && <div style={{ ...SUCCESS, fontSize:13 }}>{sendMsg}</div>}
            {sendErr && <div style={{ ...ERR, fontSize:13 }}>⚠️ {sendErr}</div>}
            <div style={{ fontSize:12, color:'#64748b', padding:'8px 12px', borderRadius:8,
              background:'rgba(15,23,42,0.4)', border:'1px solid #1e293b' }}>
              💡 Sends invite emails to <strong style={{ color:'#c4b5fd' }}>coding-shortlisted</strong> candidates.
              Qwen AI generates a unique question set per candidate when they start the interview.
            </div>
          </div>
        )}
      </section>

      {/* Announce panel */}
      {jobFilter !== 'all' && (
        <section style={{ ...CARD, padding:'18px 22px' }}>
          <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:14 }}>
            <div style={{ width:38, height:38, borderRadius:10, flexShrink:0,
              background:'linear-gradient(135deg,#15803d,#16a34a)',
              display:'grid', placeItems:'center', fontSize:18 }}>🏆</div>
            <div>
              <h3 style={{ fontSize:16, fontWeight:700, color:'#f8fafc', margin:0 }}>Announce Final Results</h3>
              <p style={{ color:'#94a3b8', fontSize:12, margin:0 }}>Shortlist or disqualify based on technical interview score.</p>
            </div>
          </div>

          {/* Auto-select */}
          <div style={{ padding:'12px 14px', borderRadius:10, marginBottom:14,
            background:'rgba(99,102,241,0.06)', border:'1px solid rgba(99,102,241,0.18)' }}>
            <div style={{ fontSize:12, fontWeight:700, color:'#a5b4fc', marginBottom:8, letterSpacing:0.5 }}>
              ⚡ AUTO-SELECT BY SCORE
            </div>
            <div style={{ display:'flex', gap:10, flexWrap:'wrap', alignItems:'center' }}>
              <div style={{ flex:'1 1 200px', display:'flex', flexDirection:'column', gap:4 }}>
                <div style={{ display:'flex', justifyContent:'space-between', fontSize:12.5, color:'#cbd5e1' }}>
                  <span>Min score</span><strong style={{ color:'#818cf8' }}>{cutoffPct}%</strong>
                </div>
                <input type="range" min={0} max={100} value={cutoffPct}
                  onChange={e=>setCutoffPct(Number(e.target.value))}
                  style={{ accentColor:'#6366f1', width:'100%' }}/>
              </div>
              <button onClick={autoSelect} style={BTN_AUTO}>⚡ Select ≥{cutoffPct}%</button>
            </div>
          </div>

          <div style={{ display:'flex', gap:10, flexWrap:'wrap', alignItems:'flex-start' }}>
            <span style={{ fontSize:13, color:'#64748b', alignSelf:'center' }}>
              {selected.size>0 ? <strong style={{ color:'#e2e8f0' }}>{selected.size}</strong> : 'No'} selected
            </span>

            {confirmAct === 'shortlist' ? (
              <div style={{ display:'flex', gap:8 }}>
                <button onClick={() => setConfirmAct(null)} style={BTN_SEC}>Cancel</button>
                <button onClick={() => runAnnounce('shortlist')} disabled={announcing}
                  style={{ ...BTN_BASE, background:'linear-gradient(135deg,#15803d,#16a34a)', color:'#fff' }}>
                  {announcing ? <><span className="spinner" style={SPIN}/> …</> : `✅ Confirm Final Shortlist ${selected.size}`}
                </button>
              </div>
            ) : (
              <button onClick={() => { if(!selected.size){setAnnounceErr('Select at least one.'); return} setConfirmAct('shortlist') }}
                disabled={announcing}
                style={selected.size ? { ...BTN_BASE, background:'linear-gradient(135deg,#15803d,#16a34a)', color:'#fff', boxShadow:'0 6px 16px rgba(22,163,74,0.3)' } : BTN_DIS}>
                ✅ Final Shortlist
              </button>
            )}

            {confirmAct === 'disqualify' ? (
              <div style={{ display:'flex', flexDirection:'column', gap:8, flex:'1 1 300px' }}>
                <input value={disqReason} onChange={e=>setDisqReason(e.target.value)}
                  placeholder="Reason (optional)…" style={{ ...INP, fontSize:13 }}/>
                <div style={{ display:'flex', gap:8 }}>
                  <button onClick={() => { setConfirmAct(null); setDisqReason('') }} style={BTN_SEC}>Cancel</button>
                  <button onClick={() => runAnnounce('disqualify')} disabled={announcing}
                    style={{ ...BTN_BASE, background:'linear-gradient(135deg,#991b1b,#dc2626)', color:'#fff' }}>
                    {announcing ? <><span className="spinner" style={SPIN}/> …</> : `🚫 Disqualify ${selected.size}`}
                  </button>
                </div>
              </div>
            ) : (
              <button onClick={() => { if(!selected.size){setAnnounceErr('Select at least one.'); return} setConfirmAct('disqualify') }}
                disabled={announcing}
                style={selected.size ? { ...BTN_BASE, background:'linear-gradient(135deg,#991b1b,#dc2626)', color:'#fff', boxShadow:'0 6px 16px rgba(220,38,38,0.3)' } : BTN_DIS}>
                🚫 Disqualify
              </button>
            )}

            <div style={{ flex:1 }}/>
            <button onClick={() => setSelected(new Set(sortedSessions.filter(s=>s.status==='submitted').map(s=>s.id)))} style={BTN_SEC}>
              Select All Submitted
            </button>
            <button onClick={() => setSelected(new Set())} style={BTN_SEC}>Clear</button>
          </div>

          {announceMsg && <div style={{ ...SUCCESS, marginTop:12 }}>{announceMsg}</div>}
          {announceErr && <div style={{ ...ERR, marginTop:12 }}>{announceErr}</div>}
        </section>
      )}

      {/* Stats */}
      <section style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(150px,1fr))', gap:14 }}>
        <StatCard icon="📧" label="Invites Sent"  value={total}     tone="indigo"  />
        <StatCard icon="🔄" label="In Progress"   value={started}   tone="sky"     />
        <StatCard icon="✅" label="Submitted"     value={submitted} tone="emerald" />
        <StatCard icon="📈" label="Avg Score"     value={avgScore==='—'?'—':`${avgScore}%`} tone="violet" />
        <StatCard icon="🏆" label="Top Score"     value={topScore==='—'?'—':`${topScore}%`} tone="amber"  />
      </section>

      {/* Sessions table */}
      <section style={{ ...CARD, padding:'18px 20px' }}>
        <div style={{ display:'flex', gap:10, flexWrap:'wrap', alignItems:'center', marginBottom:16 }}>
          <div style={{ position:'relative', flex:'1 1 200px' }}>
            <span style={{ position:'absolute', left:10, top:'50%', transform:'translateY(-50%)', color:'#64748b', fontSize:13 }}>🔍</span>
            <input value={sessionSearch} onChange={e=>setSessionSearch(e.target.value)}
              placeholder="Search name / email…" style={{ ...INP, paddingLeft:32 }}/>
          </div>
          <select value={sessionSort} onChange={e=>setSessionSort(e.target.value)} style={{ ...INP, width:'auto', minWidth:180 }}>
            <option value="score-desc">Score ↓ (highest first)</option>
            <option value="score-asc">Score ↑ (lowest first)</option>
            <option value="name">Name A–Z</option>
            <option value="date">Newest first</option>
          </select>
          <span style={{ color:'#64748b', fontSize:12.5, whiteSpace:'nowrap' }}>
            {sortedSessions.length} / {sessions.length}
          </span>
          <button onClick={downloadCSV} style={{ ...BTN_BASE, padding:'7px 12px', fontSize:12.5,
            background:'rgba(34,197,94,0.1)', color:'#4ade80', border:'1px solid rgba(34,197,94,0.3)',
            marginLeft:'auto' }}>
            📄 CSV
          </button>
        </div>

        {loading ? (
          <div style={{ textAlign:'center', padding:'40px' }}>
            <div className="spinner" style={{ width:36, height:36, border:'3px solid rgba(148,163,184,0.2)',
              borderTopColor:'#818cf8', borderRadius:'50%', animation:'spin 0.9s linear infinite', display:'inline-block' }}/>
          </div>
        ) : sessions.length === 0 ? (
          <div style={{ textAlign:'center', padding:'50px', color:'#475569' }}>
            <div style={{ fontSize:42, marginBottom:10, opacity:0.4 }}>🎤</div>
            <div style={{ fontSize:15, fontWeight:600, color:'#64748b', marginBottom:6 }}>No technical interviews yet</div>
            <div style={{ fontSize:13.5, color:'#475569' }}>
              Enable technical interview on a job, complete the coding round, then click "Send Interview Invites".
            </div>
          </div>
        ) : (
          <div style={{ overflowX:'auto', borderRadius:14, border:'1px solid #1e293b' }}>
            <table style={{ width:'100%', borderCollapse:'separate', borderSpacing:0, fontSize:13 }}>
              <thead>
                <tr style={{ background:'rgba(15,23,42,0.65)' }}>
                  <th style={TH}>
                    <input type="checkbox"
                      checked={sortedSessions.length>0 && sortedSessions.every(s=>selected.has(s.id))}
                      onChange={e => e.target.checked
                        ? setSelected(new Set(sortedSessions.map(s=>s.id)))
                        : setSelected(new Set())}
                      style={{ accentColor:'#6366f1', width:14, height:14, cursor:'pointer' }}/>
                  </th>
                  {['#','Candidate','Language','Score','Status','Submitted','Actions'].map(h => (
                    <th key={h} style={TH}>{h.toUpperCase()}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sortedSessions.map((s, i) => {
                  const st   = stStyle[s.status] || stStyle.invited
                  const pct  = s.score != null ? Math.min(100, Math.max(0, s.score)) : null
                  const isSel = selected.has(s.id)
                  return (
                    <tr key={s.id} onClick={() => toggleSelect(s.id)}
                      style={{ borderBottom:'1px solid rgba(30,41,59,0.6)', cursor:'pointer',
                        background: isSel ? 'rgba(99,102,241,0.08)' : i%2===0 ? 'rgba(15,23,42,0.2)' : 'transparent',
                        transition:'background 0.1s' }}
                      onMouseEnter={e => { if(!isSel) e.currentTarget.style.background='rgba(99,102,241,0.05)' }}
                      onMouseLeave={e => { if(!isSel) e.currentTarget.style.background=i%2===0?'rgba(15,23,42,0.2)':'transparent' }}>

                      <td style={TD} onClick={e=>e.stopPropagation()}>
                        <input type="checkbox" checked={isSel} onChange={() => toggleSelect(s.id)}
                          style={{ accentColor:'#6366f1', width:14, height:14, cursor:'pointer' }}/>
                      </td>
                      <td style={TD}><span style={{ color:'#64748b' }}>{i+1}</span></td>
                      <td style={TD}>
                        <div style={{ fontWeight:600, color:'#e2e8f0' }}>{s.candidate_name || '(unnamed)'}</div>
                        <div style={{ fontSize:11, color:'#475569' }}>{s.candidate_email}</div>
                      </td>
                      <td style={TD}>
                        <span style={{ padding:'3px 10px', borderRadius:999, fontSize:12, fontWeight:700,
                          background:'rgba(99,102,241,0.1)', color:'#a5b4fc', border:'1px solid rgba(99,102,241,0.25)' }}>
                          {s.language || '—'}
                        </span>
                      </td>
                      <td style={{ ...TD, minWidth:140 }}>
                        {pct != null ? (
                          <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                            <div style={{ flex:1, height:7, background:'#0f172a', borderRadius:999,
                              overflow:'hidden', border:'1px solid #1e293b' }}>
                              <div style={{
                                width:`${pct}%`, height:'100%', borderRadius:999,
                                background: pct>=70 ? 'linear-gradient(90deg,#22c55e,#10b981)'
                                           : pct>=45 ? 'linear-gradient(90deg,#f59e0b,#eab308)'
                                           : 'linear-gradient(90deg,#f97316,#ef4444)',
                              }}/>
                            </div>
                            <span style={{ fontWeight:800, fontSize:13, minWidth:40, textAlign:'right',
                              color: pct>=70?'#4ade80':pct>=45?'#fde047':'#f87171' }}>
                              {pct.toFixed(1)}%
                            </span>
                          </div>
                        ) : <span style={{ color:'#475569', fontSize:12 }}>—</span>}
                      </td>
                      <td style={TD}>
                        <span style={{ display:'inline-flex', alignItems:'center', gap:5,
                          padding:'4px 10px', borderRadius:999, fontSize:11.5, fontWeight:700,
                          background:st.bg, color:st.text, border:`1px solid ${st.border}` }}>
                          {st.label}
                        </span>
                      </td>
                      <td style={{ ...TD, whiteSpace:'nowrap', color:'#94a3b8', fontSize:12 }}>
                        {fmt(s.submitted_at) || '—'}
                      </td>
                      <td style={TD} onClick={e=>e.stopPropagation()}>
                        <button onClick={() => setDetail(s)} style={{
                          fontSize:12, color:'#818cf8', fontWeight:600,
                          padding:'4px 10px', border:'1px solid rgba(99,102,241,0.3)',
                          borderRadius:7, background:'none', cursor:'pointer', fontFamily:'inherit',
                          whiteSpace:'nowrap',
                        }}>
                          {s.status==='submitted' ? '📊 Details' : '👁️ View'}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

/* ════════════════════════════════════════════════════════════
   MAIN AdminPage
════════════════════════════════════════════════════════════ */
export default function AdminPage() {
  const { user, logout } = useAuth()
  const navigate         = useNavigate()

  const [records,    setRecords]    = useState([])
  const [jobs,       setJobs]       = useState([])
  const [stats,      setStats]      = useState(null)
  const [loading,    setLoading]    = useState(true)
  const [error,      setError]      = useState('')
  const [activeTab,  setActiveTab]  = useState('dashboard')

  /* dashboard filter state */
  const [search,        setSearch]        = useState('')
  const [rsFilter,      setRsFilter]      = useState('all')
  const [sortBy,        setSortBy]        = useState('date')
  const [confirmClear,  setConfirmClear]  = useState(false)

  const refresh = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const [pRes, jRes] = await Promise.all([
        fetch('/predictions', { credentials:'include' }),
        fetch('/jobs',        { credentials:'include' }),
      ])
      if (!pRes.ok) throw new Error(`HTTP ${pRes.status}`)
      const [pData, jData] = await Promise.all([pRes.json(), jRes.json()])
      setRecords(pData.records || [])
      setStats(pData.stats || null)
      setJobs(jData.jobs || [])
    } catch(e) {
      setError(e.message || 'Could not load data.')
    } finally { setLoading(false) }
  }, [])

  useEffect(() => { refresh() }, [refresh])

  const filtered = useMemo(() => {
    let out = [...records]
    if (rsFilter !== 'all') out = out.filter(r=>(r.result_status||'pending')===rsFilter)
    const q = search.trim().toLowerCase()
    if (q) out = out.filter(r=>
      (r.candidate_name||'').toLowerCase().includes(q)||
      (r.candidate_email||'').toLowerCase().includes(q)||
      (r.job_title||'').toLowerCase().includes(q)||
      (r.resume_filename||'').toLowerCase().includes(q))
    if (sortBy==='date')       out.sort((a,b)=>+new Date(b.created_at)-+new Date(a.created_at))
    if (sortBy==='score-desc') out.sort((a,b)=>b.score-a.score)
    if (sortBy==='score-asc')  out.sort((a,b)=>a.score-b.score)
    if (sortBy==='name')       out.sort((a,b)=>(a.candidate_name||'').localeCompare(b.candidate_name||''))
    return out
  }, [records, rsFilter, search, sortBy])

  const distribution = useMemo(() => {
    const order  = ['< 50','50-59','60-69','70-79','80-89','90+']
    const counts = Object.fromEntries(order.map(k=>[k,0]))
    for (const r of records) if (r.score!=null) counts[scoreBand(r.score)]++
    return order.map(k=>({ band:k, count:counts[k] }))
  }, [records])

  const pieData = useMemo(() => [
    { name:'Shortlisted', value: records.filter(r=>r.result_status==='shortlisted').length },
    { name:'Rejected',    value: records.filter(r=>r.result_status==='rejected').length    },
    { name:'Pending',     value: records.filter(r=>(r.result_status||'pending')==='pending').length },
  ].filter(d=>d.value>0), [records])

  const timeline = useMemo(() =>
    [...records].sort((a,b)=>+new Date(a.created_at)-+new Date(b.created_at)).slice(-20)
      .map((r,i)=>({ idx:i+1, score:r.score, label:(r.candidate_name||'').split(' ')[0]||r.id?.slice(0,6) }))
  , [records])

  async function del(id) {
    try {
      const res = await fetch(`/predictions/${id}`, { method:'DELETE', credentials:'include' })
      if (!res.ok) throw new Error('Delete failed')
      setRecords(p=>p.filter(r=>r.id!==id))
    } catch(e) { alert(e.message) }
  }

  async function clearAll() {
    try {
      const res = await fetch('/predictions', { method:'DELETE', credentials:'include' })
      if (!res.ok) throw new Error('Clear failed')
      setConfirmClear(false); refresh()
    } catch(e) { alert(e.message) }
  }

  async function handleLogout() { await logout(); navigate('/login',{replace:true}) }

  const pendingCount = records.filter(r=>(r.result_status||'pending')==='pending').length
  const TABS = [
    { id:'dashboard', label:'📊 Dashboard' },
    { id:'results',   label:'📋 ATS Screening' },
    { id:'aptitude',  label:'🧠 Aptitude Results' },
    { id:'coding',    label:'💻 Coding Round' },
    { id:'technical', label:'🎤 Technical Interview' },
    { id:'hr',        label:'🧑‍💼 HR Interview' },
    { id:'jobs',      label:'💼 Job Openings' },
  ]

  const ttStyle = { background:'#1e293b', border:'1px solid #334155', borderRadius:10, color:'#e2e8f0', fontSize:12.5 }

  if (loading) return (
    <div style={{ display:'grid', placeItems:'center', minHeight:300 }}>
      <div className="spinner" style={{ width:40, height:40, border:'4px solid rgba(148,163,184,0.2)',
        borderTopColor:'#818cf8', borderRadius:'50%', animation:'spin 0.9s linear infinite' }} />
    </div>
  )

  return (
    <div style={{ display:'flex', flexDirection:'column', gap:26 }}>

      {/* ── Header ── */}
      <section style={{ padding:'24px 28px', borderRadius:20,
        background:'linear-gradient(135deg,#0b1120,#1e1b4b)', border:'1px solid #312e81',
        display:'flex', alignItems:'center', justifyContent:'space-between', gap:20, flexWrap:'wrap' }}>
        <div>
          <div style={{ fontSize:12, letterSpacing:2, color:'#a78bfa', fontWeight:700, marginBottom:4 }}>ADMINISTRATION</div>
          <h1 style={{ fontSize:26, fontWeight:800, color:'#f8fafc', letterSpacing:'-0.4px' }}>ATS Screening Dashboard</h1>
          <p style={{ color:'#94a3b8', marginTop:6, fontSize:13.5 }}>
            Logged in as <strong style={{ color:'#c7d2fe' }}>{user?.email}</strong>
            <span style={{ marginLeft:10, fontSize:11.5, fontWeight:600,
              background:'rgba(124,58,237,0.2)', color:'#a78bfa',
              border:'1px solid rgba(124,58,237,0.4)', borderRadius:999, padding:'2px 8px' }}>Admin</span>
          </p>
        </div>
        <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
          <button onClick={refresh}       style={BTN_SEC}>🔄 Refresh</button>
          <button onClick={handleLogout}  style={BTN_LOGOUT}>🚪 Logout</button>
        </div>
      </section>

      {/* ── Tabs ── */}
      <div style={{ display:'flex', gap:8 }}>
        {TABS.map(tab=>(
          <button key={tab.id} onClick={()=>setActiveTab(tab.id)} style={{
            padding:'9px 18px', borderRadius:10, fontSize:14, fontWeight:600,
            cursor:'pointer', border:'none', transition:'all 0.15s', fontFamily:'inherit',
            background:activeTab===tab.id?'linear-gradient(135deg,#6366f1,#8b5cf6)':'rgba(30,41,59,0.7)',
            color:activeTab===tab.id?'#fff':'#94a3b8',
            boxShadow:activeTab===tab.id?'0 4px 14px rgba(99,102,241,0.3)':'none',
            position:'relative',
          }}>
            {tab.label}
            {tab.id==='results' && pendingCount>0 && (
              <span style={{ position:'absolute', top:-6, right:-6, background:'#f59e0b', color:'#000',
                borderRadius:999, fontSize:10, fontWeight:800, padding:'1px 6px', border:'2px solid #0f1117' }}>
                {pendingCount}
              </span>
            )}
          </button>
        ))}
      </div>

      {error && <div style={ERR}>⚠️ {error}</div>}

      {/* ══ DASHBOARD ══ */}
      {activeTab==='dashboard' && (
        <>
          {stats && (
            <section style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(200px,1fr))', gap:16 }}>
              <StatCard icon="💼" label="Job Openings"      value={`${jobs.filter(j=>j.is_open).length} open / ${jobs.length}`}  tone="violet"  />
              <StatCard icon="👥" label="Total Applications" value={stats.total}                       tone="indigo"  />
              <StatCard icon="⏳" label="Pending Review"     value={stats.pending??0}                  tone="yellow"  />
              <StatCard icon="✅" label="Shortlisted"        value={stats.shortlisted}                 tone="emerald"
                delta={stats.total?`${stats.shortlist_rate}%`:undefined} />
              <StatCard icon="❌" label="Rejected"           value={stats.rejected}                    tone="rose"    />
              <StatCard icon="📈" label="Avg ATS Score"      value={`${stats.avg_score}%`}             tone="sky"     />
            </section>
          )}

          {/* charts */}
          <section style={{ display:'grid', gridTemplateColumns:'1.4fr 1fr 1fr', gap:16 }}>
            <div style={CHART_CARD}>
              <div style={CHART_HDR}>
                <div><div style={CHART_LBL}>DISTRIBUTION</div><div style={CHART_TTL}>ATS Scores by Band</div></div>
                <div style={{ fontSize:12, color:'#64748b' }}>{records.length} total</div>
              </div>
              <div style={{ width:'100%', height:260 }}>
                {distribution.some(d=>d.count>0) ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={distribution} margin={{ top:10, right:10, left:-10, bottom:0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                      <XAxis dataKey="band" stroke="#64748b" fontSize={12} />
                      <YAxis stroke="#64748b" fontSize={12} allowDecimals={false} />
                      <Tooltip contentStyle={ttStyle} cursor={{ fill:'rgba(99,102,241,0.08)' }} />
                      <Bar dataKey="count" radius={[8,8,0,0]}>
                        {distribution.map((e,i)=>(
                          <Cell key={i} fill={e.band==='< 50'?'#ef4444':e.band==='50-59'?'#f59e0b':e.band==='60-69'?'#eab308':e.band==='70-79'?'#84cc16':e.band==='80-89'?'#22c55e':'#10b981'} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                ) : <EmptyChart />}
              </div>
            </div>

            <div style={CHART_CARD}>
              <div style={CHART_HDR}><div><div style={CHART_LBL}>OUTCOME</div><div style={CHART_TTL}>Result Breakdown</div></div></div>
              <div style={{ width:'100%', height:240 }}>
                {pieData.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={pieData} dataKey="value" nameKey="name" innerRadius={50} outerRadius={80} paddingAngle={3}>
                        {pieData.map((_,i)=><Cell key={i} fill={PIE_COLORS[i%PIE_COLORS.length]} />)}
                      </Pie>
                      <Tooltip contentStyle={ttStyle} />
                    </PieChart>
                  </ResponsiveContainer>
                ) : <EmptyChart />}
              </div>
              {pieData.length>0 && (
                <div style={{ display:'flex', justifyContent:'center', gap:16, marginTop:4, flexWrap:'wrap' }}>
                  {pieData.map((d,i)=>(
                    <div key={d.name} style={{ display:'flex', alignItems:'center', gap:5, fontSize:12, color:'#cbd5e1' }}>
                      <span style={{ width:10, height:10, borderRadius:3, background:PIE_COLORS[i], display:'inline-block' }} />
                      {d.name} <span style={{ color:'#64748b' }}>({d.value})</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div style={CHART_CARD}>
              <div style={CHART_HDR}><div><div style={CHART_LBL}>RECENT</div><div style={CHART_TTL}>Score Trend</div></div></div>
              <div style={{ width:'100%', height:260 }}>
                {timeline.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={timeline} margin={{ top:10, right:10, left:-10, bottom:0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                      <XAxis dataKey="label" stroke="#64748b" fontSize={11} />
                      <YAxis stroke="#64748b" fontSize={12} domain={[0,100]} />
                      <Tooltip contentStyle={ttStyle} />
                      <Line type="monotone" dataKey="score" stroke="#8b5cf6" strokeWidth={3}
                        dot={{ fill:'#8b5cf6', r:4 }} activeDot={{ r:6 }} />
                    </LineChart>
                  </ResponsiveContainer>
                ) : <EmptyChart />}
              </div>
            </div>
          </section>

          {/* history table */}
          <section style={{ ...CARD, padding:'18px 20px' }}>
            <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:12, flexWrap:'wrap', marginBottom:14 }}>
              <div>
                <h3 style={{ fontSize:16, fontWeight:700, color:'#f8fafc' }}>Submission History</h3>
                <p style={{ fontSize:12.5, color:'#64748b', marginTop:2 }}>
                  Showing <strong style={{ color:'#e2e8f0' }}>{filtered.length}</strong> of {records.length}
                </p>
              </div>
              <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
                <div style={{ position:'relative' }}>
                  <span style={{ position:'absolute', left:10, top:'50%', transform:'translateY(-50%)', color:'#64748b', fontSize:13 }}>🔍</span>
                  <input value={search} onChange={e=>setSearch(e.target.value)}
                    placeholder="Search…" style={{ ...INP, paddingLeft:32, width:220 }} />
                </div>
                <select value={rsFilter} onChange={e=>setRsFilter(e.target.value)} style={INP}>
                  <option value="all">All statuses</option>
                  <option value="pending">Pending</option>
                  <option value="shortlisted">Shortlisted</option>
                  <option value="rejected">Rejected</option>
                </select>
                <select value={sortBy} onChange={e=>setSortBy(e.target.value)} style={INP}>
                  <option value="date">Newest first</option>
                  <option value="score-desc">Score ↓</option>
                  <option value="score-asc">Score ↑</option>
                  <option value="name">Name A–Z</option>
                </select>
                {records.length>0 && (
                  confirmClear ? (
                    <div style={{ display:'flex', gap:8 }}>
                      <button onClick={()=>setConfirmClear(false)} style={BTN_SEC}>Cancel</button>
                      <button onClick={clearAll} style={{ ...BTN_SEC, background:'linear-gradient(135deg,#991b1b,#dc2626)', color:'white', border:'none' }}>
                        ⚠️ Confirm Delete All
                      </button>
                    </div>
                  ) : (
                    <button onClick={()=>setConfirmClear(true)} style={BTN_SEC}>🗑️ Clear all</button>
                  )
                )}
              </div>
            </div>

            <div style={{ overflowX:'auto', borderRadius:14, border:'1px solid #1e293b' }}>
              <table style={{ width:'100%', borderCollapse:'separate', borderSpacing:0, fontSize:13.5 }}>
                <thead>
                  <tr style={{ background:'rgba(15,23,42,0.6)' }}>
                    {['#','Candidate','Email','Position','File','Score','Result','Submitted','Actions'].map(h=>(
                      <th key={h} style={TH}>{h.toUpperCase()}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filtered.length===0 ? (
                    <tr><td colSpan={9} style={{ padding:'60px 24px', textAlign:'center', color:'#64748b' }}>
                      <div style={{ fontSize:40, marginBottom:10, opacity:0.45 }}>📭</div>
                      {records.length===0?'No applications yet.':'No records match your filters.'}
                    </td></tr>
                  ) : filtered.map((r,i)=>{
                    const rs  = RS[r.result_status||'pending']||RS.pending
                    const pct = Math.min(Math.max(r.score||0,0),100)
                    return (
                      <tr key={r.id}
                        style={{ borderBottom:'1px solid rgba(30,41,59,0.6)', background:i%2===0?'rgba(15,23,42,0.2)':'transparent' }}
                        onMouseEnter={e=>(e.currentTarget.style.background='rgba(99,102,241,0.06)')}
                        onMouseLeave={e=>(e.currentTarget.style.background=i%2===0?'rgba(15,23,42,0.2)':'transparent')}>
                        <td style={TD}><span style={{ color:'#64748b' }}>{i+1}</span></td>
                        <td style={TD}>
                          <div style={{ fontWeight:600, color:'#e2e8f0' }}>{r.candidate_name||<span style={{ color:'#475569' }}>(unnamed)</span>}</div>
                          <div style={{ fontSize:11, color:'#475569' }}>{r.id?.slice(0,8)}</div>
                        </td>
                        <td style={TD}><span style={{ color:'#94a3b8', fontSize:12 }}>{r.candidate_email||'—'}</span></td>
                        <td style={TD}><span style={{ color:'#cbd5e1', fontSize:13 }}>{r.job_title||'—'}</span></td>
                        <td style={TD}><span style={{ color:'#94a3b8', fontSize:12 }}>📄 {r.resume_filename}</span></td>
                        <td style={{ ...TD, minWidth:150 }}>
                          <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                            <div style={{ flex:1, height:7, background:'#0f172a', borderRadius:999, overflow:'hidden', border:'1px solid #1e293b' }}>
                              <div style={{ width:`${pct}%`, height:'100%', borderRadius:999,
                                background:pct>=75?'linear-gradient(90deg,#22c55e,#10b981)':'linear-gradient(90deg,#f97316,#ef4444)' }} />
                            </div>
                            <span style={{ color:pct>=75?'#4ade80':'#fb923c', fontWeight:700, fontSize:13, minWidth:40, textAlign:'right' }}>
                              {r.score??'—'}%
                            </span>
                          </div>
                        </td>
                        <td style={TD}>
                          <span style={{ display:'inline-flex', alignItems:'center', gap:5, padding:'4px 10px',
                            borderRadius:999, fontSize:11.5, fontWeight:700,
                            background:rs.bg, color:rs.text, border:`1px solid ${rs.border}` }}>{rs.label}</span>
                        </td>
                        <td style={{ ...TD, whiteSpace:'nowrap', color:'#cbd5e1', fontSize:12 }}>{fmt(r.created_at)}</td>
                        <td style={TD}>
                          <button onClick={()=>del(r.id)} style={{ background:'rgba(239,68,68,0.1)', color:'#f87171',
                            border:'1px solid rgba(239,68,68,0.25)', borderRadius:8, padding:'5px 10px',
                            cursor:'pointer', fontSize:12, fontWeight:600 }}>Delete</button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* ══ RESULTS ══ */}
      {activeTab==='results' && <ResultsPanel records={records} jobs={jobs} onRefresh={refresh} />}

      {/* ══ APTITUDE ══ */}
      {activeTab==='aptitude' && <AptitudeTab jobs={jobs} records={records} onRefreshJobs={refresh} />}

      {/* ══ CODING ══ */}
      {activeTab==='coding' && <CodingRoundTab jobs={jobs} records={records} />}

      {/* ══ TECHNICAL ══ */}
      {activeTab==='technical' && <TechnicalInterviewTab jobs={jobs} records={records} />}

      {/* ══ HR INTERVIEW ══ */}
      {activeTab==='hr' && <HRInterviewTab jobs={jobs} records={records} />}

      {/* ══ JOBS ══ */}
      {activeTab==='jobs' && <JobsTab />}
    </div>
  )
}

/* ─── shared style constants ─── */
const CARD       = { background:'rgba(30,41,59,0.5)', borderRadius:18, border:'1px solid #1e293b', padding:'18px 20px' }
const CHART_CARD = { background:'rgba(30,41,59,0.5)', borderRadius:18, border:'1px solid #1e293b', padding:'18px 20px 14px' }
const CHART_HDR  = { display:'flex', alignItems:'flex-start', justifyContent:'space-between', marginBottom:6 }
const CHART_LBL  = { fontSize:11, letterSpacing:1.5, color:'#64748b', fontWeight:700 }
const CHART_TTL  = { fontSize:16, fontWeight:700, color:'#e2e8f0', marginTop:2 }
const FLD        = { display:'flex', flexDirection:'column', gap:6 }
const LBL        = { fontSize:13, fontWeight:600, color:'#cbd5e1' }
const INP        = { background:'#0f172a', border:'1px solid #334155', borderRadius:10, color:'#e2e8f0', padding:'10px 12px', fontSize:13.5, outline:'none', fontFamily:'inherit', width:'100%' }
const ERR        = { background:'#2d0a0a', border:'1px solid #dc2626', borderRadius:10, padding:'12px 14px', color:'#f87171', fontSize:13.5 }
const SUCCESS    = { background:'rgba(22,163,74,0.1)', border:'1px solid rgba(22,163,74,0.35)', borderRadius:10, padding:'11px 14px', color:'#4ade80', fontSize:13.5 }
const BTN_BASE   = { padding:'10px 14px', borderRadius:10, fontWeight:600, fontSize:13.5, cursor:'pointer', border:'none', fontFamily:'inherit', display:'flex', alignItems:'center', gap:6 }
const BTN_PRI    = { ...BTN_BASE, background:'linear-gradient(135deg,#6366f1,#8b5cf6)', color:'#fff', boxShadow:'0 8px 20px rgba(99,102,241,0.3)' }
const BTN_DIS    = { ...BTN_BASE, background:'#1e293b', color:'#475569', cursor:'not-allowed' }
const BTN_SEC    = { ...BTN_BASE, background:'rgba(30,41,59,0.7)', color:'#cbd5e1', border:'1px solid #334155' }
const BTN_LOGOUT = { ...BTN_BASE, background:'rgba(220,38,38,0.1)', color:'#f87171', border:'1px solid rgba(220,38,38,0.3)' }
const BTN_SHORTLIST = { ...BTN_BASE, background:'linear-gradient(135deg,#15803d,#16a34a)', color:'#fff', boxShadow:'0 6px 16px rgba(22,163,74,0.3)' }
const BTN_REJECT    = { ...BTN_BASE, background:'linear-gradient(135deg,#991b1b,#dc2626)', color:'#fff', boxShadow:'0 6px 16px rgba(220,38,38,0.3)' }
const BTN_AUTO      = { ...BTN_BASE, padding:'7px 14px', fontSize:13, background:'rgba(99,102,241,0.12)', color:'#a5b4fc', border:'1px solid rgba(99,102,241,0.25)' }
const SPIN       = { width:16, height:16, border:'2px solid rgba(255,255,255,0.3)', borderTopColor:'#fff', borderRadius:'50%', animation:'spin 0.8s linear infinite', display:'inline-block', flexShrink:0 }
