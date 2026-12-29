import { motion } from 'framer-motion'
import { clsx } from 'clsx'
import type { ChatMessage } from '../types'
import DifficultyBadge from './DifficultyBadge'

interface Props {
  message: ChatMessage
}

// Parse system meta string: "Q3 · Leadership · Hard · STAR-Based"
function parseSystemMeta(text: string) {
  const parts = text.split(' · ')
  return {
    qNum:       parts[0] ?? '',
    category:   parts[1] ?? '',
    difficulty: parts[2] ?? '',
    sourceType: parts[3] ?? '',
  }
}

function isSystemMeta(text: string): boolean {
  return /^Q\d+\s·/.test(text)
}

export default function ChatBubble({ message }: Props) {
  const { role, text } = message

  /* ── System meta (Q3 · Leadership · Hard · …) ── */
  if (role === 'system' && isSystemMeta(text)) {
    const m = parseSystemMeta(text)
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="flex items-center justify-center gap-2 py-1"
      >
        <div className="h-px flex-1 bg-surface-border" />
        <div className="flex items-center gap-2 text-[10px] text-slate-500 font-mono">
          <span className="text-brand-400 font-semibold">{m.qNum}</span>
          <span>{m.category}</span>
          {m.difficulty && <DifficultyBadge difficulty={m.difficulty} />}
          <span className="text-slate-600">{m.sourceType}</span>
        </div>
        <div className="h-px flex-1 bg-surface-border" />
      </motion.div>
    )
  }

  /* ── Other system note (analysis result, follow-up trigger) ── */
  if (role === 'system') {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="text-center"
      >
        <span className="inline-block text-[10px] text-slate-500 italic bg-surface-border/40 rounded-full px-3 py-0.5">
          {text}
        </span>
      </motion.div>
    )
  }

  /* ── AI message ── */
  if (role === 'ai') {
    return (
      <motion.div
        initial={{ opacity: 0, x: -10 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.3 }}
        className="flex items-start gap-3 max-w-[85%]"
      >
        <div className="w-8 h-8 rounded-full bg-brand-400/15 border border-brand-400/30 flex items-center justify-center text-sm shrink-0 mt-0.5">
          🤖
        </div>
        <div className="bubble-ai px-4 py-3 text-slate-100 text-sm leading-relaxed">
          {text}
        </div>
      </motion.div>
    )
  }

  /* ── User message ── */
  return (
    <motion.div
      initial={{ opacity: 0, x: 10 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.3 }}
      className="flex items-start gap-3 max-w-[85%] ml-auto flex-row-reverse"
    >
      <div className="w-8 h-8 rounded-full bg-green-500/15 border border-green-500/30 flex items-center justify-center text-sm shrink-0 mt-0.5">
        👤
      </div>
      <div className="bubble-user px-4 py-3 text-slate-100 text-sm leading-relaxed text-right">
        {text}
      </div>
    </motion.div>
  )
}
