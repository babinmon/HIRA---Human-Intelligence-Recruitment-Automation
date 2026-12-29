import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { User, Briefcase, Clock, ArrowLeft, ArrowRight, Loader2, Wifi, WifiOff } from 'lucide-react'
import { useInterviewStore } from '../store/interview'
import { ROLES, EXPERIENCE_LEVELS, type CandidateForm } from '../types'
import { api } from '../api/client'

type BackendStatus = 'checking' | 'ok' | 'error'

export default function OnboardPage() {
  const { setPage, startInterview, loading, error, clearError } = useInterviewStore()

  const [form, setForm] = useState<CandidateForm>({
    name:       '',
    role:       ROLES[0],
    experience: EXPERIENCE_LEVELS[1],
  })
  const [touched,       setTouched]       = useState(false)
  const [backendStatus, setBackendStatus] = useState<BackendStatus>('checking')

  // ── Probe the backend as soon as this page mounts ─────────────────────
  useEffect(() => {
    clearError()
    let cancelled = false
    api.health()
      .then(() => { if (!cancelled) setBackendStatus('ok') })
      .catch(() => { if (!cancelled) setBackendStatus('error') })
    return () => { cancelled = true }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const nameError = touched && !form.name.trim()

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setTouched(true)
    if (!form.name.trim()) return
    if (backendStatus === 'error') return   // guard — show the banner instead
    await startInterview(form)
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-12">
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="w-full max-w-lg"
      >
        {/* ── Back button ── */}
        <button
          onClick={() => setPage('welcome')}
          className="flex items-center gap-1.5 text-slate-500 hover:text-slate-300 text-sm transition-colors mb-6"
        >
          <ArrowLeft className="w-4 h-4" /> Back
        </button>

        {/* ── Header ── */}
        <div className="flex items-center gap-3 mb-6">
          <div className="w-10 h-10 rounded-2xl bg-brand-400/10 border border-brand-400/30 flex items-center justify-center text-xl">
            🎯
          </div>
          <div>
            <h1 className="text-2xl font-bold text-white">Candidate Details</h1>
            <p className="text-slate-500 text-sm">Tell us about yourself before we begin</p>
          </div>
        </div>

        {/* ── Backend status banner ── */}
        {backendStatus === 'checking' && (
          <div className="flex items-center gap-2 px-4 py-3 rounded-xl bg-surface-card border border-surface-border text-slate-400 text-sm mb-4 animate-pulse">
            <Loader2 className="w-4 h-4 animate-spin text-brand-400 shrink-0" />
            Connecting to HIRA backend…
          </div>
        )}

        {backendStatus === 'error' && (
          <div className="flex items-start gap-3 px-4 py-3 rounded-xl bg-red-900/20 border border-red-700/40 text-red-300 text-sm mb-4">
            <WifiOff className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Cannot reach the backend</p>
              <p className="text-xs text-red-400/80 mt-0.5">
                Make sure the FastAPI server is running:<br />
                <code className="font-mono text-red-300">python -m uvicorn api.server:app --port 8000</code>
              </p>
              <button
                className="text-xs text-red-400 underline mt-1"
                onClick={() => {
                  setBackendStatus('checking')
                  api.health()
                    .then(() => setBackendStatus('ok'))
                    .catch(() => setBackendStatus('error'))
                }}
              >
                Retry connection
              </button>
            </div>
          </div>
        )}

        {backendStatus === 'ok' && (
          <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-green-900/20 border border-green-700/30 text-green-400 text-xs mb-4">
            <Wifi className="w-3.5 h-3.5 shrink-0" />
            Connected to HIRA backend — RAG engine ready
          </div>
        )}

        {/* ── API error from store ── */}
        {error && (
          <div className="flex items-start gap-3 px-4 py-3 rounded-xl bg-red-900/20 border border-red-700/40 text-red-300 text-sm mb-4">
            <span className="shrink-0 mt-0.5">⚠</span>
            <div className="flex-1">
              <p className="font-semibold">Error starting interview</p>
              <p className="text-xs text-red-400/80 mt-0.5">{error}</p>
            </div>
            <button onClick={clearError} className="text-red-500 hover:text-red-300 text-lg leading-none">×</button>
          </div>
        )}

        {/* ── Form ── */}
        <form onSubmit={handleSubmit} className="card p-6 flex flex-col gap-6">

          {/* Name */}
          <div>
            <label className="flex items-center gap-2 text-sm font-medium text-slate-300 mb-2">
              <User className="w-4 h-4 text-brand-400" />
              Full Name
            </label>
            <input
              type="text"
              className={`input ${nameError ? 'border-red-500 focus:border-red-500' : ''}`}
              placeholder="e.g. Jane Doe"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              autoFocus
            />
            {nameError && <p className="text-xs text-red-400 mt-1">Please enter your name.</p>}
          </div>

          {/* Role */}
          <div>
            <label className="flex items-center gap-2 text-sm font-medium text-slate-300 mb-2">
              <Briefcase className="w-4 h-4 text-brand-400" />
              Role Applying For
            </label>
            <div className="relative">
              <select
                className="select pr-10"
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
              >
                {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
              <div className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400">▾</div>
            </div>
          </div>

          {/* Experience */}
          <div>
            <label className="flex items-center gap-2 text-sm font-medium text-slate-300 mb-2">
              <Clock className="w-4 h-4 text-brand-400" />
              Experience Level
            </label>
            <div className="grid grid-cols-3 gap-2">
              {EXPERIENCE_LEVELS.map((exp) => (
                <button
                  key={exp}
                  type="button"
                  onClick={() => setForm({ ...form, experience: exp })}
                  className={`py-2 px-3 rounded-xl text-sm font-medium border transition-all duration-150 ${
                    form.experience === exp
                      ? 'bg-brand-400/20 border-brand-400/60 text-brand-400'
                      : 'bg-surface border-surface-border text-slate-400 hover:border-slate-500 hover:text-slate-300'
                  }`}
                >
                  {exp}
                </button>
              ))}
            </div>
          </div>

          {/* Preview */}
          {form.name.trim() && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              className="bg-brand-400/5 border border-brand-400/20 rounded-xl p-4"
            >
              <p className="text-xs text-slate-500 uppercase tracking-wide mb-1">Interview Preview</p>
              <p className="text-sm text-slate-300">
                <span className="font-semibold text-white">{form.name.trim()}</span>
                {' · '}{form.role}{' · '}{form.experience}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                10–15 adaptive questions · 10 competency dimensions
              </p>
            </motion.div>
          )}

          {/* Submit */}
          <button
            type="submit"
            disabled={loading || backendStatus !== 'ok'}
            className="btn-primary py-3 w-full mt-1 shadow-lg shadow-brand-400/20 disabled:opacity-50"
          >
            {loading ? (
              <><Loader2 className="w-4 h-4 animate-spin" /> Starting interview…</>
            ) : backendStatus === 'checking' ? (
              <><Loader2 className="w-4 h-4 animate-spin" /> Connecting…</>
            ) : backendStatus === 'error' ? (
              <>Backend offline — retry above</>
            ) : (
              <>Begin Interview <ArrowRight className="w-4 h-4" /></>
            )}
          </button>
        </form>
      </motion.div>
    </div>
  )
}
