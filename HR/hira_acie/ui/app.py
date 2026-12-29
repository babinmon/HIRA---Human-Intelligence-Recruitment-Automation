"""
HIRA ACIE — Streamlit Web UI
==============================
Run with:
    streamlit run ui/app.py

Features:
  • Welcome screen + candidate onboarding form
  • Adaptive Q&A chat interface (message bubbles)
  • Live score sidebar (updates after every answer)
  • STAR coverage indicator per question
  • Final report screen with charts + downloadable JSON
"""

from __future__ import annotations

import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import streamlit as st

from config import MAX_QUESTIONS
from core.rag_engine import get_engine
from core.session import InterviewSession, InterviewPhase
from core.question_engine import QuestionEngine
from core.report_generator import ReportGenerator


# ─────────────────────────────────────────────────────────────────────────────
# Page config (must be first Streamlit call)
# ─────────────────────────────────────────────────────────────────────────────

st.set_page_config(
    page_title="HIRA — AI Interview",
    page_icon="🎯",
    layout="wide",
    initial_sidebar_state="expanded",
)

# ─────────────────────────────────────────────────────────────────────────────
# Custom CSS
# ─────────────────────────────────────────────────────────────────────────────

st.markdown("""
<style>
/* Main background */
.main { background: #0f1117; }

/* Chat bubbles */
.bubble-ai {
    background: linear-gradient(135deg, #1a2a4a, #1e3a5f);
    border-left: 4px solid #4a9eff;
    border-radius: 0 12px 12px 12px;
    padding: 14px 18px;
    margin: 8px 0 8px 0;
    color: #e8f4fd;
    font-size: 15px;
    line-height: 1.6;
    max-width: 85%;
}
.bubble-user {
    background: linear-gradient(135deg, #1a3a2a, #1e4a30);
    border-right: 4px solid #4aff9e;
    border-radius: 12px 0 12px 12px;
    padding: 14px 18px;
    margin: 8px 0 8px auto;
    color: #e8fdf0;
    font-size: 15px;
    line-height: 1.6;
    max-width: 85%;
    text-align: right;
}
.bubble-system {
    background: #1a1a2e;
    border-left: 3px solid #888;
    border-radius: 6px;
    padding: 8px 14px;
    margin: 4px 0;
    color: #aaa;
    font-size: 12px;
    font-style: italic;
}
.label-ai   { color: #4a9eff; font-weight: 700; font-size: 13px; margin-bottom: 4px; }
.label-user { color: #4aff9e; font-weight: 700; font-size: 13px; margin-bottom: 4px; text-align: right; }

/* Score bars */
.score-bar-outer {
    background: #2a2a3e;
    border-radius: 4px;
    height: 8px;
    width: 100%;
    margin: 3px 0 8px 0;
}
.score-bar-inner {
    height: 8px;
    border-radius: 4px;
}

/* Recommendation badge */
.rec-strong { background:#1a4a1a; color:#4aff4a; border:1px solid #4aff4a; padding:8px 20px; border-radius:20px; font-weight:700; font-size:18px; display:inline-block; }
.rec-hire   { background:#1a3a1a; color:#aaffaa; border:1px solid #aaffaa; padding:8px 20px; border-radius:20px; font-weight:700; font-size:18px; display:inline-block; }
.rec-border { background:#3a3a1a; color:#ffff99; border:1px solid #ffff99; padding:8px 20px; border-radius:20px; font-weight:700; font-size:18px; display:inline-block; }
.rec-no     { background:#4a1a1a; color:#ff9999; border:1px solid #ff9999; padding:8px 20px; border-radius:20px; font-weight:700; font-size:18px; display:inline-block; }

/* Progress bar override */
.stProgress > div > div { background: #4a9eff !important; }

/* Metric cards */
.metric-card {
    background: #1a1a2e;
    border-radius: 10px;
    padding: 12px;
    text-align: center;
    border: 1px solid #2a2a4e;
}
</style>
""", unsafe_allow_html=True)


# ─────────────────────────────────────────────────────────────────────────────
# Session state bootstrap
# ─────────────────────────────────────────────────────────────────────────────

def _init_state() -> None:
    defaults = {
        "stage"          : "welcome",   # welcome | onboard | interview | report
        "session"        : None,
        "engine"         : None,
        "rag"            : None,
        "chat_history"   : [],          # list of {"role": "ai"|"user"|"system", "text": str}
        "current_turn"   : None,        # Turn waiting for answer
        "analysis_last"  : None,        # last answer analysis
        "report"         : None,
        "report_path"    : None,
        "pending_followup": False,
        "rag_ready"      : False,
    }
    for k, v in defaults.items():
        if k not in st.session_state:
            st.session_state[k] = v


_init_state()


# ─────────────────────────────────────────────────────────────────────────────
# RAG / engine loader (cached)
# ─────────────────────────────────────────────────────────────────────────────

@st.cache_resource(show_spinner="Loading RAG engine (first time ~2s) …")
def _load_engine():
    rag    = get_engine()
    engine = QuestionEngine(rag)
    return rag, engine


# ─────────────────────────────────────────────────────────────────────────────
# Sidebar — live scores
# ─────────────────────────────────────────────────────────────────────────────

def _render_sidebar() -> None:
    with st.sidebar:
        st.markdown("## 🎯 HIRA ACIE")
        st.caption("Adaptive Candidate Intelligence Engine")
        st.divider()

        session: InterviewSession | None = st.session_state.session
        if session is None or st.session_state.stage == "welcome":
            st.info("Interview not started yet.")
            return

        # progress
        q_count = session.question_count
        st.markdown(f"**Questions:** {q_count} / {MAX_QUESTIONS}")
        st.progress(min(1.0, q_count / MAX_QUESTIONS))

        phase = session.phase.value.replace("_", " ").title()
        st.caption(f"Phase: {phase}  •  Perf: {session.performance_level().value.title()}")
        st.divider()

        # competency scores
        st.markdown("### 📊 Live Scores")
        comps = [
            ("communication",          "Communication"),
            ("confidence",             "Confidence"),
            ("leadership",             "Leadership"),
            ("teamwork",               "Teamwork"),
            ("problem_solving",        "Problem Solving"),
            ("adaptability",           "Adaptability"),
            ("decision_making",        "Decision Making"),
            ("professionalism",        "Professionalism"),
            ("emotional_intelligence", "Emotional IQ"),
            ("learning_ability",       "Learning Ability"),
        ]
        for key, label in comps:
            score = session.get_score(key)
            pct   = score / 10.0
            color = "#4aff9e" if score >= 7 else "#ffcc44" if score >= 5 else "#ff6666"
            st.markdown(
                f"<div style='font-size:12px;color:#ccc;margin-bottom:1px'>{label}"
                f"<span style='float:right;color:{color};font-weight:700'>{score:.1f}</span></div>"
                f"<div class='score-bar-outer'><div class='score-bar-inner' "
                f"style='width:{pct*100:.0f}%;background:{color}'></div></div>",
                unsafe_allow_html=True,
            )

        st.divider()
        avg = session.average_score()
        overall = session.overall_score() * 10
        st.metric("Average Score", f"{avg:.1f} / 10")
        st.metric("Overall Score",  f"{overall:.1f} / 100")

        if st.session_state.stage == "interview":
            st.divider()
            if st.button("⏹ End Interview Early", use_container_width=True):
                _end_interview()
                st.rerun()


# ─────────────────────────────────────────────────────────────────────────────
# Chat display
# ─────────────────────────────────────────────────────────────────────────────

def _render_chat() -> None:
    for msg in st.session_state.chat_history:
        role = msg["role"]
        text = msg["text"]
        if role == "ai":
            st.markdown(
                f"<div class='label-ai'>🤖 Alex (Interviewer)</div>"
                f"<div class='bubble-ai'>{text}</div>",
                unsafe_allow_html=True,
            )
        elif role == "user":
            st.markdown(
                f"<div class='label-user'>You</div>"
                f"<div class='bubble-user'>{text}</div>",
                unsafe_allow_html=True,
            )
        elif role == "system":
            st.markdown(
                f"<div class='bubble-system'>{text}</div>",
                unsafe_allow_html=True,
            )


def _add_message(role: str, text: str) -> None:
    st.session_state.chat_history.append({"role": role, "text": text})


# ─────────────────────────────────────────────────────────────────────────────
# Interview flow helpers
# ─────────────────────────────────────────────────────────────────────────────

def _post_next_question() -> None:
    """Retrieve the next question, add it to chat, store as current_turn."""
    session: InterviewSession = st.session_state.session
    engine:  QuestionEngine   = st.session_state.engine

    turn = engine.next_question(session)
    session.add_turn(turn)
    st.session_state.current_turn = turn
    st.session_state.pending_followup = False

    meta = f"Q{turn.question_number} · {turn.category} · {turn.difficulty} · {turn.source_type}"
    _add_message("system", meta)
    _add_message("ai", turn.question)


def _handle_answer(answer: str) -> None:
    """Process an answer, update scores, decide follow-up or next question."""
    session: InterviewSession = st.session_state.session
    engine:  QuestionEngine   = st.session_state.engine

    _add_message("user", answer)
    analysis = engine.process_answer(session, answer)
    st.session_state.analysis_last = analysis

    star = analysis["star"]
    star_pct = int(star.completeness * 100)
    depth    = analysis["depth_score"]
    _add_message(
        "system",
        f"Answer depth: {depth}/10 · Words: {analysis['word_count']} · "
        f"STAR: {star_pct}% · Positive signals: {analysis['positive_kw']}"
    )

    # check for follow-up
    if engine.needs_followup(session, analysis) and not session.should_end:
        fu_turn = engine.build_followup_turn(session, analysis)
        session.add_turn(fu_turn)
        st.session_state.current_turn = fu_turn
        st.session_state.pending_followup = True
        _add_message("system", "↩ Follow-up question triggered")
        _add_message("ai", fu_turn.question)
        return

    # check if interview should end
    if session.should_end:
        _end_interview()
        return

    # next main question
    _post_next_question()


def _end_interview() -> None:
    """Finish the session and generate the report."""
    session: InterviewSession = st.session_state.session
    session.finish()

    # closing message
    _add_message(
        "ai",
        f"That brings us to the end of our interview today. "
        f"Thank you so much for your time, **{session.candidate_name}**! "
        "It was a pleasure speaking with you. "
        "You'll hear from us soon regarding next steps. Have a wonderful day! 🙏"
    )

    report = ReportGenerator.generate(session)
    path   = ReportGenerator.save(report, session)

    st.session_state.report      = report
    st.session_state.report_path = path
    st.session_state.stage       = "report"


# ─────────────────────────────────────────────────────────────────────────────
# Pages
# ─────────────────────────────────────────────────────────────────────────────

def _page_welcome() -> None:
    col1, col2, col3 = st.columns([1, 2, 1])
    with col2:
        st.markdown("<br><br>", unsafe_allow_html=True)
        st.markdown(
            "<h1 style='text-align:center;color:#4a9eff'>🎯 HIRA</h1>"
            "<h3 style='text-align:center;color:#aaa'>Recruitment Platform</h3>"
            "<p style='text-align:center;color:#888;font-size:16px'>"
            "Adaptive Candidate Intelligence Engine (ACIE)</p>",
            unsafe_allow_html=True,
        )
        st.markdown("<br>", unsafe_allow_html=True)

        features = [
            ("🧠", "Semantic RAG retrieval", "50,000 question vectors"),
            ("📈", "Real-time scoring",       "10 competency dimensions"),
            ("⭐", "STAR method analysis",    "Automatic follow-ups"),
            ("📄", "Explainable report",      "JSON + visual summary"),
        ]
        for icon, title, desc in features:
            st.markdown(
                f"<div style='background:#1a1a2e;border-radius:10px;padding:12px 16px;"
                f"margin:6px 0;border-left:3px solid #4a9eff'>"
                f"<span style='font-size:20px'>{icon}</span> "
                f"<strong style='color:#e0e0e0'>{title}</strong> "
                f"<span style='color:#888;font-size:13px'>— {desc}</span></div>",
                unsafe_allow_html=True,
            )

        st.markdown("<br>", unsafe_allow_html=True)
        if st.button("🚀  Start Interview", use_container_width=True, type="primary"):
            # pre-load engine while transitioning
            rag, engine = _load_engine()
            st.session_state.rag    = rag
            st.session_state.engine = engine
            st.session_state.stage  = "onboard"
            st.rerun()


def _page_onboard() -> None:
    st.markdown("## 📋 Candidate Details")
    st.caption("Please fill in your details before the interview begins.")
    st.divider()

    with st.form("onboard_form"):
        name = st.text_input("Full Name", placeholder="e.g. Jane Doe")

        roles = [
            "Software Engineer", "Data Scientist", "Product Manager",
            "DevOps Engineer", "UX Designer", "HR Specialist",
            "QA Analyst", "Marketing Associate", "Other",
        ]
        role = st.selectbox("Role Applying For", roles)

        exp_options = [
            "intern", "fresher", "1 year", "2 years", "3 years",
            "4 years", "5 years", "6 years", "7+ years",
        ]
        experience = st.selectbox("Experience Level", exp_options)

        submitted = st.form_submit_button("Begin Interview →", type="primary", use_container_width=True)

    if submitted:
        if not name.strip():
            st.warning("Please enter your name.")
            return

        session = InterviewSession()
        session.set_candidate(name, role, experience)
        session.start()
        st.session_state.session = session

        # greeting
        _add_message(
            "ai",
            f"Welcome, **{session.candidate_name}**! 👋  "
            f"I'm Alex, your interviewer today.\n\n"
            f"We're exploring your fit for the **{session.candidate_role}** role. "
            f"This will be a conversational interview of about 10–15 questions covering "
            f"your experience, strengths, and how you approach various workplace situations.\n\n"
            f"There are no trick questions — just speak naturally and draw on real examples. "
            f"Let's get started!"
        )

        st.session_state.stage = "interview"
        _post_next_question()
        st.rerun()


def _page_interview() -> None:
    session: InterviewSession = st.session_state.session
    engine:  QuestionEngine   = st.session_state.engine

    # chat history
    _render_chat()

    # answer input
    if not session.should_end and st.session_state.current_turn is not None:
        st.markdown("<br>", unsafe_allow_html=True)
        with st.form("answer_form", clear_on_submit=True):
            answer = st.text_area(
                "Your answer",
                placeholder="Type your answer here … (press Ctrl+Enter or click Submit)",
                height=120,
                label_visibility="collapsed",
            )
            col1, col2 = st.columns([5, 1])
            with col1:
                submitted = st.form_submit_button("Submit Answer ↩", use_container_width=True, type="primary")
            with col2:
                end_btn = st.form_submit_button("End ⏹", use_container_width=True)

        if submitted and answer.strip():
            _handle_answer(answer.strip())
            st.rerun()

        if end_btn:
            _end_interview()
            st.rerun()

    elif session.should_end and st.session_state.stage == "interview":
        _end_interview()
        st.rerun()


def _page_report() -> None:
    report: dict = st.session_state.report
    path:   str  = st.session_state.report_path

    st.markdown("## 📊 Interview Report")
    st.caption(f"Saved to: `{path}`")
    st.divider()

    # top metrics
    c1, c2, c3, c4 = st.columns(4)
    c1.metric("Overall Score",   f"{report['overall_score']}/100")
    c2.metric("Questions Asked", report["questions_asked"])
    c3.metric("Duration",        f"{report['duration_minutes']} min")
    c4.metric("Confidence",      report["confidence_level"])

    # recommendation badge
    rec = report["recommendation"]
    cls_map = {
        "Strong Hire": "rec-strong",
        "Hire":        "rec-hire",
        "Borderline":  "rec-border",
        "No Hire":     "rec-no",
    }
    st.markdown("<br>", unsafe_allow_html=True)
    st.markdown(
        f"<div style='text-align:center'>"
        f"<span class='{cls_map.get(rec, \"rec-border\")}'>Recommendation: {rec}</span>"
        f"</div>",
        unsafe_allow_html=True,
    )
    st.markdown("<br>", unsafe_allow_html=True)

    # competency score chart
    st.markdown("### Competency Scores")
    comps = [
        "communication", "confidence", "leadership", "teamwork",
        "problem_solving", "adaptability", "decision_making",
        "professionalism", "emotional_intelligence", "learning_ability",
    ]
    labels = [c.replace("_", " ").title() for c in comps]
    scores = [report.get(c, {}).get("score", 5.0) for c in comps]

    # bar chart via st.bar_chart (simple, no extra deps)
    import pandas as pd
    chart_df = pd.DataFrame({"Score": scores}, index=labels)
    st.bar_chart(chart_df, height=280)

    # detailed evidence table
    st.markdown("### Detailed Competency Breakdown")
    for comp in comps:
        data  = report.get(comp, {})
        score = data.get("score", 5.0)
        ev    = data.get("evidence", [])
        color = "🟢" if score >= 7 else "🟡" if score >= 5 else "🔴"
        with st.expander(f"{color}  {comp.replace('_',' ').title()}  —  {score}/10"):
            if ev:
                for e in ev:
                    st.markdown(f"- {e}")
            else:
                st.caption("No evidence collected for this competency.")

    # insights
    col_l, col_r = st.columns(2)
    with col_l:
        st.markdown("### ✅ Strengths")
        for s in report.get("strengths", []):
            st.success(s)

        st.markdown("### 💡 Behavioral Observations")
        for b in report.get("behavioral_observations", []):
            st.info(b)

    with col_r:
        st.markdown("### ⚠️ Areas for Improvement")
        for a in report.get("areas_for_improvement", []):
            st.warning(a)

        st.markdown("### 📝 Summary")
        st.markdown(report.get("candidate_summary", ""))

    st.markdown("### 🔍 Reason for Recommendation")
    st.markdown(report.get("recommendation_reason", ""))

    st.divider()

    # chat transcript
    with st.expander("📜 Full Interview Transcript"):
        for msg in st.session_state.chat_history:
            role = msg["role"]
            text = msg["text"]
            if role == "ai":
                st.markdown(f"**Alex:** {text}")
            elif role == "user":
                st.markdown(f"**Candidate:** {text}")
            else:
                st.caption(text)
            st.markdown("---")

    # download
    st.markdown("### ⬇️ Download Report")
    col1, col2 = st.columns(2)
    with col1:
        st.download_button(
            label="Download JSON Report",
            data=json.dumps(report, indent=2),
            file_name=os.path.basename(path),
            mime="application/json",
            use_container_width=True,
        )
    with col2:
        if st.button("🔄 Start New Interview", use_container_width=True, type="primary"):
            for key in list(st.session_state.keys()):
                if key not in ("rag", "engine"):  # keep cached engine
                    del st.session_state[key]
            _init_state()
            st.rerun()


# ─────────────────────────────────────────────────────────────────────────────
# Router
# ─────────────────────────────────────────────────────────────────────────────

_render_sidebar()

stage = st.session_state.stage

if stage == "welcome":
    _page_welcome()
elif stage == "onboard":
    _page_onboard()
elif stage == "interview":
    _page_interview()
elif stage == "report":
    _page_report()
