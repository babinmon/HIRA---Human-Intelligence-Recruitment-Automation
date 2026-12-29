"""
report_generator.py
--------------------
Generates an AI-powered performance report using Qwen2.5:3b via Ollama.

Uses streaming mode so the HTTP read timeout never fires while the model
is mid-generation.  Each streamed chunk resets the idle clock, so even a
slow 3b model on CPU completes without timing out.

Public API:
  generate_report(problems_results) -> str  (markdown-formatted report)
"""

import os
import json
import requests
from dotenv import load_dotenv

load_dotenv()

OLLAMA_URL = os.getenv("OLLAMA_URL",   "http://localhost:11434/api/generate")
MODEL_NAME = os.getenv("OLLAMA_MODEL", "qwen2.5:7b")

# Per-chunk read timeout (seconds).  As long as the model produces a token
# within this window the connection stays alive.
STREAM_CHUNK_TIMEOUT = 60


# ------------------------------------------------------------------
# Prompt — kept short so Qwen2.5:3b finishes in reasonable time
# ------------------------------------------------------------------

def _build_report_prompt(problems_results: list) -> str:
    summary_lines = []
    for idx, pr in enumerate(problems_results, start=1):
        title    = pr.get("problem_title", f"Problem {idx}")
        score    = pr.get("score", 0)
        passed   = pr.get("passed", 0)
        total    = pr.get("total", 0)
        language = pr.get("language", "unknown")

        error_flags = []
        if pr.get("has_compile_error"): error_flags.append("CompileError")
        if pr.get("has_runtime_error"): error_flags.append("RuntimeError")
        if pr.get("has_timeout"):       error_flags.append("Timeout")
        if pr.get("has_rate_limit"):    error_flags.append("SomeTestsSkipped(RateLimit)")

        # Status breakdown (PASS/WRONG_ANSWER/etc.) — counts only, no data
        status_counts: dict[str, int] = {}
        for r in pr.get("results", []):
            s = r.get("status", "UNKNOWN")
            status_counts[s] = status_counts.get(s, 0) + 1
        status_str = ", ".join(f"{k}:{v}" for k, v in status_counts.items()) or "N/A"

        summary_lines.append(
            f"Problem {idx}: {title} | {language} | "
            f"Score {score}% ({passed}/{total}) | "
            f"Statuses: {status_str} | "
            f"Errors: {', '.join(error_flags) or 'None'}"
        )

    overall = round(
        sum(pr.get("score", 0) for pr in problems_results) / len(problems_results), 2
    ) if problems_results else 0.0

    data_block = "\n".join(summary_lines)

    return (
        f"You are a coding interview evaluator. "
        f"A candidate scored {overall}% overall.\n\n"
        f"Results:\n{data_block}\n\n"
        f"Write a concise performance report with these sections "
        f"(use ## headings):\n"
        f"## Overall Score\n"
        f"## Strengths\n"
        f"## Weaknesses\n"
        f"## Likely Mistakes\n"
        f"## Suggestions for Improvement\n"
        f"## Overall Assessment\n\n"
        f"Keep each section to 2-4 sentences. "
        f"Base everything only on the statistics above. "
        f"Do not invent test details."
    )


# ------------------------------------------------------------------
# Streaming Ollama call
# ------------------------------------------------------------------

def _ask_qwen_streaming(prompt: str) -> str:
    """
    Call Ollama with stream=True and collect the full response.

    Streaming means each generated token is sent as a separate JSON line.
    The per-read timeout applies to each chunk individually, so the
    connection never idles long enough to time out.
    """
    payload = {
        "model":  MODEL_NAME,
        "prompt": prompt,
        "stream": True,
    }

    response = requests.post(
        OLLAMA_URL,
        json=payload,
        stream=True,
        timeout=STREAM_CHUNK_TIMEOUT,   # per-chunk idle timeout
    )
    response.raise_for_status()

    parts = []
    for raw_line in response.iter_lines(chunk_size=None):
        if not raw_line:
            continue
        try:
            chunk = json.loads(raw_line)
        except (json.JSONDecodeError, ValueError):
            continue

        token = chunk.get("response", "")
        if token:
            parts.append(token)

        if chunk.get("done", False):
            break

    return "".join(parts).strip()


# ------------------------------------------------------------------
# Public API
# ------------------------------------------------------------------

def generate_report(problems_results: list) -> str:
    """
    Generate a markdown performance report via Qwen2.5:3b.

    Returns a markdown string, or an error message string on failure.
    Never raises.
    """
    if not problems_results:
        return "No evaluation data provided. Cannot generate report."

    prompt = _build_report_prompt(problems_results)

    try:
        return _ask_qwen_streaming(prompt)
    except requests.exceptions.Timeout:
        return (
            "Report generation timed out. "
            "Ollama may be under heavy load — try again in a moment."
        )
    except requests.RequestException as exc:
        return f"Report generation failed: {exc}"
