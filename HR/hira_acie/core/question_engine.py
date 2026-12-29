"""
HIRA ACIE — Adaptive Question Engine
======================================
Responsibilities:
  1. Analyse every candidate answer for:
       • length / depth signal
       • STAR component coverage
       • keyword presence (confidence, leadership, teamwork …)
       • sentiment proxies (positive/negative phrasing)
  2. Score all competencies based on the answer analysis.
  3. Decide what to ask next:
       • follow-up if the answer was vague / STAR incomplete
       • harder question if the candidate is performing strongly
       • easier / supportive question if the candidate is struggling
       • pivot to uncovered competency if breadth is lacking
  4. Use the RAG engine to fetch a relevant question and rephrase it
     naturally so it fits the conversation.
  5. Maintain a question plan (ordered list of competency targets)
     that the session manager consumes turn by turn.

All logic is rule-based (no LLM required), making it deterministic,
fast, and fully explainable.
"""

from __future__ import annotations

import random
import re
from typing import Optional

from config import (
    COMPETENCIES,
    COMPETENCY_CATEGORY_MAP,
    STAR_ACTION_KW,
    STAR_RESULT_KW,
    STAR_SITUATION_KW,
    STAR_TASK_KW,
)
from core.rag_engine import RAGEngine
from core.session import (
    CompetencyRecord,
    InterviewPhase,
    InterviewSession,
    PerformanceLevel,
    STARAnalysis,
    Turn,
)


# ─────────────────────────────────────────────────────────────────────────────
# Constants
# ─────────────────────────────────────────────────────────────────────────────

# Ordered interview plan — which competency to probe at each question slot
INTERVIEW_PLAN: list[str] = [
    "communication",          # Q1  — always intro / communication
    "teamwork",               # Q2
    "adaptability",           # Q3
    "problem_solving",        # Q4
    "leadership",             # Q5
    "decision_making",        # Q6
    "emotional_intelligence", # Q7
    "professionalism",        # Q8
    "learning_ability",       # Q9
    "confidence",             # Q10
    "leadership",             # Q11 — second pass on leadership
    "problem_solving",        # Q12 — second pass on problem solving
    "adaptability",           # Q13
    "career_goals",           # Q14 — motivation / goals
    "communication",          # Q15 — closing / reflection
]

# Competency → search query templates for RAG
COMPETENCY_QUERIES: dict[str, list[str]] = {
    "communication"         : ["communication skills explain situation", "how do you communicate with your team"],
    "confidence"            : ["describe yourself strengths", "what are you most proud of"],
    "leadership"            : ["led a team project managed people", "leadership experience challenge"],
    "teamwork"              : ["worked with a team collaboration", "teammate conflict cooperation"],
    "problem_solving"       : ["difficult problem solved challenge", "how do you approach complex problems"],
    "adaptability"          : ["adapt to change learn new skill quickly", "unexpected situation handled"],
    "decision_making"       : ["difficult decision made under pressure", "decision making process"],
    "professionalism"       : ["professional ethics work style integrity", "handled difficult coworker"],
    "emotional_intelligence": ["empathy understand others emotions workplace", "stressful situation calm"],
    "learning_ability"      : ["learned new skill technology quickly", "feedback received improved"],
    "career_goals"          : ["career goals five years motivation", "why this role company"],
}

# Difficulty progression rules
DIFFICULTY_PROGRESSION: dict[PerformanceLevel, str] = {
    PerformanceLevel.STRONG  : "Hard",
    PerformanceLevel.AVERAGE : "Medium",
    PerformanceLevel.WEAK    : "Easy",
}

# Follow-up question templates (appended when STAR is incomplete)
FOLLOWUP_TEMPLATES: dict[str, list[str]] = {
    "Situation": [
        "Could you set the scene a bit more — what was the context or background there?",
        "Can you walk me through the situation in more detail?",
        "What was going on at the time that made this challenging?",
    ],
    "Task": [
        "What specifically was your role or responsibility in that situation?",
        "What were you personally expected to achieve or deliver?",
        "What was the goal you were working towards?",
    ],
    "Action": [
        "What concrete steps did you take to address it?",
        "How exactly did you approach that? What did you actually do?",
        "Walk me through the actions you personally took.",
    ],
    "Result": [
        "What was the outcome? How did it turn out?",
        "What impact did your actions have in the end?",
        "What did you learn from that experience, and what was the final result?",
    ],
}

# Generic vague-answer follow-ups
GENERIC_FOLLOWUPS = [
    "Can you give me a specific example from your experience?",
    "That's interesting — could you elaborate on that a bit more?",
    "What would you say was the most important thing you learned from that?",
    "What would you do differently if you faced that situation again?",
]

# Positive signal keywords (raise scores)
POSITIVE_KW = [
    "achieved", "improved", "led", "managed", "resolved", "delivered",
    "collaborated", "communicated", "learned", "adapted", "succeeded",
    "initiative", "ownership", "responsible", "contributed", "mentored",
    "exceeded", "innovative", "proactive", "efficient",
]

# Negative / hedge signal keywords (lower scores)
NEGATIVE_KW = [
    "i don't know", "not sure", "never done", "i can't", "i couldn't",
    "i avoided", "i ignored", "i didn't", "no experience", "i haven't",
    "i wouldn't", "i don't have",
]


# ─────────────────────────────────────────────────────────────────────────────
# Answer analyser
# ─────────────────────────────────────────────────────────────────────────────

class AnswerAnalyser:
    """Analyses a raw candidate answer and extracts signal."""

    @staticmethod
    def analyse_star(text: str) -> STARAnalysis:
        t = text.lower()
        return STARAnalysis(
            has_situation = any(kw in t for kw in STAR_SITUATION_KW),
            has_task      = any(kw in t for kw in STAR_TASK_KW),
            has_action    = any(kw in t for kw in STAR_ACTION_KW),
            has_result    = any(kw in t for kw in STAR_RESULT_KW),
        )

    @staticmethod
    def word_count(text: str) -> int:
        return len(text.split())

    @staticmethod
    def sentence_count(text: str) -> int:
        return max(1, len(re.split(r"[.!?]+", text.strip())))

    @staticmethod
    def positive_signal(text: str) -> int:
        t = text.lower()
        return sum(1 for kw in POSITIVE_KW if kw in t)

    @staticmethod
    def negative_signal(text: str) -> int:
        t = text.lower()
        return sum(1 for kw in NEGATIVE_KW if kw in t)

    @staticmethod
    def depth_score(text: str) -> float:
        """
        0–10 depth score based on:
          • word count          (< 30 → shallow, 30–80 → ok, > 80 → deep)
          • sentence variety
          • positive keywords
          • negative penalties
        """
        wc = AnswerAnalyser.word_count(text)
        sc = AnswerAnalyser.sentence_count(text)
        pos = AnswerAnalyser.positive_signal(text)
        neg = AnswerAnalyser.negative_signal(text)

        # length score 0-4
        if wc < 20:
            len_score = 0.5
        elif wc < 40:
            len_score = 2.0
        elif wc < 80:
            len_score = 3.5
        elif wc < 150:
            len_score = 4.0
        else:
            len_score = 4.0

        # structure score 0-3 (more sentences = more structure)
        struct_score = min(3.0, sc * 0.6)

        # keyword bonus 0-3
        kw_score = min(3.0, pos * 0.75) - min(2.0, neg * 1.0)

        raw = len_score + struct_score + kw_score
        return max(0.0, min(10.0, round(raw, 1)))

    @classmethod
    def full_analysis(cls, text: str) -> dict:
        star = cls.analyse_star(text)
        depth = cls.depth_score(text)
        wc = cls.word_count(text)
        pos = cls.positive_signal(text)
        neg = cls.negative_signal(text)
        is_vague = wc < 30 or depth < 3.5

        return {
            "word_count"    : wc,
            "depth_score"   : depth,
            "star"          : star,
            "positive_kw"   : pos,
            "negative_kw"   : neg,
            "is_vague"      : is_vague,
        }


# ─────────────────────────────────────────────────────────────────────────────
# Competency scorer
# ─────────────────────────────────────────────────────────────────────────────

class CompetencyScorer:
    """
    Maps answer analysis → per-competency score updates.
    Each rule is explicit and documented.
    """

    # Which competencies a given category primarily signals
    CATEGORY_COMPETENCY_MAP: dict[str, list[str]] = {
        "Adaptability"       : ["adaptability", "learning_ability", "problem_solving"],
        "Motivation"         : ["confidence", "learning_ability"],
        "Leadership"         : ["leadership", "decision_making", "confidence", "problem_solving"],
        "Culture Fit"        : ["professionalism", "teamwork"],
        "Work Style"         : ["professionalism", "adaptability", "problem_solving"],
        "Career Goals"       : ["confidence", "learning_ability"],
        "Team Collaboration" : ["teamwork", "communication", "emotional_intelligence"],
        "Conflict Resolution": ["emotional_intelligence", "communication", "decision_making", "problem_solving"],
    }

    @classmethod
    def score_turn(
        cls,
        turn: Turn,
        analysis: dict,
        session: InterviewSession,
    ) -> dict[str, tuple[float, str]]:
        """
        Returns {competency_name: (score, evidence_text)} for all updated
        competencies based on this turn.
        """
        updates: dict[str, tuple[float, str]] = {}
        depth   = analysis["depth_score"]
        star    = analysis["star"]
        wc      = analysis["word_count"]
        pos     = analysis["positive_kw"]
        neg     = analysis["negative_kw"]

        # ── always update communication ────────────────────────────────────
        comm_score = cls._communication_score(depth, wc, star)
        updates["communication"] = (
            comm_score,
            f"Answer depth {depth}/10 with {wc} words on '{turn.category}' question.",
        )

        # ── confidence: length + positive framing + no hedging ────────────
        conf_score = min(10.0, depth + pos * 0.5 - neg * 0.8)
        conf_score = max(1.0, conf_score)
        ev_conf = (
            f"Used {pos} confident/positive expressions in answer."
            if pos > 0 else
            f"Answer depth {depth}/10 on '{turn.category}' question."
        )
        updates["confidence"] = (round(conf_score, 1), ev_conf)

        # ── category-specific competencies ────────────────────────────────
        for comp in cls.CATEGORY_COMPETENCY_MAP.get(turn.category, []):
            score = cls._category_score(comp, depth, star, pos, neg)
            evidence = cls._build_evidence(comp, turn, analysis)
            updates[comp] = (score, evidence)

        # ── STAR completeness → emotional intelligence / professionalism ──
        if star.completeness >= 0.75:
            updates["professionalism"] = (
                min(10.0, depth + 1.0),
                "Gave a well-structured, complete answer using STAR components.",
            )
        elif star.completeness < 0.25 and wc > 40:
            # long but unstructured
            updates["professionalism"] = (
                max(1.0, depth - 1.0),
                "Answer lacked clear structure despite sufficient length.",
            )

        # ── learning signal ────────────────────────────────────────────────
        learning_kw = ["learned", "improved", "realised", "grew", "understood", "mistake", "feedback"]
        if any(kw in turn.answer.lower() for kw in learning_kw):
            updates["learning_ability"] = (
                min(10.0, depth + 0.5),
                "Demonstrated reflection and learning from experience.",
            )

        return updates

    @staticmethod
    def _communication_score(depth: float, wc: int, star: STARAnalysis) -> float:
        base = depth
        if wc > 60:
            base += 0.5
        if star.completeness > 0.5:
            base += 1.0
        return max(1.0, min(10.0, round(base, 1)))

    @staticmethod
    def _category_score(
        competency: str,
        depth: float,
        star: STARAnalysis,
        pos: int,
        neg: int,
    ) -> float:
        base = depth
        star_bonus = star.completeness * 2.0
        kw_adj = pos * 0.4 - neg * 0.6
        score = base + star_bonus * 0.5 + kw_adj
        return max(1.0, min(10.0, round(score, 1)))

    @staticmethod
    def _build_evidence(
        competency: str,
        turn: Turn,
        analysis: dict,
    ) -> str:
        star: STARAnalysis = analysis["star"]
        depth = analysis["depth_score"]
        wc = analysis["word_count"]
        present = [c for c in ["Situation", "Task", "Action", "Result"]
                   if getattr(star, f"has_{c.lower()}")]

        if competency == "leadership":
            return f"Leadership question answered with depth {depth}/10; STAR: {present}."
        if competency == "teamwork":
            return f"Teamwork question — {wc} words, STAR components: {present}."
        if competency == "emotional_intelligence":
            return f"EI/Conflict question answered — depth {depth}/10."
        if competency == "adaptability":
            return f"Adaptability question — depth {depth}/10."
        if competency == "decision_making":
            return f"Decision-making question — depth {depth}/10, STAR: {present}."
        return f"Scored {depth}/10 on '{turn.category}' question."


# ─────────────────────────────────────────────────────────────────────────────
# Question engine
# ─────────────────────────────────────────────────────────────────────────────

class QuestionEngine:
    """
    Orchestrates question selection and answer evaluation.

    Public API
    ----------
    process_answer(session, answer)  →  updates session scores
    next_question(session)           →  Turn (question to ask)
    get_followup(session)            →  str | None
    """

    def __init__(self, rag: RAGEngine) -> None:
        self.rag      = rag
        self.analyser = AnswerAnalyser()
        self.scorer   = CompetencyScorer()

    # ── process an answer ─────────────────────────────────────────────────────

    def process_answer(self, session: InterviewSession, answer: str) -> dict:
        """
        Analyse the answer, update scores, record STAR on the last turn.
        Returns the full analysis dict (for UI display / logging).
        """
        if not session.turns:
            return {}

        last = session.turns[-1]
        last.answer = answer

        analysis = AnswerAnalyser.full_analysis(answer)
        last.star = analysis["star"]

        # score updates
        updates = self.scorer.score_turn(last, analysis, session)
        for competency, (score, evidence) in updates.items():
            session.update_competency(competency, score, evidence)

        # store snapshot of all scores on the turn
        last.scores_snapshot = {k: round(v.score, 1) for k, v in session.competencies.items()}

        return analysis

    # ── decide next question ──────────────────────────────────────────────────

    def next_question(self, session: InterviewSession) -> Turn:
        """
        Decide which competency to probe next and retrieve a question via RAG.
        Returns a fully constructed Turn (without an answer yet).
        """
        q_num = session.current_turn_number()
        perf  = session.performance_level()
        diff  = DIFFICULTY_PROGRESSION[perf]

        # ── phase transition logic ────────────────────────────────────────────
        if session.phase == InterviewPhase.INTRO:
            session.phase = InterviewPhase.CORE

        if session.question_count >= 8 and session.question_count < 12:
            session.phase = InterviewPhase.DEEP_DIVE

        if session.question_count >= 12:
            session.phase = InterviewPhase.CLOSE

        # ── pick the target competency ────────────────────────────────────────
        target_competency = self._pick_competency(session, q_num)

        # ── map competency → RAG category ────────────────────────────────────
        category = COMPETENCY_CATEGORY_MAP.get(target_competency)
        query    = random.choice(COMPETENCY_QUERIES.get(target_competency, [target_competency]))

        # ── retrieve from RAG ─────────────────────────────────────────────────
        candidates = self.rag.retrieve(
            query=query,
            category=category,
            difficulty=diff,
            top_k=5,
            exclude_questions=session.asked_questions,
        )

        # fallback: drop difficulty filter if nothing returned
        if not candidates:
            candidates = self.rag.retrieve(
                query=query,
                category=category,
                top_k=5,
                exclude_questions=session.asked_questions,
            )

        # last resort: any matching query
        if not candidates:
            candidates = self.rag.retrieve(
                query=query,
                top_k=3,
                exclude_questions=session.asked_questions,
            )

        if candidates:
            rec = candidates[0]
        else:
            # ultimate fallback — generic question
            rec = {
                "question"    : "Can you tell me about a challenge you faced and how you overcame it?",
                "category"    : "Adaptability",
                "difficulty"  : diff,
                "source_type" : "Behavioral",
            }

        question_text = self._rephrase(rec["question"], session, target_competency)

        turn = Turn(
            question_number = q_num,
            question        = question_text,
            category        = rec.get("category", category or "General"),
            difficulty      = rec.get("difficulty", diff),
            source_type     = rec.get("source_type", "Behavioral"),
            is_followup     = False,
        )
        return turn

    # ── follow-up decision ────────────────────────────────────────────────────

    def needs_followup(self, session: InterviewSession, analysis: dict) -> bool:
        """
        Decide whether a follow-up question is warranted.
        Rules:
          - Answer is vague (< 30 words or depth < 3.5)
          - STAR is very incomplete (< 0.5) on a Behavioral/STAR question
          - No more than 2 consecutive follow-ups
        """
        if session.followup_count >= 2:
            return False

        last = session.last_turn()
        if not last:
            return False

        if analysis.get("is_vague"):
            return True

        star: STARAnalysis = analysis.get("star")
        if star and last.source_type in ("STAR-Based", "Behavioral"):
            if star.completeness < 0.5:
                return True

        return False

    def get_followup_text(self, session: InterviewSession, analysis: dict) -> str:
        """Return a natural follow-up question string."""
        star: STARAnalysis = analysis.get("star")
        last = session.last_turn()

        # target the first missing STAR component
        if star and last and last.source_type in ("STAR-Based", "Behavioral"):
            for component in star.missing:
                templates = FOLLOWUP_TEMPLATES.get(component, [])
                if templates:
                    return random.choice(templates)

        # vague answer
        if analysis.get("is_vague"):
            return random.choice(GENERIC_FOLLOWUPS)

        return random.choice(GENERIC_FOLLOWUPS)

    def build_followup_turn(self, session: InterviewSession, analysis: dict) -> Turn:
        text = self.get_followup_text(session, analysis)
        last = session.last_turn()
        return Turn(
            question_number = session.current_turn_number(),
            question        = text,
            category        = last.category if last else "General",
            difficulty      = last.difficulty if last else "Medium",
            source_type     = "Follow-up",
            is_followup     = True,
        )

    # ── private helpers ───────────────────────────────────────────────────────

    def _pick_competency(self, session: InterviewSession, q_num: int) -> str:
        """Choose which competency to target for this question."""
        perf = session.performance_level()

        # use the plan for the first 10 questions
        if q_num <= len(INTERVIEW_PLAN):
            planned = INTERVIEW_PLAN[q_num - 1]
        else:
            # deep-dive / close phase: target weakest uncovered
            uncovered = session.uncovered_competencies()
            if uncovered:
                planned = uncovered[0]
            else:
                planned = session.weakest_competencies(1)[0]

        # for strong performers, occasionally escalate to leadership
        if perf == PerformanceLevel.STRONG and q_num > 5:
            leadership_targets = ["leadership", "decision_making", "problem_solving"]
            if planned not in leadership_targets:
                planned = random.choice(leadership_targets)

        return planned

    @staticmethod
    def _rephrase(raw_question: str, session: InterviewSession, competency: str) -> str:
        """
        Lightly personalise the retrieved question so it reads naturally
        in the context of this specific interview.
        """
        # remove trailing duplicate (dataset artifact: some questions end with themselves)
        q = raw_question.strip()
        half = len(q) // 2
        if len(q) > 40 and q[:half].strip().rstrip(".") == q[half:].strip().rstrip("."):
            q = q[:half].strip()

        # occasional natural lead-ins based on context
        lead_ins = [
            "",   # no lead-in most of the time
            "",
            "",
            f"Thinking about your experience as a {session.candidate_role} — ",
            "Building on what you just shared — ",
            "I'd like to explore a different angle now. ",
            "Great. On a related note — ",
        ]
        prefix = random.choice(lead_ins)

        return (prefix + q[0].upper() + q[1:]).strip()
