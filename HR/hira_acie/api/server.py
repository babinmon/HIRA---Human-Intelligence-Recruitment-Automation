"""
HIRA ACIE — FastAPI Backend
============================
Exposes the interview engine as a REST API consumed by the React SPA.

Endpoints
---------
POST /api/session/start          Create a new interview session
GET  /api/session/{id}           Get current session state + scores
POST /api/session/{id}/answer    Submit an answer, get next question
POST /api/session/{id}/end       Force-end the interview early
GET  /api/session/{id}/report    Generate & return the final report
GET  /api/reports                List all saved report files
GET  /api/reports/{filename}     Download a saved report

All sessions are held in-memory (dict keyed by uuid4 session_id).
The frontend manages its own session_id via localStorage.
"""

from __future__ import annotations

import os
import sys
import uuid
from typing import Any

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from config import MAX_QUESTIONS, REPORT_DIR, COMPETENCIES
from core.question_engine import QuestionEngine
from core.rag_engine import get_engine
from core.report_generator import ReportGenerator
from core.session import InterviewSession

# ── App setup ─────────────────────────────────────────────────────────────────

app = FastAPI(
    title="HIRA ACIE API",
    description="Adaptive Candidate Intelligence Engine — REST API",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],      # tightened in production
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Global singletons (loaded once at startup) ────────────────────────────────

_rag_engine    = None
_question_engine = None

@app.on_event("startup")
async def _startup() -> None:
    global _rag_engine, _question_engine
    print("[HIRA] Loading RAG engine …", flush=True)
    _rag_engine      = get_engine()
    _question_engine = QuestionEngine(_rag_engine)
    print(f"[HIRA] Ready — {_rag_engine.index_size:,} vectors indexed.", flush=True)

# ── In-memory session store ────────────────────────────────────────────────────

_sessions: dict[str, InterviewSession] = {}

def _get_session(session_id: str) -> InterviewSession:
    s = _sessions.get(session_id)
    if s is None:
        raise HTTPException(status_code=404, detail=f"Session '{session_id}' not found.")
    return s

# ── Pydantic schemas ───────────────────────────────────────────────────────────

class StartRequest(BaseModel):
    name:       str
    role:       str
    experience: str

class AnswerRequest(BaseModel):
    answer: str

# ── Serialisation helpers ─────────────────────────────────────────────────────

def _scores_payload(session: InterviewSession) -> dict:
    return {
        comp: {
            "score":    round(rec.score, 1),
            "evidence": rec.evidence,
        }
        for comp, rec in session.competencies.items()
    }

def _turn_payload(session: InterviewSession) -> dict | None:
    t = session.last_turn()
    if t is None:
        return None
    return {
        "question_number": t.question_number,
        "question":        t.question,
        "category":        t.category,
        "difficulty":      t.difficulty,
        "source_type":     t.source_type,
        "is_followup":     t.is_followup,
    }

def _session_payload(session: InterviewSession, turn: dict | None = None) -> dict:
    return {
        "phase":               session.phase.value,
        "question_count":      session.question_count,
        "should_end":          session.should_end,
        "performance_level":   session.performance_level().value,
        "average_score":       session.average_score(),
        "overall_score":       round(session.overall_score() * 10, 1),
        "covered_categories":  list(session.covered_categories),
        "covered_competencies":list(session.covered_competencies),
        "scores":              _scores_payload(session),
        "current_turn":        turn or _turn_payload(session),
        "max_questions":       MAX_QUESTIONS,
    }

# ── Routes ────────────────────────────────────────────────────────────────────

@app.get("/api/health")
def health() -> dict:
    return {
        "status": "ok",
        "rag_ready": _rag_engine is not None and _rag_engine.is_ready,
        "index_size": _rag_engine.index_size if _rag_engine else 0,
    }


@app.post("/api/session/start")
def start_session(body: StartRequest) -> dict:
    """
    Create a new interview session, store it, and return the first question.
    """
    session_id = str(uuid.uuid4())
    session    = InterviewSession()
    session.set_candidate(body.name.strip(), body.role.strip(), body.experience.strip())
    session.start()

    # get first question
    turn = _question_engine.next_question(session)
    session.add_turn(turn)

    _sessions[session_id] = session

    greeting = (
        f"Welcome, {session.candidate_name}! 👋 "
        f"I'm Alex, your interviewer today. "
        f"We're exploring your fit for the {session.candidate_role} role. "
        f"This will be a conversational interview of about 10–15 questions. "
        f"There are no trick questions — just speak naturally. Let's begin!"
    )

    return {
        "session_id": session_id,
        "greeting":   greeting,
        "state":      _session_payload(session, {
            "question_number": turn.question_number,
            "question":        turn.question,
            "category":        turn.category,
            "difficulty":      turn.difficulty,
            "source_type":     turn.source_type,
            "is_followup":     turn.is_followup,
        }),
    }


@app.get("/api/session/{session_id}")
def get_session(session_id: str) -> dict:
    """Return current session state and live scores."""
    session = _get_session(session_id)
    return {"state": _session_payload(session)}


@app.post("/api/session/{session_id}/answer")
def submit_answer(session_id: str, body: AnswerRequest) -> dict:
    """
    Process the candidate's answer. Returns:
      - updated scores
      - next question (or follow-up)
      - interview_complete flag
      - analysis metadata (depth, STAR, word count)
    """
    session = _get_session(session_id)
    answer  = body.answer.strip()

    if not answer:
        raise HTTPException(status_code=422, detail="Answer cannot be empty.")

    if session.is_complete:
        raise HTTPException(status_code=409, detail="Interview already complete.")

    # process answer
    analysis = _question_engine.process_answer(session, answer)

    star = analysis["star"]
    analysis_out = {
        "word_count":    analysis["word_count"],
        "depth_score":   analysis["depth_score"],
        "star_pct":      int(star.completeness * 100),
        "star_missing":  star.missing,
        "positive_kw":   analysis["positive_kw"],
        "is_vague":      analysis["is_vague"],
    }

    # check if interview should end
    if session.should_end:
        session.finish()
        report = ReportGenerator.generate(session)
        ReportGenerator.save(report, session)
        return {
            "interview_complete": True,
            "analysis":           analysis_out,
            "state":              _session_payload(session),
            "report":             report,
            "next_turn":          None,
        }

    # follow-up?
    if _question_engine.needs_followup(session, analysis):
        fu_turn = _question_engine.build_followup_turn(session, analysis)
        session.add_turn(fu_turn)
        next_turn = {
            "question_number": fu_turn.question_number,
            "question":        fu_turn.question,
            "category":        fu_turn.category,
            "difficulty":      fu_turn.difficulty,
            "source_type":     fu_turn.source_type,
            "is_followup":     True,
        }
    else:
        # next main question
        turn = _question_engine.next_question(session)
        session.add_turn(turn)
        next_turn = {
            "question_number": turn.question_number,
            "question":        turn.question,
            "category":        turn.category,
            "difficulty":      turn.difficulty,
            "source_type":     turn.source_type,
            "is_followup":     False,
        }

    return {
        "interview_complete": False,
        "analysis":           analysis_out,
        "state":              _session_payload(session, next_turn),
        "report":             None,
        "next_turn":          next_turn,
    }


@app.post("/api/session/{session_id}/end")
def end_session(session_id: str) -> dict:
    """Force-end an interview early and generate the report."""
    session = _get_session(session_id)
    if not session.is_complete:
        session.finish()
    report = ReportGenerator.generate(session)
    ReportGenerator.save(report, session)
    return {
        "interview_complete": True,
        "state":              _session_payload(session),
        "report":             report,
    }


@app.get("/api/session/{session_id}/report")
def get_report(session_id: str) -> dict:
    """Return (or regenerate) the report for a completed session."""
    session = _get_session(session_id)
    if not session.is_complete:
        session.finish()
    report = ReportGenerator.generate(session)
    return {"report": report}


@app.get("/api/reports")
def list_reports() -> dict:
    """List all saved report JSON files."""
    files = sorted(
        [f for f in os.listdir(REPORT_DIR) if f.endswith(".json")],
        reverse=True,
    )
    return {"reports": files}


@app.get("/api/reports/{filename}")
def download_report(filename: str) -> FileResponse:
    """Download a saved report file."""
    path = os.path.join(REPORT_DIR, filename)
    if not os.path.exists(path):
        raise HTTPException(status_code=404, detail="Report file not found.")
    return FileResponse(path, media_type="application/json", filename=filename)


# ── Serve React build (production) ────────────────────────────────────────────

_frontend_dist = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "frontend", "dist",
)

if os.path.exists(_frontend_dist):
    app.mount("/", StaticFiles(directory=_frontend_dist, html=True), name="static")


# ── Dev entrypoint ────────────────────────────────────────────────────────────

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "api.server:app",
        host="0.0.0.0",
        port=8000,
        reload=True,
        reload_dirs=[os.path.dirname(os.path.dirname(os.path.abspath(__file__)))],
    )
