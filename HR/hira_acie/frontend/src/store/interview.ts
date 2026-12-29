/**
 * HIRA ACIE — Zustand interview store
 *
 * Single source of truth for:
 *   • app page / stage
 *   • session_id
 *   • full session state (scores, phase, current turn)
 *   • chat history
 *   • final report
 *   • loading / error states
 */

import { create } from 'zustand'
import { api } from '../api/client'
import type {
  AnalysisMeta,
  CandidateForm,
  ChatMessage,
  Report,
  SessionState,
  Turn,
} from '../types'

// ── Page enum ──────────────────────────────────────────────────────────────
export type AppPage = 'welcome' | 'onboard' | 'interview' | 'report'

// ── State shape ────────────────────────────────────────────────────────────
interface InterviewStore {
  // navigation
  page: AppPage
  setPage: (p: AppPage) => void

  // session
  sessionId:    string | null
  sessionState: SessionState | null
  report:       Report | null

  // chat
  messages: ChatMessage[]

  // ui flags
  loading:       boolean
  thinking:      boolean   // AI "typing" indicator
  error:         string | null

  // actions
  startInterview:  (form: CandidateForm) => Promise<void>
  submitAnswer:    (answer: string) => Promise<void>
  endInterview:    () => Promise<void>
  resetInterview:  () => void
  clearError:      () => void
}

// ── Helpers ────────────────────────────────────────────────────────────────
let _msgCounter = 0
function mkMsg(role: ChatMessage['role'], text: string, meta?: AnalysisMeta): ChatMessage {
  return { id: `msg_${++_msgCounter}`, role, text, timestamp: Date.now(), meta }
}

function turnToMeta(turn: Turn): string {
  return `Q${turn.question_number} · ${turn.category} · ${turn.difficulty} · ${turn.source_type}`
}

// ── Store ─────────────────────────────────────────────────────────────────
export const useInterviewStore = create<InterviewStore>((set, get) => ({
  page:         'welcome',
  sessionId:    null,
  sessionState: null,
  report:       null,
  messages:     [],
  loading:      false,
  thinking:     false,
  error:        null,

  setPage:   (page) => set({ page }),
  clearError: ()    => set({ error: null }),

  // ── startInterview ──────────────────────────────────────────────────────
  async startInterview(form) {
    set({ loading: true, error: null, messages: [] })
    try {
      const res = await api.startSession(form)

      const msgs: ChatMessage[] = [
        mkMsg('ai', res.greeting),
      ]
      if (res.state.current_turn) {
        msgs.push(mkMsg('system', turnToMeta(res.state.current_turn)))
        msgs.push(mkMsg('ai', res.state.current_turn.question))
      }

      set({
        sessionId:    res.session_id,
        sessionState: res.state,
        messages:     msgs,
        page:         'interview',
        loading:      false,
      })
    } catch (e: unknown) {
      set({ loading: false, error: (e as Error).message })
    }
  },

  // ── submitAnswer ────────────────────────────────────────────────────────
  async submitAnswer(answer) {
    const { sessionId } = get()
    if (!sessionId) return

    // immediately add user message + show thinking indicator
    set((s) => ({
      messages: [...s.messages, mkMsg('user', answer)],
      thinking: true,
      error:    null,
    }))

    try {
      const res = await api.submitAnswer(sessionId, answer)

      const newMsgs: ChatMessage[] = []

      // analysis system note
      const a = res.analysis
      newMsgs.push(mkMsg(
        'system',
        `Depth ${a.depth_score}/10 · ${a.word_count} words · STAR ${a.star_pct}%${a.is_vague ? ' · Follow-up triggered' : ''}`,
        a,
      ))

      if (res.interview_complete) {
        newMsgs.push(mkMsg(
          'ai',
          `That brings us to the end of our interview. Thank you so much for your time! ` +
          `It was a pleasure speaking with you. You'll hear from us soon regarding next steps. 🙏`,
        ))
        set((s) => ({
          messages:     [...s.messages, ...newMsgs],
          sessionState: res.state,
          report:       res.report,
          thinking:     false,
          page:         'report',
        }))
      } else if (res.next_turn) {
        newMsgs.push(mkMsg('system', turnToMeta(res.next_turn)))
        newMsgs.push(mkMsg('ai', res.next_turn.question))
        set((s) => ({
          messages:     [...s.messages, ...newMsgs],
          sessionState: res.state,
          thinking:     false,
        }))
      }
    } catch (e: unknown) {
      set((s) => ({
        thinking: false,
        error:    (e as Error).message,
        // remove the user message on failure so they can retry
        messages: s.messages.slice(0, -1),
      }))
    }
  },

  // ── endInterview ────────────────────────────────────────────────────────
  async endInterview() {
    const { sessionId } = get()
    if (!sessionId) return
    set({ loading: true, error: null })
    try {
      const res = await api.endSession(sessionId)
      set({
        sessionState: res.state,
        report:       res.report,
        loading:      false,
        page:         'report',
      })
    } catch (e: unknown) {
      set({ loading: false, error: (e as Error).message })
    }
  },

  // ── resetInterview ───────────────────────────────────────────────────────
  resetInterview() {
    _msgCounter = 0
    set({
      page:         'welcome',
      sessionId:    null,
      sessionState: null,
      report:       null,
      messages:     [],
      loading:      false,
      thinking:     false,
      error:        null,
    })
  },
}))
