import { TrendingUp, Target, StopCircle, Loader2 } from 'lucide-react'
import { useInterviewStore } from '../store/interview'
import { COMPETENCY_KEYS, COMPETENCY_LABELS } from '../types'
import ScoreBar from './ScoreBar'

export default function ScoreSidebar() {
  const { sessionState, endInterview, loading } = useInterviewStore()

  if (!sessionState) return null

  const { scores, question_count, max_questions, performance_level, overall_score, phase } = sessionState
  const progress = Math.min(1, question_count / max_questions)

  const perfColor = {
    strong:  'text-green-400',
    average: 'text-amber-400',
    weak:    'text-red-400',
  }[performance_level] ?? 'text-slate-400'

  const phaseLabel = phase.replace('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase())

  return (
    <aside className="w-72 shrink-0 flex flex-col gap-4 sticky top-0 h-screen overflow-y-auto py-6 px-4">
      {/* Header */}
      <div className="flex items-center gap-2 mb-1">
        <div className="w-7 h-7 rounded-lg bg-brand-400/10 border border-brand-400/30 flex items-center justify-center text-sm">
          🎯
        </div>
        <div>
          <p className="text-xs font-bold text-white uppercase tracking-widest">HIRA ACIE</p>
          <p className="text-[10px] text-slate-500">Live Scoring</p>
        </div>
      </div>

      {/* Progress */}
      <div className="card-sm p-3">
        <div className="flex justify-between items-center mb-2">
          <span className="text-xs text-slate-400 flex items-center gap-1">
            <Target className="w-3 h-3" /> Questions
          </span>
          <span className="text-xs font-mono text-white">{question_count} / {max_questions}</span>
        </div>
        <div className="h-1.5 bg-surface-border rounded-full overflow-hidden">
          <div
            className="h-full bg-brand-400 rounded-full transition-all duration-500"
            style={{ width: `${progress * 100}%` }}
          />
        </div>
        <div className="flex justify-between items-center mt-2">
          <span className="text-[10px] text-slate-500">Phase: {phaseLabel}</span>
          <span className={`text-[10px] font-semibold uppercase ${perfColor}`}>
            {performance_level}
          </span>
        </div>
      </div>

      {/* Overall score */}
      <div className="card-sm p-3 text-center">
        <p className="text-[10px] text-slate-500 uppercase tracking-wide mb-1">Overall Score</p>
        <p className="text-3xl font-bold text-white font-mono">
          {overall_score.toFixed(0)}
          <span className="text-base text-slate-500">/100</span>
        </p>
        <div className="flex items-center justify-center gap-1 mt-1">
          <TrendingUp className="w-3 h-3 text-brand-400" />
          <span className="text-[10px] text-slate-500">Updates after every answer</span>
        </div>
      </div>

      {/* Competency scores */}
      <div className="card-sm p-3 flex flex-col gap-3">
        <p className="text-[10px] text-slate-500 uppercase tracking-wide">Competencies</p>
        {COMPETENCY_KEYS.map((key) => {
          const { score } = scores[key] ?? { score: 5 }
          return (
            <ScoreBar
              key={key}
              score={score}
              label={COMPETENCY_LABELS[key]}
              size="sm"
            />
          )
        })}
      </div>

      {/* End early button */}
      <button
        onClick={endInterview}
        disabled={loading}
        className="btn-danger w-full text-xs py-2 mt-auto"
      >
        {loading
          ? <><Loader2 className="w-3 h-3 animate-spin" /> Ending…</>
          : <><StopCircle className="w-3 h-3" /> End Interview Early</>
        }
      </button>
    </aside>
  )
}
