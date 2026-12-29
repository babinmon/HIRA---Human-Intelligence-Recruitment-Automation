"""
HIRA ACIE — Interview Session Manager
======================================
Owns all mutable interview state:
  • candidate profile (name, role, experience)
  • conversation history  (question / answer pairs)
  • per-competency scores  (0-10, updated after every answer)
  • per-competency evidence (list of text snippets)
  • question tracker       (asked questions, categories covered)
  • interview phase        (intro → core → deep-dive → close)
  • STAR component coverage per answer

Everything is plain Python dataclasses / dicts so it serialises easily
to JSON for the Streamlit UI and the final report.
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from enum import Enum
from typing import Optional

from config import COMPETENCIES, MAX_QUESTIONS, MIN_QUESTIONS


# ─────────────────────────────────────────────────────────────────────────────
# Enums
# ─────────────────────────────────────────────────────────────────────────────

class InterviewPhase(str, Enum):
    GREETING   = "greeting"
    INTRO      = "intro"          # self-introduction
    CORE       = "core"           # main competency questions
    DEEP_DIVE  = "deep_dive"      # follow-ups on weak spots
    CLOSE      = "close"          # career goals / motivation
    COMPLETE   = "complete"       # interview finished


class PerformanceLevel(str, Enum):
    STRONG   = "strong"    # avg score ≥ 7.5
    AVERAGE  = "average"   # avg score 5.0–7.4
    WEAK     = "weak"      # avg score < 5.0


# ─────────────────────────────────────────────────────────────────────────────
# STAR analysis result
# ─────────────────────────────────────────────────────────────────────────────

@dataclass
class STARAnalysis:
    has_situation : bool = False
    has_task      : bool = False
    has_action    : bool = False
    has_result    : bool = False

    @property
    def completeness(self) -> float:
        """0.0 – 1.0 fraction of STAR components present."""
        parts = [self.has_situation, self.has_task, self.has_action, self.has_result]
        return sum(parts) / 4.0

    @property
    def missing(self) -> list[str]:
        out = []
        if not self.has_situation: out.append("Situation")
        if not self.has_task:      out.append("Task")
        if not self.has_action:    out.append("Action")
        if not self.has_result:    out.append("Result")
        return out

    def to_dict(self) -> dict:
        return {
            "situation" : self.has_situation,
            "task"      : self.has_task,
            "action"    : self.has_action,
            "result"    : self.has_result,
            "completeness": round(self.completeness, 2),
            "missing"   : self.missing,
        }


# ─────────────────────────────────────────────────────────────────────────────
# Single turn in the conversation
# ─────────────────────────────────────────────────────────────────────────────

@dataclass
class Turn:
    question_number : int
    question        : str
    category        : str
    difficulty      : str
    source_type     : str
    answer          : str = ""
    star            : Optional[STARAnalysis] = None
    scores_snapshot : dict[str, float] = field(default_factory=dict)
    timestamp       : float = field(default_factory=time.time)
    is_followup     : bool = False

    def to_dict(self) -> dict:
        return {
            "question_number" : self.question_number,
            "question"        : self.question,
            "category"        : self.category,
            "difficulty"      : self.difficulty,
            "source_type"     : self.source_type,
            "answer"          : self.answer,
            "star"            : self.star.to_dict() if self.star else None,
            "is_followup"     : self.is_followup,
            "timestamp"       : self.timestamp,
        }


# ─────────────────────────────────────────────────────────────────────────────
# Competency tracker
# ─────────────────────────────────────────────────────────────────────────────

@dataclass
class CompetencyRecord:
    name     : str
    score    : float = 5.0          # default neutral score
    evidence : list[str] = field(default_factory=list)
    updates  : int = 0              # how many times this was scored

    def update(self, new_score: float, evidence_text: str) -> None:
        """Running weighted average — recent scores matter more."""
        if self.updates == 0:
            self.score = new_score
        else:
            # exponential moving average weight 0.4 towards new score
            self.score = round(0.6 * self.score + 0.4 * new_score, 2)
        self.score = max(0.0, min(10.0, self.score))
        if evidence_text.strip():
            self.evidence.append(evidence_text.strip())
        self.updates += 1

    def to_dict(self) -> dict:
        return {
            "score"    : round(self.score, 1),
            "evidence" : self.evidence,
        }


# ─────────────────────────────────────────────────────────────────────────────
# Main session object
# ─────────────────────────────────────────────────────────────────────────────

class InterviewSession:
    """
    Central state container for one complete interview session.

    Usage
    -----
    session = InterviewSession()
    session.set_candidate("Alice", "Software Engineer", "2 years")
    session.start()
    # ... question / answer loop
    session.add_turn(turn)
    session.update_competency("communication", 8.0, "Spoke clearly and used concrete examples.")
    # ... end
    session.finish()
    """

    def __init__(self) -> None:
        # candidate metadata
        self.candidate_name       : str  = "Candidate"
        self.candidate_role       : str  = "General"
        self.candidate_experience : str  = "fresher"

        # interview flow
        self.phase          : InterviewPhase  = InterviewPhase.GREETING
        self.turns          : list[Turn]      = []
        self.followup_count : int             = 0   # consecutive follow-ups asked

        # question tracking
        self.asked_questions    : set[str]   = set()
        self.covered_categories : set[str]   = set()
        self.covered_competencies: set[str]  = set()

        # competency records — initialise all to neutral 5
        self.competencies: dict[str, CompetencyRecord] = {
            c: CompetencyRecord(name=c) for c in COMPETENCIES
        }

        # timing
        self.start_time  : float = 0.0
        self.end_time    : float = 0.0

        # interview-level flags
        self.intro_done  : bool = False
        self.needs_followup: bool = False   # flag set by question engine

    # ── candidate setup ───────────────────────────────────────────────────────

    def set_candidate(self, name: str, role: str, experience: str) -> None:
        self.candidate_name       = name.strip().title()
        self.candidate_role       = role.strip()
        self.candidate_experience = experience.strip()

    # ── lifecycle ─────────────────────────────────────────────────────────────

    def start(self) -> None:
        self.start_time = time.time()
        self.phase = InterviewPhase.INTRO

    def finish(self) -> None:
        self.end_time = time.time()
        self.phase = InterviewPhase.COMPLETE

    # ── turn management ───────────────────────────────────────────────────────

    def add_turn(self, turn: Turn) -> None:
        self.turns.append(turn)
        self.asked_questions.add(turn.question)
        if turn.category:
            self.covered_categories.add(turn.category)
        if turn.is_followup:
            self.followup_count += 1
        else:
            self.followup_count = 0

    def current_turn_number(self) -> int:
        return len(self.turns) + 1

    def last_turn(self) -> Turn | None:
        return self.turns[-1] if self.turns else None

    def last_answer(self) -> str:
        t = self.last_turn()
        return t.answer if t else ""

    # ── competency scoring ────────────────────────────────────────────────────

    def update_competency(
        self,
        competency: str,
        score: float,
        evidence: str = "",
    ) -> None:
        key = competency.lower().replace(" ", "_")
        if key in self.competencies:
            self.competencies[key].update(score, evidence)
            self.covered_competencies.add(key)

    def get_score(self, competency: str) -> float:
        key = competency.lower().replace(" ", "_")
        return self.competencies.get(key, CompetencyRecord(key)).score

    def average_score(self) -> float:
        scores = [c.score for c in self.competencies.values()]
        return round(sum(scores) / len(scores), 2) if scores else 5.0

    def overall_score(self) -> float:
        """
        Weighted overall score.
        Communication, leadership, problem_solving get slightly more weight.
        """
        weights = {
            "communication"         : 1.2,
            "confidence"            : 1.0,
            "leadership"            : 1.1,
            "teamwork"              : 1.0,
            "problem_solving"       : 1.1,
            "adaptability"          : 1.0,
            "decision_making"       : 1.0,
            "professionalism"       : 1.0,
            "emotional_intelligence": 1.0,
            "learning_ability"      : 1.0,
        }
        total_w = sum(weights.values())
        weighted = sum(
            self.competencies[c].score * weights.get(c, 1.0)
            for c in self.competencies
        )
        return round((weighted / total_w), 2)

    # ── performance level ─────────────────────────────────────────────────────

    def performance_level(self) -> PerformanceLevel:
        avg = self.average_score()
        if avg >= 7.5:
            return PerformanceLevel.STRONG
        if avg >= 5.0:
            return PerformanceLevel.AVERAGE
        return PerformanceLevel.WEAK

    # ── interview progress ────────────────────────────────────────────────────

    @property
    def question_count(self) -> int:
        return len(self.turns)

    @property
    def is_complete(self) -> bool:
        return self.phase == InterviewPhase.COMPLETE

    @property
    def should_end(self) -> bool:
        """True when the interview has gathered enough signal."""
        return (
            self.question_count >= MAX_QUESTIONS
            or (
                self.question_count >= MIN_QUESTIONS
                and len(self.covered_competencies) >= 8
            )
        )

    def uncovered_competencies(self) -> list[str]:
        return [c for c in COMPETENCIES if c not in self.covered_competencies]

    def weakest_competencies(self, n: int = 3) -> list[str]:
        """Return the n lowest-scored competencies (for targeted deep-dives)."""
        sorted_c = sorted(self.competencies.items(), key=lambda x: x[1].score)
        return [name for name, _ in sorted_c[:n]]

    def strongest_competencies(self, n: int = 3) -> list[str]:
        sorted_c = sorted(self.competencies.items(), key=lambda x: x[1].score, reverse=True)
        return [name for name, _ in sorted_c[:n]]

    # ── duration ──────────────────────────────────────────────────────────────

    def duration_minutes(self) -> float:
        end = self.end_time if self.end_time else time.time()
        return round((end - self.start_time) / 60, 1)

    # ── serialisation ─────────────────────────────────────────────────────────

    def to_dict(self) -> dict:
        return {
            "candidate_name"       : self.candidate_name,
            "candidate_role"       : self.candidate_role,
            "candidate_experience" : self.candidate_experience,
            "phase"                : self.phase.value,
            "question_count"       : self.question_count,
            "duration_minutes"     : self.duration_minutes(),
            "overall_score"        : self.overall_score(),
            "average_score"        : self.average_score(),
            "performance_level"    : self.performance_level().value,
            "covered_categories"   : list(self.covered_categories),
            "covered_competencies" : list(self.covered_competencies),
            "competencies"         : {k: v.to_dict() for k, v in self.competencies.items()},
            "turns"                : [t.to_dict() for t in self.turns],
        }
