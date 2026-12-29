import { clsx } from 'clsx'
import type { Recommendation } from '../types'

const CONFIG: Record<Recommendation, { bg: string; text: string; border: string; icon: string }> = {
  'Strong Hire': { bg: 'bg-green-900/40',  text: 'text-green-400',  border: 'border-green-500/50',  icon: '✦' },
  'Hire':        { bg: 'bg-emerald-900/30',text: 'text-emerald-400',border: 'border-emerald-500/40', icon: '✓' },
  'Borderline':  { bg: 'bg-amber-900/30',  text: 'text-amber-400',  border: 'border-amber-500/40',  icon: '~' },
  'No Hire':     { bg: 'bg-red-900/30',    text: 'text-red-400',    border: 'border-red-500/40',    icon: '✗' },
}

interface Props {
  recommendation: Recommendation
  size?: 'sm' | 'lg'
}

export default function RecommendationBadge({ recommendation, size = 'sm' }: Props) {
  const c = CONFIG[recommendation]
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1.5 border font-semibold rounded-full',
        c.bg, c.text, c.border,
        size === 'lg' ? 'px-5 py-2 text-base' : 'px-3 py-1 text-xs',
      )}
    >
      <span>{c.icon}</span>
      {recommendation}
    </span>
  )
}
