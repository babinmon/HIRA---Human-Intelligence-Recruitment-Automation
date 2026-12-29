import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { Send, Loader2 } from 'lucide-react'
import { useInterviewStore } from '../store/interview'
import ScoreSidebar    from '../components/ScoreSidebar'
import ChatBubble      from '../components/ChatBubble'
import TypingIndicator from '../components/TypingIndicator'
import ErrorBanner     from '../components/ErrorBanner'

export default function InterviewPage() {
  const { messages, thinking, submitAnswer, sessionState } = useInterviewStore()
  const [draft, setDraft] = useState('')
  const bottomRef  = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  /* Auto-scroll to bottom on new messages */
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, thinking])

  /* Auto-resize textarea */
  useEffect(() => {
    const el = textareaRef.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`
  }, [draft])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const text = draft.trim()
    if (!text || thinking) return
    setDraft('')
    await submitAnswer(text)
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    // Ctrl+Enter or Cmd+Enter submits
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault()
      handleSubmit(e as unknown as React.FormEvent)
    }
  }

  const canSubmit = draft.trim().length > 0 && !thinking

  return (
    <div className="flex h-screen overflow-hidden">

      {/* ── Main chat column ── */}
      <div className="flex-1 flex flex-col min-w-0">

        {/* Topbar */}
        <header className="shrink-0 flex items-center gap-3 px-6 py-4 border-b border-surface-border bg-surface/80 backdrop-blur-sm">
          <div className="w-8 h-8 rounded-xl bg-brand-400/10 border border-brand-400/30 flex items-center justify-center text-sm">
            🎯
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-white">HIRA ACIE Interview</p>
            {sessionState && (
              <p className="text-[11px] text-slate-500">
                Q{sessionState.question_count} of {sessionState.max_questions}
                {' · '}
                <span className={
                  sessionState.performance_level === 'strong' ? 'text-green-400'
                  : sessionState.performance_level === 'average' ? 'text-amber-400'
                  : 'text-red-400'
                }>
                  {sessionState.performance_level}
                </span>
              </p>
            )}
          </div>
          {/* Live overall score pill */}
          {sessionState && (
            <div className="shrink-0 px-3 py-1 rounded-full bg-brand-400/10 border border-brand-400/30 text-brand-400 font-mono text-xs font-semibold">
              {sessionState.overall_score.toFixed(0)}/100
            </div>
          )}
        </header>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-6 py-6 flex flex-col gap-4">
          {messages.map((msg) => (
            <ChatBubble key={msg.id} message={msg} />
          ))}
          {thinking && <TypingIndicator />}
          <div ref={bottomRef} />
        </div>

        {/* Input area */}
        <div className="shrink-0 px-6 py-4 border-t border-surface-border bg-surface/80 backdrop-blur-sm">
          <ErrorBanner />
          <motion.form
            onSubmit={handleSubmit}
            className="flex gap-3 items-end mt-2"
            initial={false}
          >
            <div className="flex-1 relative">
              <textarea
                ref={textareaRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Type your answer… (Ctrl+Enter to submit)"
                rows={1}
                className="input resize-none overflow-hidden py-3 pr-4 leading-relaxed"
                disabled={thinking}
                style={{ minHeight: '48px' }}
              />
            </div>
            <button
              type="submit"
              disabled={!canSubmit}
              className="btn-primary h-12 w-12 p-0 rounded-xl shrink-0 shadow-lg shadow-brand-400/20"
            >
              {thinking
                ? <Loader2 className="w-4 h-4 animate-spin" />
                : <Send className="w-4 h-4" />
              }
            </button>
          </motion.form>
          <p className="text-[10px] text-slate-600 mt-2 text-center">
            Ctrl+Enter to submit · Your answers are evaluated in real time
          </p>
        </div>
      </div>

      {/* ── Score sidebar ── */}
      <div className="border-l border-surface-border">
        <ScoreSidebar />
      </div>

    </div>
  )
}
