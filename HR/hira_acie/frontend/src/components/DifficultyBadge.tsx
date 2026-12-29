import { clsx } from 'clsx'

const MAP: Record<string, string> = {
  Easy:   'bg-green-900/40 text-green-400 border-green-700/40',
  Medium: 'bg-amber-900/40  text-amber-400  border-amber-700/40',
  Hard:   'bg-red-900/40    text-red-400    border-red-700/40',
}

export default function DifficultyBadge({ difficulty }: { difficulty: string }) {
  return (
    <span className={clsx('badge border text-[10px] uppercase tracking-wide', MAP[difficulty] ?? MAP.Medium)}>
      {difficulty}
    </span>
  )
}
