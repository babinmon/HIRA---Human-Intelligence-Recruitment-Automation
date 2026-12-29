"""
technical_interview.py
-----------------------
Qwen-powered technical interview engine.

Uses the same Ollama + Qwen2.5:7b already running for aptitude reports.

Public API
----------
generate_questions(candidate_id, language, topics, count) -> list[dict]
    Returns a list of unique technical questions for this candidate.

evaluate_answer(question, answer, language) -> dict
    Returns { score: float, max_score: int, feedback: str, correct: bool }.

ask_qwen(prompt) -> str
    Raw streaming call — exported so callers can do custom prompts.
"""
from __future__ import annotations

import json
import os
import re
import uuid
import requests
from dotenv import load_dotenv

load_dotenv()

OLLAMA_URL       = os.getenv("OLLAMA_URL",   "http://localhost:11434/api/generate")
MODEL_NAME       = os.getenv("OLLAMA_MODEL", "qwen2.5:7b")
CHUNK_TIMEOUT    = 90   # seconds per chunk (generous for longer answers)

# ── Topic catalogue ───────────────────────────────────────────
TOPIC_CATALOGUE = {
    "OS":     "Operating Systems",
    "DBMS":   "Database Management Systems",
    "CN":     "Computer Networks",
    "SD":     "System Design",
    "Java":   "Java Programming",
    "C":      "C Programming",
    "Python": "Python Programming",
    "C++":    "C++ Programming",
    "SQL":    "SQL and Databases",
}

DEFAULT_TOPICS = list(TOPIC_CATALOGUE.keys())   # all topics when none specified

# Points awarded per correct answer (used for max_score per question)
TOPIC_MAX_SCORE = 10   # each question is out of 10


# ──────────────────────────────────────────────────────────────
# Core Ollama call (streaming)
# ──────────────────────────────────────────────────────────────

def ask_qwen(prompt: str, temperature: float = 0.7) -> str:
    """Stream a prompt to Qwen and return the complete response text."""
    payload = {
        "model":   MODEL_NAME,
        "prompt":  prompt,
        "stream":  True,
        "options": {"temperature": temperature, "num_predict": 3000},
    }
    try:
        resp = requests.post(OLLAMA_URL, json=payload, stream=True, timeout=CHUNK_TIMEOUT)
        resp.raise_for_status()
        parts: list[str] = []
        for raw in resp.iter_lines(chunk_size=None):
            if not raw:
                continue
            try:
                chunk = json.loads(raw)
            except (json.JSONDecodeError, ValueError):
                continue
            token = chunk.get("response", "")
            if token:
                parts.append(token)
            if chunk.get("done", False):
                break
        return "".join(parts).strip()
    except requests.exceptions.Timeout:
        return ""
    except Exception:
        return ""


# ──────────────────────────────────────────────────────────────
# Question generation
# ──────────────────────────────────────────────────────────────

def _build_generation_prompt(
    candidate_id: str,
    language: str,
    topics: list[str],
    count: int,
) -> str:
    topic_names = [TOPIC_CATALOGUE.get(t, t) for t in topics]
    lang_note = (
        f"The candidate has chosen '{language}' as their primary programming language. "
        f"Include at least 2 language-specific questions on {language}."
    ) if language else ""

    return f"""You are a senior technical interviewer generating a unique interview question set.

Candidate ID (use for uniqueness seeding): {candidate_id}
Topics to cover: {', '.join(topic_names)}
Total questions: {count}
{lang_note}

RULES:
1. Distribute questions across the topics listed.
2. Each question must be UNIQUE and not a textbook definition — prefer conceptual or scenario-based questions.
3. Vary difficulty: mix easy (30%), medium (50%), hard (20%).
4. Return ONLY a valid JSON array. No text before [ or after ].
5. Each object must have exactly these keys:
   - "id": integer (1-based)
   - "topic": one of the topic names listed above
   - "difficulty": "easy" | "medium" | "hard"
   - "question": the question text (1-3 sentences, clear and specific)
   - "max_score": always {TOPIC_MAX_SCORE}

Example element:
{{
  "id": 1,
  "topic": "Operating Systems",
  "difficulty": "medium",
  "question": "A process is in the 'waiting' state. Explain what event could move it to the 'ready' state and how the scheduler decides what to run next.",
  "max_score": {TOPIC_MAX_SCORE}
}}

Return exactly {count} objects. Return ONLY the JSON array.
"""


def _parse_questions(raw: str, count: int) -> list[dict]:
    """Extract and validate the JSON array from Qwen's response."""
    text = raw.strip()

    # Strip markdown fences (handles ```json, ```JSON, ``` etc.)
    if text.startswith("```"):
        # Remove the opening fence line (e.g. ```json or just ```)
        first_nl = text.find("\n")
        text = text[first_nl + 1:] if first_nl != -1 else text[3:]
    if text.endswith("```"):
        text = text[:-3]
    text = text.strip()

    # Locate the outermost JSON array
    start = text.find("[")
    if start == -1:
        return []

    # Walk from the end to find the matching closing bracket for the outermost [
    depth = 0
    end = -1
    in_string = False
    escape_next = False
    for idx in range(start, len(text)):
        ch = text[idx]
        if escape_next:
            escape_next = False
            continue
        if ch == "\\" and in_string:
            escape_next = True
            continue
        if ch == '"':
            in_string = not in_string
            continue
        if in_string:
            continue
        if ch == "[":
            depth += 1
        elif ch == "]":
            depth -= 1
            if depth == 0:
                end = idx
                break

    if end == -1:
        # Truncated output — try to repair by closing open brackets
        open_depth = 0
        in_string = False
        escape_next = False
        last_complete_obj_end = start  # fallback
        for idx in range(start, len(text)):
            ch = text[idx]
            if escape_next:
                escape_next = False
                continue
            if ch == "\\" and in_string:
                escape_next = True
                continue
            if ch == '"':
                in_string = not in_string
                continue
            if in_string:
                continue
            if ch in ("[", "{"):
                open_depth += 1
            elif ch in ("]", "}"):
                open_depth -= 1
                if open_depth == 1:
                    # Just closed an object inside the array
                    last_complete_obj_end = idx
        # Truncate to last complete object and close the array
        text = text[start:last_complete_obj_end + 1].rstrip().rstrip(",") + "]"
    else:
        text = text[start:end + 1]

    # Remove trailing commas before ] or } (common Qwen quirk)
    text = re.sub(r",\s*([}\]])", r"\1", text)

    try:
        items = json.loads(text)
    except (json.JSONDecodeError, ValueError):
        return []

    validated: list[dict] = []
    seen_questions: set[str] = set()
    for i, item in enumerate(items, start=1):
        if not isinstance(item, dict):
            continue
        q_text = str(item.get("question", "")).strip()
        if not q_text or q_text.lower() in seen_questions:
            continue
        seen_questions.add(q_text.lower())
        validated.append({
            "id":         i,
            "topic":      str(item.get("topic", "General")),
            "difficulty": str(item.get("difficulty", "medium")),
            "question":   q_text,
            "max_score":  int(item.get("max_score", TOPIC_MAX_SCORE)),
        })

    return validated[:count]


def _fallback_questions(
    candidate_id: str,
    language: str,
    topics: list[str],
    count: int,
) -> list[dict]:
    """Hard-coded fallback questions when Qwen is unavailable."""
    import random
    rng = random.Random(candidate_id)

    pool = [
        # OS
        {"topic":"Operating Systems","difficulty":"medium","question":"Explain the difference between a process and a thread. When would you use threads over multiple processes?"},
        {"topic":"Operating Systems","difficulty":"hard","question":"Describe a scenario that can cause a deadlock. What are the four necessary conditions and how can you prevent it?"},
        {"topic":"Operating Systems","difficulty":"easy","question":"What is virtual memory and what problem does it solve?"},
        # DBMS
        {"topic":"Database Management Systems","difficulty":"medium","question":"Explain ACID properties. Which property is most important for a banking application and why?"},
        {"topic":"Database Management Systems","difficulty":"hard","question":"Compare B-Tree and B+-Tree indexing. When would you choose one over the other?"},
        {"topic":"Database Management Systems","difficulty":"easy","question":"What is the difference between a primary key and a unique constraint?"},
        # CN
        {"topic":"Computer Networks","difficulty":"medium","question":"Explain the TCP three-way handshake. What happens if the SYN-ACK is lost?"},
        {"topic":"Computer Networks","difficulty":"easy","question":"What is the difference between TCP and UDP? Give a real-world example for each."},
        {"topic":"Computer Networks","difficulty":"hard","question":"How does HTTPS ensure data integrity and confidentiality? Explain the role of digital certificates."},
        # SD
        {"topic":"System Design","difficulty":"hard","question":"Design a URL shortener service. How would you handle 1 billion URLs and 100k requests per second?"},
        {"topic":"System Design","difficulty":"medium","question":"Explain horizontal vs vertical scaling. When is each approach preferred?"},
        # Language-specific
        {"topic":"Python Programming","difficulty":"medium","question":"Explain the GIL in CPython. How does it affect multi-threaded programs?"},
        {"topic":"Java Programming","difficulty":"medium","question":"What is the difference between HashMap and ConcurrentHashMap? When would you use each?"},
        {"topic":"C++ Programming","difficulty":"hard","question":"Explain RAII. How does it compare to garbage collection in terms of performance and safety?"},
        {"topic":"C Programming","difficulty":"medium","question":"What is a dangling pointer? Give an example and explain how to avoid it."},
        {"topic":"SQL and Databases","difficulty":"medium","question":"Write a SQL query to find the second highest salary from an Employee table."},
    ]

    # Prioritise questions matching requested topics
    lang_full = TOPIC_CATALOGUE.get(language, language)
    topic_names = [TOPIC_CATALOGUE.get(t, t) for t in topics]

    relevant = [q for q in pool if q["topic"] in topic_names or q["topic"] == lang_full]
    other    = [q for q in pool if q not in relevant]

    rng.shuffle(relevant)
    rng.shuffle(other)

    combined = (relevant + other)[:count]
    # Ensure we have `count` items
    while len(combined) < count:
        combined.append({
            "topic": "General",
            "difficulty": "medium",
            "question": f"Explain one important concept from {', '.join(topic_names[:2])} that every developer should know.",
        })

    return [
        {
            "id":         i + 1,
            "topic":      q["topic"],
            "difficulty": q["difficulty"],
            "question":   q["question"],
            "max_score":  TOPIC_MAX_SCORE,
        }
        for i, q in enumerate(combined[:count])
    ]


def generate_questions(
    candidate_id: str,
    language: str,
    topics: list[str] | None = None,
    count: int = 10,
) -> list[dict]:
    """
    Generate a unique set of technical interview questions for this candidate.

    Returns list of { id, topic, difficulty, question, max_score }.
    Uses Qwen if available; falls back to a hard-coded pool otherwise.
    """
    topics = topics or DEFAULT_TOPICS
    count  = max(5, min(20, count))

    # Seed the prompt with the candidate's unique ID so each candidate
    # gets a different question set even for the same topics.
    prompt = _build_generation_prompt(candidate_id, language, topics, count)
    raw    = ask_qwen(prompt, temperature=0.8)

    if raw:
        questions = _parse_questions(raw, count)
        if len(questions) >= max(1, count // 2):
            return questions

    # Qwen failed or returned too few questions — use fallback
    return _fallback_questions(candidate_id, language, topics, count)


# ──────────────────────────────────────────────────────────────
# Answer evaluation
# ──────────────────────────────────────────────────────────────

def _build_eval_prompt(question: str, answer: str, language: str, max_score: int) -> str:
    lang_ctx = f"The candidate's primary language is {language}. " if language else ""
    return f"""You are a strict but fair technical interviewer evaluating a candidate's written answer.

{lang_ctx}Question (worth {max_score} marks):
{question}

Candidate's Answer:
{answer if answer.strip() else "(No answer provided)"}

Evaluate the answer and return ONLY a JSON object with exactly these keys:
- "score": integer 0 to {max_score} (be strict: 0=wrong/blank, {max_score//2}=partial, {max_score}=complete+correct)
- "max_score": {max_score}
- "correct": true if score >= {max_score * 6 // 10}, else false
- "feedback": 1-2 sentences explaining what was right/wrong and what was missing

Return ONLY the JSON. No text before {{ or after }}.
"""


def evaluate_answer(
    question: str,
    answer: str,
    language: str = "",
    max_score: int = TOPIC_MAX_SCORE,
) -> dict:
    """
    Ask Qwen to score a candidate's text answer.
    Returns { score, max_score, correct, feedback }.
    """
    if not answer or not answer.strip():
        return {
            "score":     0,
            "max_score": max_score,
            "correct":   False,
            "feedback":  "No answer was provided.",
        }

    prompt = _build_eval_prompt(question, answer, language, max_score)
    raw    = ask_qwen(prompt, temperature=0.1)   # low temp for consistent scoring

    # Extract JSON object from response
    text = raw.strip()
    start = text.find("{")
    end   = text.rfind("}")
    if start != -1 and end != -1:
        try:
            obj = json.loads(text[start:end + 1])
            score = max(0, min(max_score, int(obj.get("score", 0))))
            return {
                "score":     score,
                "max_score": max_score,
                "correct":   bool(obj.get("correct", score >= max_score * 0.6)),
                "feedback":  str(obj.get("feedback", "")).strip() or "Evaluation complete.",
            }
        except (json.JSONDecodeError, ValueError, TypeError):
            pass

    # Fallback: keyword-based rough scoring
    answer_lower = answer.lower()
    relevant_words = len(set(answer_lower.split())) 
    rough = min(max_score, max(1, relevant_words // 5)) if answer.strip() else 0
    return {
        "score":     rough,
        "max_score": max_score,
        "correct":   rough >= max_score * 0.6,
        "feedback":  "Automated evaluation could not fully assess this answer. Manual review recommended.",
    }
