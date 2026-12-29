"""
HIRA ACIE — Report Generator
==============================
Converts a completed InterviewSession into:
  1. The canonical ACIE JSON report (per spec in the system prompt)
  2. A human-readable text summary
  3. Saves both to the reports/ directory

Report structure (JSON):
{
  "candidate_summary": "",
  "communication":      { "score": 0, "evidence": [] },
  ...all 10 competencies...
  "strengths":              [],
  "areas_for_improvement":  [],
  "behavioral_observations":[],
  "overall_score":          0,
  "recommendation":         "Strong Hire | Hire | Borderline | No Hire",
  "recommendation_reason":  "",
  "confidence_level":       "High | Medium | Low"
}
"""

from __future__ import annotations

import json
import os
import time
from datetime import datetime
from typing import Any

from config import (
    REPORT_DIR,
    SCORE_BORDERLINE,
    SCORE_HIRE,
    SCORE_STRONG_HIRE,
)
from core.session import InterviewSession, PerformanceLevel


# ─────────────────────────────────────────────────────────────────────────────
# Recommendation thresholds
# ─────────────────────────────────────────────────────────────────────────────

def _recommendation(score: float) -> str:
    if score >= SCORE_STRONG_HIRE:
        return "Strong Hire"
    if score >= SCORE_HIRE:
        return "Hire"
    if score >= SCORE_BORDERLINE:
        return "Borderline"
    return "No Hire"


def _confidence_level(session: InterviewSession) -> str:
    """
    Confidence is high when:
      - ≥ 10 questions answered
      - ≥ 8 distinct competencies scored
    Medium: 7–9 questions, ≥ 6 competencies
    Low: fewer
    """
    q = session.question_count
    c = len(session.covered_competencies)
    if q >= 10 and c >= 8:
        return "High"
    if q >= 7 and c >= 6:
        return "Medium"
    return "Low"


# ─────────────────────────────────────────────────────────────────────────────
# Insight generators
# ─────────────────────────────────────────────────────────────────────────────

def _strengths(session: InterviewSession) -> list[str]:
    """Top 3 competencies with score ≥ 7.0."""
    high = [
        (name, rec)
        for name, rec in session.competencies.items()
        if rec.score >= 7.0
    ]
    high.sort(key=lambda x: x[1].score, reverse=True)
    result = []
    for name, rec in high[:3]:
        label = name.replace("_", " ").title()
        result.append(f"{label} (score: {rec.score}/10)")
    return result or ["No standout strengths identified yet — more interview data needed."]


def _areas_for_improvement(session: InterviewSession) -> list[str]:
    """Bottom 3 competencies with score < 6.5."""
    low = [
        (name, rec)
        for name, rec in session.competencies.items()
        if rec.score < 6.5
    ]
    low.sort(key=lambda x: x[1].score)
    result = []
    for name, rec in low[:3]:
        label = name.replace("_", " ").title()
        result.append(f"{label} (score: {rec.score}/10) — could benefit from further development.")
    return result or ["No significant areas of concern identified."]


def _behavioral_observations(session: InterviewSession) -> list[str]:
    """Rule-based behavioral observations from turn data."""
    obs: list[str] = []

    avg_wc = 0
    if session.turns:
        avg_wc = sum(
            len(t.answer.split()) for t in session.turns if t.answer
        ) / max(1, len([t for t in session.turns if t.answer]))

    if avg_wc > 80:
        obs.append("Candidate consistently gave detailed, thorough responses.")
    elif avg_wc < 30:
        obs.append("Responses were generally brief; candidate may benefit from elaborating more.")

    # STAR usage
    star_complete = [
        t for t in session.turns
        if t.star and t.star.completeness >= 0.75
    ]
    if len(star_complete) >= 3:
        obs.append("Demonstrated strong use of structured storytelling (STAR method) across multiple answers.")
    elif len(star_complete) == 0 and session.question_count >= 5:
        obs.append("Answers lacked clear structure; consider coaching on the STAR method for behavioral questions.")

    # follow-up frequency
    followup_turns = [t for t in session.turns if t.is_followup]
    if len(followup_turns) >= 4:
        obs.append("Required multiple follow-up prompts to provide sufficient detail — may need encouragement in formal settings.")
    elif len(followup_turns) == 0:
        obs.append("Provided comprehensive answers without needing follow-up prompts.")

    # positive/negative keyword ratio
    total_pos = sum(
        len([w for w in t.answer.lower().split()
             if w in ["achieved", "led", "improved", "delivered", "resolved", "collaborated"]])
        for t in session.turns if t.answer
    )
    if total_pos >= 8:
        obs.append("Used a strong positive vocabulary throughout — conveys confidence and ownership.")

    # performance consistency
    perf = session.performance_level()
    if perf == PerformanceLevel.STRONG:
        obs.append("Performance was consistently strong across competency areas.")
    elif perf == PerformanceLevel.WEAK:
        obs.append("Performance was inconsistent; some competency areas showed limited evidence.")

    return obs or ["Insufficient data for detailed behavioral observation."]


def _candidate_summary(session: InterviewSession, overall: float, rec: str) -> str:
    perf = session.performance_level().value
    duration = session.duration_minutes()
    covered = len(session.covered_competencies)
    name = session.candidate_name
    role = session.candidate_role
    exp  = session.candidate_experience

    strengths = session.strongest_competencies(2)
    s_labels = " and ".join(c.replace("_", " ") for c in strengths)

    return (
        f"{name} is a {exp} professional applying for the {role} role. "
        f"The interview covered {session.question_count} questions across {covered} competency areas "
        f"over approximately {duration} minutes. "
        f"Overall performance was {perf} with a weighted score of {overall}/10. "
        f"Key strengths were observed in {s_labels}. "
        f"Hiring recommendation: {rec}."
    )


def _recommendation_reason(session: InterviewSession, overall: float, rec: str) -> str:
    comm  = round(session.get_score("communication"), 1)
    lead  = round(session.get_score("leadership"), 1)
    prob  = round(session.get_score("problem_solving"), 1)
    team  = round(session.get_score("teamwork"), 1)
    conf  = round(session.get_score("confidence"), 1)

    base = (
        f"Based on {session.question_count} interview questions, the candidate achieved "
        f"an overall weighted score of {overall}/10. "
        f"Communication: {comm}/10, Leadership: {lead}/10, Problem Solving: {prob}/10, "
        f"Teamwork: {team}/10, Confidence: {conf}/10. "
    )

    if rec == "Strong Hire":
        return base + "The candidate demonstrated exceptional performance across all evaluated dimensions and is highly recommended for the role."
    if rec == "Hire":
        return base + "The candidate showed solid competency across key dimensions and is recommended for the role with standard onboarding support."
    if rec == "Borderline":
        return base + "The candidate showed potential but had mixed performance in some key areas. A second-round interview or skills assessment is recommended before a final decision."
    return base + "The candidate did not demonstrate sufficient competency in the key areas required for this role. A No Hire is recommended at this time."


# ─────────────────────────────────────────────────────────────────────────────
# Main report builder
# ─────────────────────────────────────────────────────────────────────────────

class ReportGenerator:

    @staticmethod
    def generate(session: InterviewSession) -> dict:
        """Build and return the full ACIE JSON report dict."""
        overall_raw = session.overall_score()
        # scale to 0-100
        overall_100 = round(overall_raw * 10, 1)

        rec   = _recommendation(overall_100)
        conf  = _confidence_level(session)

        report: dict[str, Any] = {
            "candidate_name"    : session.candidate_name,
            "candidate_role"    : session.candidate_role,
            "candidate_experience": session.candidate_experience,
            "interview_date"    : datetime.now().strftime("%Y-%m-%d %H:%M"),
            "duration_minutes"  : session.duration_minutes(),
            "questions_asked"   : session.question_count,
            "candidate_summary" : _candidate_summary(session, overall_raw, rec),
        }

        # ── competency scores + evidence ──────────────────────────────────────
        for comp in [
            "communication", "confidence", "leadership", "teamwork",
            "problem_solving", "adaptability", "decision_making",
            "professionalism", "emotional_intelligence", "learning_ability",
        ]:
            rec_data = session.competencies.get(comp)
            report[comp] = {
                "score"    : round(rec_data.score, 1) if rec_data else 5.0,
                "evidence" : rec_data.evidence if rec_data else [],
            }

        # ── insights ──────────────────────────────────────────────────────────
        report["strengths"]               = _strengths(session)
        report["areas_for_improvement"]   = _areas_for_improvement(session)
        report["behavioral_observations"] = _behavioral_observations(session)

        # ── final verdict ─────────────────────────────────────────────────────
        report["overall_score"]          = overall_100
        report["recommendation"]         = rec
        report["recommendation_reason"]  = _recommendation_reason(session, overall_raw, rec)
        report["confidence_level"]       = conf

        return report

    @staticmethod
    def save(report: dict, session: InterviewSession) -> str:
        """Save the report as JSON and return the file path."""
        ts = datetime.now().strftime("%Y%m%d_%H%M%S")
        safe_name = session.candidate_name.replace(" ", "_").lower()
        filename = f"report_{safe_name}_{ts}.json"
        path = os.path.join(REPORT_DIR, filename)

        with open(path, "w", encoding="utf-8") as fh:
            json.dump(report, fh, indent=2, ensure_ascii=False)

        return path

    @staticmethod
    def text_summary(report: dict) -> str:
        """Human-readable summary for the CLI."""
        lines = [
            "=" * 60,
            "  HIRA ACIE — INTERVIEW REPORT",
            "=" * 60,
            f"  Candidate  : {report.get('candidate_name')}",
            f"  Role       : {report.get('candidate_role')}",
            f"  Experience : {report.get('candidate_experience')}",
            f"  Date       : {report.get('interview_date')}",
            f"  Duration   : {report.get('duration_minutes')} min",
            f"  Questions  : {report.get('questions_asked')}",
            "-" * 60,
            "  COMPETENCY SCORES",
            "-" * 60,
        ]

        competencies = [
            "communication", "confidence", "leadership", "teamwork",
            "problem_solving", "adaptability", "decision_making",
            "professionalism", "emotional_intelligence", "learning_ability",
        ]
        for comp in competencies:
            data  = report.get(comp, {})
            score = data.get("score", 0)
            bar   = "█" * int(score) + "░" * (10 - int(score))
            label = comp.replace("_", " ").title().ljust(24)
            lines.append(f"  {label} {bar}  {score}/10")

        lines += [
            "-" * 60,
            f"  Overall Score  : {report.get('overall_score')}/100",
            f"  Recommendation : {report.get('recommendation')}",
            f"  Confidence     : {report.get('confidence_level')}",
            "-" * 60,
            "  STRENGTHS",
        ]
        for s in report.get("strengths", []):
            lines.append(f"    • {s}")

        lines.append("  AREAS FOR IMPROVEMENT")
        for a in report.get("areas_for_improvement", []):
            lines.append(f"    • {a}")

        lines.append("  BEHAVIORAL OBSERVATIONS")
        for b in report.get("behavioral_observations", []):
            lines.append(f"    • {b}")

        lines += [
            "-" * 60,
            "  SUMMARY",
            f"  {report.get('candidate_summary', '')}",
            "-" * 60,
            "  REASON FOR RECOMMENDATION",
            f"  {report.get('recommendation_reason', '')}",
            "=" * 60,
        ]

        return "\n".join(lines)
