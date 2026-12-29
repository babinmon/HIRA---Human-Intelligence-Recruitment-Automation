/**
 * HIRA ACIE — API client
 * Thin fetch wrapper over the FastAPI backend.
 * All requests go to /api/* — Vite proxies to :8000 in dev.
 */

import type {
  AnswerResponse,
  CandidateForm,
  Report,
  SessionState,
  StartResponse,
} from '../types'

const BASE = '/api'

async function request<T>(
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
): Promise<T> {
  const url = `${BASE}${path}`

  let res: Response
  try {
    res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch (networkErr: unknown) {
    // Network-level failure — backend unreachable
    throw new Error(
      `Cannot reach the HIRA backend at ${url}. ` +
      `Make sure the FastAPI server is running on port 8000. ` +
      `(${(networkErr as Error).message})`
    )
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '')
    let detail = `HTTP ${res.status}`
    try {
      detail = JSON.parse(text)?.detail ?? detail
    } catch { /* not JSON */ }
    throw new Error(detail)
  }

  return res.json() as Promise<T>
}

// ── Endpoints ──────────────────────────────────────────────────────────────

export const api = {
  startSession(form: CandidateForm): Promise<StartResponse> {
    return request('POST', '/session/start', form)
  },

  getSession(sessionId: string): Promise<{ state: SessionState }> {
    return request('GET', `/session/${sessionId}`)
  },

  submitAnswer(sessionId: string, answer: string): Promise<AnswerResponse> {
    return request('POST', `/session/${sessionId}/answer`, { answer })
  },

  endSession(sessionId: string): Promise<{ interview_complete: boolean; state: SessionState; report: Report }> {
    return request('POST', `/session/${sessionId}/end`)
  },

  getReport(sessionId: string): Promise<{ report: Report }> {
    return request('GET', `/session/${sessionId}/report`)
  },

  listReports(): Promise<{ reports: string[] }> {
    return request('GET', '/reports')
  },

  health(): Promise<{ status: string; rag_ready: boolean; index_size: number }> {
    return request('GET', '/health')
  },
}
