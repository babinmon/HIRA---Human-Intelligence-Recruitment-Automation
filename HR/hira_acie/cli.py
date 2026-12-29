"""
HIRA ACIE — CLI Interview Runner
==================================
Run a full adaptive HR interview from the terminal.

Usage:
    python cli.py

The interviewer (ACIE) greets the candidate, asks 10-15 adaptive questions,
evaluates every answer in real time, then prints and saves the final report.
"""

from __future__ import annotations

import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from rich.console import Console
from rich.panel import Panel
from rich.prompt import Prompt
from rich.rule import Rule
from rich.table import Table
from rich import box
from rich.text import Text

from config import MAX_QUESTIONS, MIN_QUESTIONS
from core.rag_engine import get_engine
from core.session import InterviewPhase, InterviewSession, PerformanceLevel
from core.question_engine import QuestionEngine
from core.report_generator import ReportGenerator

console = Console()


# ─────────────────────────────────────────────────────────────────────────────
# Display helpers
# ─────────────────────────────────────────────────────────────────────────────

def _header() -> None:
    console.print()
    console.print(Panel.fit(
        "[bold cyan]HIRA Recruitment Platform[/bold cyan]\n"
        "[bold white]Adaptive Candidate Intelligence Engine  (ACIE)[/bold white]\n"
        "[dim]Powered by RAG + Semantic Embeddings[/dim]",
        border_style="cyan",
        padding=(1, 4),
    ))
    console.print()


def _interviewer(text: str) -> None:
    """Print an interviewer message."""
    console.print(f"\n[bold green]Alex (Interviewer):[/bold green]  {text}\n")


def _system(text: str) -> None:
    """Print a system/info message."""
    console.print(f"[dim yellow]  ▸ {text}[/dim yellow]")


def _divider(label: str = "") -> None:
    console.print(Rule(f"[dim]{label}[/dim]", style="dim"))


def _get_candidate_input(prompt_text: str = "You") -> str:
    """Read candidate input, handle Ctrl-C gracefully."""
    try:
        answer = Prompt.ask(f"\n[bold white]{prompt_text}[/bold white]")
        return answer.strip()
    except (KeyboardInterrupt, EOFError):
        console.print("\n\n[yellow]Interview interrupted by user.[/yellow]")
        sys.exit(0)


def _score_bar(score: float, width: int = 10) -> str:
    filled = int(round(score))
    empty  = width - filled
    return "[green]" + "█" * filled + "[/green][dim]" + "░" * empty + "[/dim]"


def _print_live_scores(session: InterviewSession) -> None:
    """Print a compact score table after each question."""
    table = Table(box=box.SIMPLE, show_header=False, padding=(0, 1))
    table.add_column("Competency", style="dim", width=26)
    table.add_column("Score", width=16)
    table.add_column("Pts", justify="right", style="cyan", width=6)

    rows = [
        ("Communication",          session.get_score("communication")),
        ("Confidence",             session.get_score("confidence")),
        ("Leadership",             session.get_score("leadership")),
        ("Teamwork",               session.get_score("teamwork")),
        ("Problem Solving",        session.get_score("problem_solving")),
        ("Adaptability",           session.get_score("adaptability")),
        ("Decision Making",        session.get_score("decision_making")),
        ("Professionalism",        session.get_score("professionalism")),
        ("Emotional Intelligence", session.get_score("emotional_intelligence")),
        ("Learning Ability",       session.get_score("learning_ability")),
    ]
    for label, score in rows:
        table.add_row(label, _score_bar(score), f"{score:.1f}")

    avg = session.average_score()
    perf = session.performance_level().value.upper()
    color = {"STRONG": "green", "AVERAGE": "yellow", "WEAK": "red"}.get(perf, "white")

    console.print(Panel(
        table,
        title=f"[bold]Live Scores  •  Avg {avg:.1f}/10  •  [{color}]{perf}[/{color}][/bold]",
        border_style="dim blue",
        padding=(0, 1),
    ))


def _print_final_report(report: dict, path: str) -> None:
    """Render the final report to the console."""
    _divider()
    console.print()
    console.print(Panel.fit(
        "[bold cyan]HIRA ACIE — FINAL INTERVIEW REPORT[/bold cyan]",
        border_style="cyan",
    ))

    # candidate info
    info = Table(box=box.SIMPLE, show_header=False, padding=(0, 2))
    info.add_column("Field", style="dim", width=18)
    info.add_column("Value", style="white")
    info.add_row("Candidate",  report["candidate_name"])
    info.add_row("Role",       report["candidate_role"])
    info.add_row("Experience", report["candidate_experience"])
    info.add_row("Date",       report["interview_date"])
    info.add_row("Duration",   f"{report['duration_minutes']} min")
    info.add_row("Questions",  str(report["questions_asked"]))
    console.print(info)

    _divider("Competency Scores")

    score_table = Table(box=box.SIMPLE_HEAD, show_header=True, padding=(0, 1))
    score_table.add_column("Competency",  style="bold white", width=26)
    score_table.add_column("Score Bar",   width=14)
    score_table.add_column("Score",       justify="right", style="cyan", width=7)
    score_table.add_column("Evidence",    style="dim", width=50)

    comps = [
        "communication", "confidence", "leadership", "teamwork",
        "problem_solving", "adaptability", "decision_making",
        "professionalism", "emotional_intelligence", "learning_ability",
    ]
    for comp in comps:
        data  = report.get(comp, {})
        score = data.get("score", 5.0)
        ev    = data.get("evidence", [])
        ev_text = ev[0][:48] + "…" if ev else "—"
        score_table.add_row(
            comp.replace("_", " ").title(),
            _score_bar(score),
            f"{score}/10",
            ev_text,
        )
    console.print(score_table)

    # overall + recommendation
    overall = report["overall_score"]
    rec     = report["recommendation"]
    conf    = report["confidence_level"]
    rec_color = {
        "Strong Hire": "bold green",
        "Hire":        "green",
        "Borderline":  "yellow",
        "No Hire":     "red",
    }.get(rec, "white")

    console.print()
    console.print(f"  [bold]Overall Score  :[/bold]  [cyan]{overall}/100[/cyan]")
    console.print(f"  [bold]Recommendation :[/bold]  [{rec_color}]{rec}[/{rec_color}]")
    console.print(f"  [bold]Confidence     :[/bold]  {conf}")

    _divider("Strengths")
    for s in report.get("strengths", []):
        console.print(f"  [green]✔[/green]  {s}")

    _divider("Areas for Improvement")
    for a in report.get("areas_for_improvement", []):
        console.print(f"  [yellow]▲[/yellow]  {a}")

    _divider("Behavioral Observations")
    for b in report.get("behavioral_observations", []):
        console.print(f"  [dim]•[/dim]  {b}")

    _divider("Summary")
    console.print(f"  {report.get('candidate_summary', '')}\n")

    _divider("Reason for Recommendation")
    console.print(f"  {report.get('recommendation_reason', '')}\n")

    console.print(f"  [dim]Report saved →[/dim]  [underline]{path}[/underline]\n")


# ─────────────────────────────────────────────────────────────────────────────
# Candidate onboarding
# ─────────────────────────────────────────────────────────────────────────────

def _onboard_candidate() -> tuple[str, str, str]:
    """Collect candidate name, role, and experience level."""
    _interviewer(
        "Welcome to the HIRA Recruitment Platform! "
        "I'm Alex, your interviewer for today.\n\n"
        "  Before we begin, I just need a few quick details."
    )

    name = _get_candidate_input("Your full name")
    if not name:
        name = "Candidate"

    console.print("\n  [dim]Available roles:[/dim]")
    roles = [
        "Software Engineer", "Data Scientist", "Product Manager",
        "DevOps Engineer", "UX Designer", "HR Specialist",
        "QA Analyst", "Marketing Associate", "Other",
    ]
    for i, r in enumerate(roles, 1):
        console.print(f"    [cyan]{i}[/cyan]. {r}")

    role_input = _get_candidate_input("Role you are applying for (name or number)")
    try:
        idx = int(role_input) - 1
        role = roles[idx] if 0 <= idx < len(roles) else role_input
    except ValueError:
        role = role_input or "General"

    console.print("\n  [dim]Experience levels:[/dim]")
    exp_options = ["intern", "fresher", "1 year", "2 years", "3 years",
                   "4 years", "5 years", "6 years", "7+ years"]
    for i, e in enumerate(exp_options, 1):
        console.print(f"    [cyan]{i}[/cyan]. {e}")

    exp_input = _get_candidate_input("Your experience level (name or number)")
    try:
        idx = int(exp_input) - 1
        experience = exp_options[idx] if 0 <= idx < len(exp_options) else exp_input
    except ValueError:
        experience = exp_input or "fresher"

    return name, role, experience


# ─────────────────────────────────────────────────────────────────────────────
# Main interview loop
# ─────────────────────────────────────────────────────────────────────────────

def run_interview() -> None:
    _header()

    # ── boot RAG ──────────────────────────────────────────────────────────────
    _system("Initialising RAG engine …")
    rag    = get_engine()
    engine = QuestionEngine(rag)
    _system(f"RAG ready — {rag.index_size:,} question vectors loaded.\n")

    # ── onboard ───────────────────────────────────────────────────────────────
    name, role, experience = _onboard_candidate()

    session = InterviewSession()
    session.set_candidate(name, role, experience)
    session.start()

    _divider()
    _interviewer(
        f"Great to meet you, [bold]{session.candidate_name}[/bold]! "
        f"We're interviewing for the [bold]{session.candidate_role}[/bold] role today.\n\n"
        "  This is a conversational interview — there are no trick questions. "
        "Just speak naturally and draw on your real experiences.\n\n"
        "  The session is approximately 15–20 questions. "
        "Type [bold]'done'[/bold] at any point if you'd like to end early. "
        "Let's get started!"
    )

    # ── interview loop ────────────────────────────────────────────────────────
    while not session.should_end:
        _divider(f"Question {session.current_turn_number()}")

        # get next question
        turn = engine.next_question(session)
        session.add_turn(turn)

        _system(f"Category: {turn.category}  |  Difficulty: {turn.difficulty}  |  Type: {turn.source_type}")
        _interviewer(turn.question)

        answer = _get_candidate_input(session.candidate_name)

        # handle early exit
        if answer.lower() in ("done", "exit", "quit", "end"):
            console.print("\n[yellow]Ending interview early on candidate request.[/yellow]")
            break

        # process answer + update scores
        analysis = engine.process_answer(session, answer)

        _system(
            f"Answer depth: {analysis['depth_score']}/10  |  "
            f"Words: {analysis['word_count']}  |  "
            f"STAR completeness: {analysis['star'].completeness * 100:.0f}%"
        )

        # show live scores every 3 turns
        if session.question_count % 3 == 0:
            _print_live_scores(session)

        # follow-up if needed
        if engine.needs_followup(session, analysis) and not session.should_end:
            fu_turn = engine.build_followup_turn(session, analysis)
            session.add_turn(fu_turn)

            _system("Follow-up question triggered.")
            _interviewer(fu_turn.question)

            fu_answer = _get_candidate_input(session.candidate_name)
            if fu_answer.lower() not in ("done", "exit", "quit", "end"):
                engine.process_answer(session, fu_answer)

    # ── closing ───────────────────────────────────────────────────────────────
    _divider()
    _interviewer(
        "That brings us to the end of our interview today. "
        f"Thank you so much for your time, [bold]{session.candidate_name}[/bold]! "
        "It was great learning about your experiences.\n\n"
        "  You'll be hearing from us soon regarding next steps. "
        "Have a wonderful day!"
    )

    session.finish()

    # ── final report ──────────────────────────────────────────────────────────
    _system("Generating final assessment report …")
    time.sleep(0.5)

    report = ReportGenerator.generate(session)
    path   = ReportGenerator.save(report, session)

    _print_final_report(report, path)


# ─────────────────────────────────────────────────────────────────────────────
# Entry point
# ─────────────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    run_interview()
