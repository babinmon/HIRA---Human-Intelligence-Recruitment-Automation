import { clsx } from 'clsx'

interface Props {
  score: number   // 0–10
  label?: string
  showValue?: boolean
  size?: 'sm' | 'md'
  animated?: boolean
}

function scoreColor(s: number): string {
  if (s >= 7) return '#22c55e'   // green
  if (s >= 5) return '#f59e0b'   // amber
  return '#ef4444'               // red
}

export default function ScoreBar({
  score,
  label,
  showValue = true,
  size = 'md',
  animated = true,
}: Props) {
  const pct   = Math.min(100, Math.max(0, (score / 10) * 100))
  const color = scoreColor(score)
  const h     = size === 'sm' ? 'h-1.5' : 'h-2'

  return (
    <div className="w-full">
      {(label || showValue) && (
        <div className="flex justify-between items-center mb-1">
          {label && <span className="text-xs text-slate-400 truncate">{label}</span>}
          {showValue && (
            <span className="text-xs font-mono font-semibold ml-auto" style={{ color }}>
              {score.toFixed(1)}
            </span>
          )}
        </div>
      )}
      <div className={clsx('w-full rounded-full bg-surface-border overflow-hidden', h)}>
        <div
          className={clsx('rounded-full transition-all duration-700', h, animated && 'score-bar-fill')}
          style={{ width: `${pct}%`, background: color }}
        />
      </div>
    </div>
  )
}
