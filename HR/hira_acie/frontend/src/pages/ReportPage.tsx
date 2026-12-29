import { useRef } from 'react'
import { motion } from 'framer-motion'
import {
  RadarChart, PolarGrid, PolarAngleAxis, Radar,
  ResponsiveContainer, Tooltip,
} from 'recharts'
import { Download, RotateCcw, CheckCircle, AlertTriangle, Eye, MessageSquare } from 'lucide-react'
import { useInterviewStore } from '../store/interview'
import { COMPETENCY_KEYS, COMPETENCY_LABELS, type CompetencyKey, type Recommendation } from '../types'
import RecommendationBadge from '../components/RecommendationBadge'
import ScoreBar from '../components/ScoreBar'

/* ── Recommendation colour map ─────────────────────────────────────────────── */
const REC_COLORS: Record<Recommendation, string> = {
  'Strong Hire': 'text-green-400',
  'Hire':        'text-emerald-400',
  'Borderline':  'text-amber-400',
  'No Hire':     'text-red-400',
}

/* ── Score circle ───────────────────────────────────────────────────────────── */
function ScoreCircle({ score }: { score: number }) {
  const r   = 52
  const circ = 2 * Math.PI * r
  const fill  = circ - (circ * score) / 100
  const color = score >= 80 ? '#22c55e' : score >= 65 ? '#f59e0b' : '#ef4444'

  return (
    <svg width="128" height="128" viewBox="0 0 128 128" className="shrink-0">
      <circle cx="64" cy="64" r={r} fill="none" stroke="#1e2638" strokeWidth="10" />
      <circle
        cx="64" cy="64" r={r} fill="none"
        stroke={color} strokeWidth="10"
        strokeDasharray={circ}
        strokeDashoffset={fill}
        strokeLinecap="round"
        transform="rotate(-90 64 64)"
        style={{ transition: 'stroke-dashoffset 1s ease' }}
      />
      <text x="64" y="60" textAnchor="middle" fill="white" fontSize="22" fontWeight="700" fontFamily="monospace">
        {score.toFixed(0)}
      </text>
      <text x="64" y="80" textAnchor="middle" fill="#94a3b8" fontSize="11">
        / 100
      </text>
    </svg>
  )
}

/* ── Radar tooltip ──────────────────────────────────────────────────────────── */
function CustomTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: { subject: string; score: number } }> }) {
  if (!active || !payload?.length) return null
  const { subject, score } = payload[0].payload
  return (
    <div className="card-sm px-3 py-2 text-xs">
      <p className="font-semibold text-white">{subject}</p>
      <p className="text-brand-400">{score.toFixed(1)} / 10</p>
    </div>
  )
}

/* ── Transcript message ─────────────────────────────────────────────────────── */
function TranscriptMsg({ role, text }: { role: string; text: string }) {
  if (role === 'system') return null
  const isAI = role === 'ai'
  return (
    <div className={`flex gap-3 ${isAI ? '' : 'flex-row-reverse'}`}>
      <div className={`w-6 h-6 rounded-full text-xs flex items-center justify-center shrink-0 mt-0.5 ${
        isAI ? 'bg-brand-400/20 border border-brand-400/30' : 'bg-green-500/20 border border-green-500/30'
      }`}>
        {isAI ? '🤖' : '👤'}
      </div>
      <div className={`text-xs text-slate-300 leading-relaxed max-w-[80%] ${isAI ? '' : 'text-right'}`}>
        <span className={`font-semibold text-[10px] uppercase tracking-wide block mb-0.5 ${isAI ? 'text-brand-400' : 'text-green-400'}`}>
          {isAI ? 'Alex' : 'You'}
        </span>
        {text}
      </div>
    </div>
  )
}

/* ── Main Report Page ────────────────────────────────────────────────────────── */
export default function ReportPage() {
  const { report, messages, resetInterview } = useInterviewStore()
  const transcriptRef = useRef<HTMLDivElement>(null)

  if (!report) return (
    <div className="flex items-center justify-center h-screen text-slate-500">
      No report available.
    </div>
  )

  /* Radar data */
  const radarData = COMPETENCY_KEYS.map((key) => ({
    subject: COMPETENCY_LABELS[key],
    score:   report[key as CompetencyKey]?.score ?? 5,
    fullMark: 10,
  }))

  /* Download JSON */
  function downloadReport() {
    if (!report) return
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' })
    const url  = URL.createObjectURL(blob)
    const a    = document.createElement('a')
    a.href     = url
    a.download = `hira_report_${report.candidate_name.replace(/\s+/g, '_').toLowerCase()}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const container = {
    hidden: {},
    show:   { transition: { staggerChildren: 0.07 } },
  }
  const item = {
    hidden: { opacity: 0, y: 16 },
    show:   { opacity: 1, y: 0, transition: { duration: 0.35 } },
  }

  return (
    <div className="min-h-screen px-4 py-10 max-w-6xl mx-auto">
      <motion.div variants={container} initial="hidden" animate="show" className="flex flex-col gap-8">

        {/* ── Header ── */}
        <motion.div variants={item} className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-brand-400/10 border border-brand-400/30 flex items-center justify-center text-xl">
              🎯
            </div>
            <div>
              <h1 className="text-2xl font-bold text-white">Interview Report</h1>
              <p className="text-slate-500 text-sm">{report.interview_date}</p>
            </div>
          </div>
          <div className="flex gap-3">
            <button onClick={downloadReport} className="btn-secondary gap-2 text-sm">
              <Download className="w-4 h-4" /> Download JSON
            </button>
            <button onClick={resetInterview} className="btn-primary text-sm">
              <RotateCcw className="w-4 h-4" /> New Interview
            </button>
          </div>
        </motion.div>

        {/* ── Hero row: score + recommendation + meta ── */}
        <motion.div variants={item} className="card p-6 flex flex-col sm:flex-row items-center gap-8">
          <ScoreCircle score={report.overall_score} />

          <div className="flex-1 flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <RecommendationBadge recommendation={report.recommendation} size="lg" />
              <span className="text-xs px-2 py-1 rounded-full bg-surface border border-surface-border text-slate-400">
                Confidence: {report.confidence_level}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'Candidate',  value: report.candidate_name },
                { label: 'Role',       value: report.candidate_role },
                { label: 'Experience', value: report.candidate_experience },
                { label: 'Questions',  value: `${report.questions_asked}` },
              ].map(({ label, value }) => (
                <div key={label} className="bg-surface rounded-xl p-3 border border-surface-border">
                  <p className="text-[10px] text-slate-500 uppercase tracking-wide">{label}</p>
                  <p className="text-sm font-semibold text-white mt-0.5 truncate">{value}</p>
                </div>
              ))}
            </div>

            <p className="text-xs text-slate-400 leading-relaxed">
              {report.recommendation_reason}
            </p>
          </div>
        </motion.div>

        {/* ── Competency scores + radar ── */}
        <motion.div variants={item} className="grid grid-cols-1 lg:grid-cols-2 gap-6">

          {/* Score list */}
          <div className="card p-5 flex flex-col gap-4">
            <h2 className="text-sm font-semibold text-white">Competency Breakdown</h2>
            {COMPETENCY_KEYS.map((key) => {
              const { score, evidence } = report[key as CompetencyKey] ?? { score: 5, evidence: [] }
              return (
                <div key={key} className="group">
                  <ScoreBar score={score} label={COMPETENCY_LABELS[key]} />
                  {evidence.length > 0 && (
                    <p className="text-[10px] text-slate-600 mt-0.5 truncate group-hover:text-slate-400 transition-colors">
                      {evidence[0]}
                    </p>
                  )}
                </div>
              )
            })}
          </div>

          {/* Radar chart */}
          <div className="card p-5 flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-white">Competency Radar</h2>
            <div className="flex-1" style={{ minHeight: 320 }}>
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={radarData} margin={{ top: 10, right: 30, bottom: 10, left: 30 }}>
                  <PolarGrid stroke="#1e2638" />
                  <PolarAngleAxis
                    dataKey="subject"
                    tick={{ fill: '#64748b', fontSize: 10 }}
                    tickLine={false}
                  />
                  <Radar
                    name="Score"
                    dataKey="score"
                    stroke="#4a9eff"
                    fill="#4a9eff"
                    fillOpacity={0.18}
                    strokeWidth={2}
                    dot={{ r: 3, fill: '#4a9eff' }}
                  />
                  <Tooltip content={<CustomTooltip />} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </motion.div>

        {/* ── Strengths / Areas / Observations ── */}
        <motion.div variants={item} className="grid grid-cols-1 md:grid-cols-3 gap-4">

          {/* Strengths */}
          <div className="card p-5 flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-green-400" /> Strengths
            </h2>
            {report.strengths.map((s, i) => (
              <div key={i} className="flex items-start gap-2 text-xs text-slate-300">
                <span className="text-green-400 mt-0.5">✓</span>
                {s}
              </div>
            ))}
          </div>

          {/* Areas for improvement */}
          <div className="card p-5 flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" /> Areas to Develop
            </h2>
            {report.areas_for_improvement.map((a, i) => (
              <div key={i} className="flex items-start gap-2 text-xs text-slate-300">
                <span className="text-amber-400 mt-0.5">▲</span>
                {a}
              </div>
            ))}
          </div>

          {/* Behavioural observations */}
          <div className="card p-5 flex flex-col gap-3">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <Eye className="w-4 h-4 text-brand-400" /> Behavioural Observations
            </h2>
            {report.behavioral_observations.map((b, i) => (
              <div key={i} className="flex items-start gap-2 text-xs text-slate-300">
                <span className="text-brand-400 mt-0.5">·</span>
                {b}
              </div>
            ))}
          </div>
        </motion.div>

        {/* ── Candidate summary ── */}
        <motion.div variants={item} className="card p-6">
          <h2 className="text-sm font-semibold text-white mb-3">Candidate Summary</h2>
          <p className="text-sm text-slate-300 leading-relaxed">{report.candidate_summary}</p>
        </motion.div>

        {/* ── Evidence detail (accordions) ── */}
        <motion.div variants={item} className="card p-5">
          <h2 className="text-sm font-semibold text-white mb-4">Evidence Detail</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {COMPETENCY_KEYS.map((key) => {
              const { score, evidence } = report[key as CompetencyKey] ?? { score: 5, evidence: [] }
              if (!evidence.length) return null
              const color = score >= 7 ? 'text-green-400' : score >= 5 ? 'text-amber-400' : 'text-red-400'
              return (
                <details key={key} className="card-sm p-3 group">
                  <summary className="flex justify-between items-center cursor-pointer list-none">
                    <span className="text-xs font-semibold text-slate-300">
                      {COMPETENCY_LABELS[key]}
                    </span>
                    <span className={`text-xs font-mono font-bold ${color}`}>{score.toFixed(1)}</span>
                  </summary>
                  <div className="mt-2 flex flex-col gap-1.5">
                    {evidence.map((e, i) => (
                      <p key={i} className="text-[11px] text-slate-500 leading-relaxed">• {e}</p>
                    ))}
                  </div>
                </details>
              )
            })}
          </div>
        </motion.div>

        {/* ── Full transcript ── */}
        {messages.length > 0 && (
          <motion.div variants={item} className="card p-5">
            <h2 className="text-sm font-semibold text-white mb-4 flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-brand-400" /> Interview Transcript
            </h2>
            <div ref={transcriptRef} className="flex flex-col gap-4 max-h-96 overflow-y-auto pr-1">
              {messages.map((msg) => (
                <TranscriptMsg key={msg.id} role={msg.role} text={msg.text} />
              ))}
            </div>
          </motion.div>
        )}

      </motion.div>
    </div>
  )
}
