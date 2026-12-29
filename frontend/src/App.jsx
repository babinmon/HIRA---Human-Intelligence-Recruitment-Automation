import { useState, useRef } from 'react'

const STATUS_COLORS = {
  Selected: { bg: '#052e16', border: '#16a34a', text: '#4ade80' },
  Rejected: { bg: '#2d0a0a', border: '#dc2626', text: '#f87171' },
}

export default function App() {
  const [file, setFile]         = useState(null)
  const [jd, setJd]             = useState('')
  const [threshold, setThreshold] = useState(75)
  const [result, setResult]     = useState(null)
  const [loading, setLoading]   = useState(false)
  const [error, setError]       = useState('')
  const [dragging, setDragging] = useState(false)
  const inputRef = useRef()

  function handleFile(f) {
    if (!f) return
    const ext = f.name.split('.').pop().toLowerCase()
    if (!['pdf', 'txt'].includes(ext)) {
      setError('Only PDF or TXT files are supported.')
      return
    }
    setFile(f)
    setError('')
    setResult(null)
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (!file) { setError('Please upload a resume.'); return }
    if (!jd.trim()) { setError('Please enter a job description.'); return }

    setLoading(true)
    setError('')
    setResult(null)

    const form = new FormData()
    form.append('resume', file)
    form.append('job_description', jd)
    form.append('threshold', threshold)

    try {
      const res = await fetch('/predict', { method: 'POST', body: form })
      const data = await res.json()
      if (data.error) throw new Error(data.error)
      setResult(data)
    } catch (err) {
      setError(err.message || 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }

  const colors = result ? (STATUS_COLORS[result.status] || STATUS_COLORS.Rejected) : null
  const scorePercent = result ? Math.min(result.score, 100) : 0

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '40px 16px' }}>

      {/* Header */}
      <div style={{ textAlign: 'center', marginBottom: 36 }}>
        <h1 style={{ fontSize: 32, fontWeight: 700, letterSpacing: '-0.5px' }}>
          <span style={{ color: '#6366f1' }}>HIRA</span> ATS Resume Screener
        </h1>
        <p style={{ color: '#94a3b8', marginTop: 6 }}>Upload your resume and paste a job description to get an ATS compatibility score.</p>
      </div>

      <form onSubmit={handleSubmit} style={{ width: '100%', maxWidth: 680, display: 'flex', flexDirection: 'column', gap: 20 }}>

        {/* Drop zone */}
        <div
          onClick={() => inputRef.current.click()}
          onDragOver={e => { e.preventDefault(); setDragging(true) }}
          onDragLeave={() => setDragging(false)}
          onDrop={e => { e.preventDefault(); setDragging(false); handleFile(e.dataTransfer.files[0]) }}
          style={{
            border: `2px dashed ${dragging ? '#6366f1' : file ? '#16a34a' : '#334155'}`,
            borderRadius: 12,
            padding: '36px 24px',
            textAlign: 'center',
            cursor: 'pointer',
            background: dragging ? '#1e1b4b' : '#1e293b',
            transition: 'all 0.2s',
          }}
        >
          <input ref={inputRef} type="file" accept=".pdf,.txt" style={{ display: 'none' }} onChange={e => handleFile(e.target.files[0])} />
          <div style={{ fontSize: 36 }}>{file ? '📄' : '⬆️'}</div>
          <div style={{ marginTop: 8, fontWeight: 600 }}>
            {file ? file.name : 'Click or drag & drop your resume'}
          </div>
          <div style={{ color: '#64748b', fontSize: 13, marginTop: 4 }}>PDF or TXT, max 10 MB</div>
          {file && (
            <button
              type="button"
              onClick={e => { e.stopPropagation(); setFile(null); setResult(null) }}
              style={{ marginTop: 10, background: 'none', border: 'none', color: '#f87171', cursor: 'pointer', fontSize: 13 }}
            >
              Remove
            </button>
          )}
        </div>

        {/* Job description */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label style={{ fontWeight: 600, color: '#cbd5e1' }}>Job Description</label>
          <textarea
            value={jd}
            onChange={e => setJd(e.target.value)}
            rows={7}
            placeholder="Paste the full job description here..."
            style={{
              background: '#1e293b', border: '1px solid #334155', borderRadius: 10,
              color: '#e2e8f0', padding: '12px 14px', fontSize: 14,
              resize: 'vertical', outline: 'none', lineHeight: 1.6,
            }}
          />
        </div>

        {/* Threshold */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <label style={{ fontWeight: 600, color: '#cbd5e1', whiteSpace: 'nowrap' }}>
            Shortlist Threshold: <span style={{ color: '#6366f1' }}>{threshold}%</span>
          </label>
          <input
            type="range" min={0} max={100} value={threshold}
            onChange={e => setThreshold(Number(e.target.value))}
            style={{ flex: 1, accentColor: '#6366f1' }}
          />
        </div>

        {/* Error */}
        {error && (
          <div style={{ background: '#2d0a0a', border: '1px solid #dc2626', borderRadius: 10, padding: '12px 16px', color: '#f87171', fontSize: 14 }}>
            {error}
          </div>
        )}

        {/* Submit */}
        <button
          type="submit"
          disabled={loading}
          style={{
            background: loading ? '#334155' : '#6366f1',
            color: '#fff', border: 'none', borderRadius: 10,
            padding: '14px', fontSize: 16, fontWeight: 700,
            cursor: loading ? 'not-allowed' : 'pointer',
            transition: 'background 0.2s',
          }}
        >
          {loading ? 'Analyzing…' : 'Check ATS Score'}
        </button>
      </form>

      {/* Result */}
      {result && colors && (
        <div style={{
          marginTop: 36, width: '100%', maxWidth: 680,
          background: colors.bg, border: `1px solid ${colors.border}`,
          borderRadius: 16, padding: '32px 28px', textAlign: 'center',
        }}>
          {/* Score circle */}
          <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', marginBottom: 20 }}>
            <svg width="140" height="140" viewBox="0 0 140 140">
              <circle cx="70" cy="70" r="58" fill="none" stroke="#1e293b" strokeWidth="12" />
              <circle
                cx="70" cy="70" r="58" fill="none"
                stroke={colors.border} strokeWidth="12"
                strokeDasharray={`${2 * Math.PI * 58}`}
                strokeDashoffset={`${2 * Math.PI * 58 * (1 - scorePercent / 100)}`}
                strokeLinecap="round"
                transform="rotate(-90 70 70)"
                style={{ transition: 'stroke-dashoffset 1s ease' }}
              />
            </svg>
            <div style={{ position: 'absolute', textAlign: 'center' }}>
              <div style={{ fontSize: 30, fontWeight: 800, color: colors.text }}>{result.score}%</div>
              <div style={{ fontSize: 12, color: '#94a3b8' }}>ATS Score</div>
            </div>
          </div>

          <div style={{ fontSize: 22, fontWeight: 700, color: colors.text }}>
            {result.status === 'Selected' ? 'Shortlisted' : result.status}
          </div>
          <div style={{ color: '#94a3b8', marginTop: 8, fontSize: 14 }}>
            {result.status === 'Selected'
              ? `Your resume scored above the ${threshold}% threshold.`
              : `Your resume scored below the ${threshold}% threshold.`}
          </div>
        </div>
      )}
    </div>
  )
}
