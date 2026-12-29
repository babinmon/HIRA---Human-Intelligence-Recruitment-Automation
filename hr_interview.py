"""
hr_interview.py
---------------
Qwen-powered HR interview engine.

Generates randomized, candidate-unique HR questions spanning:
  - Logical Thinking  (puzzles, analytical scenarios)
  - Behavioral        (STAR-method situational/behavioural)
  - Self-Introduction (tell me about yourself, strengths, motivation)
  - Situational       (how would you handle X scenario)

Each candidate receives a DIFFERENT mix; question patterns rotate so
no two interview sets look the same.

Public API
----------
generate_hr_questions(candidate_id, role, experience, count) -> list[dict]
evaluate_hr_answer(question, answer, question_type) -> dict
"""
from __future__ import annotations

import json
import os
import random
import re
import requests
from dotenv import load_dotenv

load_dotenv()

OLLAMA_URL    = os.getenv("OLLAMA_URL",   "http://localhost:11434/api/generate")
MODEL_NAME    = os.getenv("OLLAMA_MODEL", "qwen2.5:7b")
CHUNK_TIMEOUT = 90   # seconds

# ── Question type catalogue ───────────────────────────────────
QUESTION_TYPES = {
    "logical":       "Logical Thinking",
    "behavioral":    "Behavioral",
    "introduction":  "Self-Introduction",
    "situational":   "Situational",
}

MAX_SCORE = 10  # each question is out of 10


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

# Distribution patterns — these ROTATE so each candidate gets a different mix.
# Each tuple: (logical_count, behavioral_count, intro_count, situational_count)
_TYPE_DISTRIBUTIONS = [
    # Pattern A
    (2, 4, 2, 2),
    # Pattern B
    (3, 3, 1, 3),
    # Pattern C
    (2, 3, 3, 2),
    # Pattern D
    (1, 5, 2, 2),
    # Pattern E
    (3, 2, 2, 3),
    # Pattern F
    (2, 4, 1, 3),
    # Pattern G
    (1, 3, 3, 3),
]


def _pick_distribution(candidate_id: str, count: int) -> dict[str, int]:
    """Choose a question-type distribution seeded by candidate_id."""
    rng = random.Random(candidate_id + "hr_dist")
    dist_tuple = rng.choice(_TYPE_DISTRIBUTIONS)
    logical_n, behavioral_n, intro_n, situational_n = dist_tuple
    total = sum(dist_tuple)

    # Scale to requested count proportionally
    scale = count / total
    logical_n     = max(1, round(logical_n     * scale))
    behavioral_n  = max(1, round(behavioral_n  * scale))
    intro_n       = max(1, round(intro_n       * scale))
    situational_n = count - logical_n - behavioral_n - intro_n
    situational_n = max(1, situational_n)

    # Adjust to exactly `count`
    diff = count - (logical_n + behavioral_n + intro_n + situational_n)
    behavioral_n += diff  # absorb rounding in the biggest bucket

    return {
        "logical":      logical_n,
        "behavioral":   behavioral_n,
        "introduction": intro_n,
        "situational":  situational_n,
    }


def _build_generation_prompt(
    candidate_id: str,
    role: str,
    experience: str,
    count: int,
    distribution: dict[str, int],
) -> str:
    role_ctx       = role       or "the applied position"
    experience_ctx = experience or "general"

    dist_lines = "\n".join(
        f"  - {QUESTION_TYPES[k]}: exactly {v} question(s)"
        for k, v in distribution.items()
        if v > 0
    )

    return f"""You are an experienced HR interviewer generating a personalised interview question set.

Candidate seed (use for uniqueness): {candidate_id}
Role applying for: {role_ctx}
Experience level: {experience_ctx}

Generate exactly {count} HR interview questions with the following type distribution:
{dist_lines}

CRITICAL RULES:
1. Each question must be UNIQUE — never repeat a question or close paraphrase.
2. Vary phrasing and scenario context heavily (no two questions of the same type should look similar).
3. Logical questions: real puzzles, scenario-based reasoning, number/pattern problems, or analytical thinking challenges.
4. Behavioral questions: use STAR (Situation-Task-Action-Result) style — "Tell me about a time when…", "Describe a situation where…", "Give me an example of…".
5. Self-Introduction questions: go BEYOND "tell me about yourself" — include questions about motivations, values, achievements, career goals, unique strengths, etc.
6. Situational questions: hypothetical scenarios — "What would you do if…", "How would you handle…", "Imagine you are…".
7. Tailor questions to be relevant to the role and experience level.
8. Return ONLY a valid JSON array. No text before [ or after ].
9. Each object must have exactly these keys:
   - "id": integer (1-based)
   - "type": one of "logical" | "behavioral" | "introduction" | "situational"
   - "category": the full display name (e.g. "Logical Thinking")
   - "question": the question text (1-3 sentences, clear and engaging)
   - "hint": a brief coaching tip for what a strong answer looks like (1 sentence)
   - "max_score": always {MAX_SCORE}

Example element:
{{
  "id": 1,
  "type": "behavioral",
  "category": "Behavioral",
  "question": "Tell me about a time you had to deliver critical feedback to a colleague. How did you approach the conversation and what was the outcome?",
  "hint": "Use the STAR method: describe the situation, what you needed to do, how you delivered the feedback diplomatically, and the result.",
  "max_score": {MAX_SCORE}
}}

Return exactly {count} objects. Return ONLY the JSON array, starting with [ and ending with ].
"""


def _parse_questions(raw: str, count: int) -> list[dict]:
    """Extract and validate the JSON array from Qwen's response."""
    text = raw.strip()

    # Strip markdown fences (handles ```json, ```JSON, ``` etc.)
    if text.startswith("```"):
        first_nl = text.find("\n")
        text = text[first_nl + 1:] if first_nl != -1 else text[3:]
    if text.endswith("```"):
        text = text[:-3]
    text = text.strip()

    # Locate the outermost JSON array using bracket-depth tracking
    start = text.find("[")
    if start == -1:
        return []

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
        # Truncated — recover up to last complete object
        open_depth = 0
        in_string = False
        escape_next = False
        last_complete_obj_end = start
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
                    last_complete_obj_end = idx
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
    seen: set[str] = set()
    for i, item in enumerate(items, start=1):
        if not isinstance(item, dict):
            continue
        q_text = str(item.get("question", "")).strip()
        if not q_text or q_text.lower() in seen:
            continue
        seen.add(q_text.lower())
        q_type = str(item.get("type", "behavioral")).strip().lower()
        if q_type not in QUESTION_TYPES:
            q_type = "behavioral"
        validated.append({
            "id":        i,
            "type":      q_type,
            "category":  QUESTION_TYPES.get(q_type, "Behavioral"),
            "question":  q_text,
            "hint":      str(item.get("hint", "")).strip(),
            "max_score": int(item.get("max_score", MAX_SCORE)),
        })

    return validated[:count]


# ── Fallback pool (used when Qwen is unavailable) ────────────

_FALLBACK_POOL = {
    "logical": [
        {"question": "You have two ropes, each takes 60 minutes to burn completely (but unevenly). How do you measure exactly 45 minutes?", "hint": "Think about lighting both ends of one rope simultaneously."},
        {"question": "There are 3 boxes — one has apples, one has oranges, and one has both. All labels are wrong. You can pick one fruit from one box. How do you correctly label all three?", "hint": "Start with the 'Mixed' box — since all labels are wrong, it must be either apples or oranges only."},
        {"question": "A team completes a project in 12 days. After 4 days, 3 members leave and the rest finish in 10 more days. How many people were originally in the team?", "hint": "Set up a work equation: total work done = people × days. Solve for original team size."},
        {"question": "You have 8 identical-looking balls; one is slightly heavier. Using a balance scale only twice, how do you find the heavier ball?", "hint": "Divide into groups of 3, 3, and 2 and compare strategically."},
        {"question": "In a company, every employee knows exactly 2 others. Is it possible for there to be exactly one group where everyone knows everyone else (a clique)? Explain your reasoning.", "hint": "Think about graph theory — degree constraints and clique formation."},
        {"question": "You have a 3-litre and a 5-litre jug. How do you measure exactly 4 litres of water?", "hint": "Fill the 5-litre, pour into 3-litre, empty 3-litre, transfer remainder, then top up."},
        {"question": "A bat and a ball cost $1.10 in total. The bat costs $1.00 more than the ball. How much does the ball cost? Explain why the intuitive answer is wrong.", "hint": "Set up the algebraic equation: bat + ball = 1.10 and bat = ball + 1.00."},
        {"question": "If you're in a dark room with 24 black socks and 30 brown socks, how many socks must you grab to guarantee a matching pair?", "hint": "Pigeonhole principle: you only have 2 colours."},
    ],
    "behavioral": [
        {"question": "Tell me about a time you had to manage a difficult conflict between two colleagues. What did you do, and what was the outcome?", "hint": "Use the STAR method — focus on your mediation steps and the lasting resolution."},
        {"question": "Describe a situation where you had to meet an extremely tight deadline. How did you prioritise your work and what was the result?", "hint": "Quantify the deadline pressure and highlight your decision-making under pressure."},
        {"question": "Give me an example of when you received critical feedback that was hard to hear. How did you respond and what did you change?", "hint": "Show self-awareness and a growth mindset — what concrete change did you make?"},
        {"question": "Tell me about a project where things didn't go as planned. What went wrong, how did you respond, and what did you learn?", "hint": "Demonstrate accountability and your ability to pivot and learn from setbacks."},
        {"question": "Describe a time you had to persuade someone who was initially resistant to your idea. What approach did you take?", "hint": "Focus on your communication strategy — listening, data, empathy, and follow-through."},
        {"question": "Tell me about a time you went above and beyond your job description to help a team or a client succeed.", "hint": "Be specific about the extra effort and what motivated you to take it."},
        {"question": "Describe a moment when you identified a problem before it became a crisis. What proactive steps did you take?", "hint": "Highlight your observational skills and initiative."},
        {"question": "Tell me about a time when you had to work with someone whose style was very different from yours. How did you adapt?", "hint": "Emphasise flexibility, empathy, and finding common ground."},
        {"question": "Give an example of a time you had to make a decision without having all the information you needed. What did you do?", "hint": "Show structured thinking — how you assessed risk and made a sound judgement call."},
        {"question": "Describe a situation where you successfully led a team through a period of significant change or uncertainty.", "hint": "Focus on communication, trust-building, and keeping the team aligned."},
    ],
    "introduction": [
        {"question": "Walk me through your career journey — what key experiences shaped who you are as a professional today?", "hint": "Craft a narrative arc: early experiences → key turning points → where you are now."},
        {"question": "What is the one professional achievement you are most proud of, and why does it matter to you personally?", "hint": "Be specific and authentic — connect it to your values or growth."},
        {"question": "How do colleagues typically describe your working style, and would you agree with that description?", "hint": "Show self-awareness by comparing your self-perception with external feedback."},
        {"question": "What motivates you to do your best work, and how do you maintain that motivation during challenging phases?", "hint": "Be honest and specific — intrinsic vs extrinsic motivation reveals a lot."},
        {"question": "If you had to name one professional skill you've worked hardest to develop, what would it be and how did you build it?", "hint": "Demonstrates self-awareness and commitment to growth."},
        {"question": "What unique value would you bring to this team that another candidate might not offer?", "hint": "Highlight a genuine differentiator — skill, perspective, or experience."},
        {"question": "Describe your ideal working environment and what helps you perform at your best.", "hint": "Be honest — interviewers appreciate candidates who know themselves."},
        {"question": "Where do you see yourself professionally in 3 to 5 years, and how does this role fit into that vision?", "hint": "Show ambition balanced with relevance to the role and company."},
    ],
    "situational": [
        {"question": "Imagine you discover that a teammate has been sharing inaccurate information with clients. How would you handle this situation?", "hint": "Balance loyalty to your colleague with responsibility to clients and integrity."},
        {"question": "You're given a high-priority project but realise mid-way that the original approach won't work. What do you do?", "hint": "Show agility — how you communicate, pivot, and get stakeholder buy-in quickly."},
        {"question": "How would you handle a situation where your manager's instruction conflicts with what you believe is ethically right?", "hint": "Demonstrate your values while showing professionalism and good judgement."},
        {"question": "Imagine you are leading a project and two senior team members disagree on the approach, creating tension. How do you resolve it?", "hint": "Focus on facilitating structured discussion rather than picking sides."},
        {"question": "If you joined a new team and noticed low morale and disengagement, what steps would you take — even without a leadership title?", "hint": "Show initiative, empathy, and influence without authority."},
        {"question": "You have three equally important tasks due at the same time and limited bandwidth. How do you decide what to tackle first?", "hint": "Describe a prioritisation framework — impact vs effort, stakeholder urgency, etc."},
        {"question": "A client is unhappy with a deliverable and is escalating the issue aggressively. How do you handle the conversation?", "hint": "Show de-escalation, active listening, accountability, and solution focus."},
        {"question": "Imagine you are onboarding at a new job and notice a significant process inefficiency. How would you approach suggesting improvements as a newcomer?", "hint": "Balance respect for existing processes with constructive initiative."},
    ],
}


def _fallback_questions(
    candidate_id: str,
    distribution: dict[str, int],
) -> list[dict]:
    """Hard-coded fallback when Qwen is unavailable."""
    rng = random.Random(candidate_id + "hr_fallback")
    result: list[dict] = []
    global_id = 1

    for q_type, count in distribution.items():
        pool = _FALLBACK_POOL.get(q_type, [])
        available = list(pool)
        rng.shuffle(available)
        selected = (available * (count // len(available) + 1))[:count] if pool else []
        for item in selected:
            result.append({
                "id":        global_id,
                "type":      q_type,
                "category":  QUESTION_TYPES.get(q_type, q_type.title()),
                "question":  item["question"],
                "hint":      item.get("hint", ""),
                "max_score": MAX_SCORE,
            })
            global_id += 1

    # Shuffle the final list so question types are interleaved
    rng.shuffle(result)
    # Re-assign IDs after shuffle
    for i, q in enumerate(result, start=1):
        q["id"] = i
    return result


def generate_hr_questions(
    candidate_id: str,
    role: str = "",
    experience: str = "",
    count: int = 8,
) -> list[dict]:
    """
    Generate a unique set of HR interview questions for this candidate.
    Returns list of { id, type, category, question, hint, max_score }.
    Uses Qwen if available; falls back to a hard-coded pool otherwise.
    """
    count = max(4, min(15, count))
    distribution = _pick_distribution(candidate_id, count)

    prompt = _build_generation_prompt(candidate_id, role, experience, count, distribution)
    raw    = ask_qwen(prompt, temperature=0.85)  # higher temp for more creative questions

    if raw:
        questions = _parse_questions(raw, count)
        if len(questions) >= max(2, count // 2):
            return questions

    # Qwen failed or returned too few — use fallback
    return _fallback_questions(candidate_id, distribution)


# ──────────────────────────────────────────────────────────────
# Answer evaluation
# ──────────────────────────────────────────────────────────────

_TYPE_RUBRICS = {
    "logical": (
        "Evaluate the logic and reasoning: is the answer correct? Does the candidate "
        "explain their thought process clearly? Did they arrive at the right answer through "
        "systematic reasoning (not just guessing)?"
    ),
    "behavioral": (
        "Evaluate using the STAR framework: did the candidate describe a specific Situation, "
        "Task they faced, Actions they took, and the Result? Score higher for concrete examples, "
        "self-reflection, and demonstrated competency rather than vague generalities."
    ),
    "introduction": (
        "Evaluate clarity, authenticity, and relevance. Did the candidate present a coherent "
        "professional narrative? Did they highlight genuine strengths and motivations? "
        "Was the answer concise yet substantive?"
    ),
    "situational": (
        "Evaluate the candidate's decision-making process. Did they identify the core challenge? "
        "Did they propose a structured, ethical, and practical approach? "
        "Did they consider stakeholders and potential risks?"
    ),
}


def _build_eval_prompt(
    question: str,
    answer: str,
    question_type: str,
    max_score: int,
) -> str:
    rubric = _TYPE_RUBRICS.get(question_type, _TYPE_RUBRICS["behavioral"])
    return f"""You are an experienced HR interviewer evaluating a candidate's spoken/written answer.

Question Type: {QUESTION_TYPES.get(question_type, 'Behavioral')}
Question: {question}

Candidate's Answer:
{answer.strip() if answer.strip() else "(No answer provided)"}

Evaluation Rubric:
{rubric}

Score this answer out of {max_score} points. Be strict but fair.
Scoring guide: 0 = no answer/completely irrelevant, {max_score//3} = minimal effort/very vague, 
{max_score//2} = partial — some relevant content but missing key elements, 
{max_score * 7 // 10} = good — covers main points well, 
{max_score} = excellent — thorough, specific, compelling answer.

Return ONLY a JSON object with exactly these keys:
- "score": integer 0 to {max_score}
- "max_score": {max_score}
- "correct": true if score >= {max_score * 6 // 10}, else false
- "feedback": 2-3 sentences explaining what was strong, what was weak, and one actionable improvement tip
- "competencies": list of 1-3 strings naming HR competencies demonstrated (e.g. "Communication", "Leadership", "Problem Solving")

Return ONLY the JSON. No text before {{ or after }}.
"""


def evaluate_hr_answer(
    question: str,
    answer: str,
    question_type: str = "behavioral",
    max_score: int = MAX_SCORE,
) -> dict:
    """
    Ask Qwen to score a candidate's HR answer.
    Returns { score, max_score, correct, feedback, competencies }.
    """
    if not answer or not answer.strip():
        return {
            "score":        0,
            "max_score":    max_score,
            "correct":      False,
            "feedback":     "No answer was provided.",
            "competencies": [],
        }

    prompt = _build_eval_prompt(question, answer, question_type, max_score)
    raw    = ask_qwen(prompt, temperature=0.1)   # low temp for consistent scoring

    text  = raw.strip()
    start = text.find("{")
    end   = text.rfind("}")
    if start != -1 and end != -1:
        try:
            obj   = json.loads(text[start:end + 1])
            score = max(0, min(max_score, int(obj.get("score", 0))))
            return {
                "score":        score,
                "max_score":    max_score,
                "correct":      bool(obj.get("correct", score >= max_score * 0.6)),
                "feedback":     str(obj.get("feedback", "")).strip() or "Evaluation complete.",
                "competencies": list(obj.get("competencies", [])),
            }
        except (json.JSONDecodeError, ValueError, TypeError):
            pass

    # Rough fallback scoring
    words = len(answer.split())
    rough = min(max_score, max(1, words // 15)) if answer.strip() else 0
    return {
        "score":        rough,
        "max_score":    max_score,
        "correct":      rough >= max_score * 0.6,
        "feedback":     "Automated evaluation could not fully assess this answer. Manual review recommended.",
        "competencies": [],
    }
