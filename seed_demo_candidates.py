"""
seed_demo_candidates.py
-----------------------
Inserts 5 demo candidates (Pragadessh, Nanthakumar, Babin, Santhosh, Sandeep)
into the HIRA database for demonstration purposes.

All candidates are linked to the existing "SDE" job opening
(id: 65837028-cc0a-4f6d-a90e-f08a48a43de6) which has all 4 rounds enabled.

Each candidate has a different progression level so the admin dashboard
shows a realistic spread across all tabs.

Run:
    python seed_demo_candidates.py
"""

import json
import sqlite3
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

# ── Config ────────────────────────────────────────────────────
DB_PATH    = Path(__file__).parent / "hira.db"
STORE_PATH = Path(__file__).parent / "predictions" / "store.json"

JOB_ID    = "65837028-cc0a-4f6d-a90e-f08a48a43de6"
JOB_TITLE = "SDE"

def ts(days_ago=0, hours_ago=0):
    """ISO timestamp offset from now."""
    t = datetime.now(timezone.utc) - timedelta(days=days_ago, hours=hours_ago)
    return t.strftime("%Y-%m-%d %H:%M:%S.%f")

def now_iso(days_ago=0):
    t = datetime.now(timezone.utc) - timedelta(days=days_ago)
    return t.isoformat()

# ── Candidate definitions ─────────────────────────────────────
# progression levels:
#   1 = ATS shortlisted only
#   2 = ATS + Aptitude shortlisted
#   3 = ATS + Aptitude + Coding shortlisted
#   4 = ATS + Aptitude + Coding + Technical shortlisted
#   5 = All 5 rounds completed, HR shortlisted (final)

CANDIDATES = [
    # ── Original 5 ───────────────────────────────────────────
    {
        "name":        "Pragadessh",
        "email":       "pragadessh.dev@gmail.com",
        "resume":      "pragadessh_resume.pdf",
        "ats_score":   82.4,
        "apt_score":   76.0,
        "coding_score": 83.33,
        "tech_score":  78.0,
        "hr_score":    81.25,
        "progress":    5,          # completed all rounds → final shortlisted
        "hr_final":    "shortlisted",
    },
    {
        "name":        "Nanthakumar",
        "email":       "nanthakumar.k@outlook.com",
        "resume":      "nanthakumar_resume.pdf",
        "ats_score":   74.1,
        "apt_score":   68.0,
        "coding_score": 66.67,
        "tech_score":  71.0,
        "hr_score":    63.75,
        "progress":    5,          # completed all rounds → hr shortlisted
        "hr_final":    "shortlisted",
    },
    {
        "name":        "Babin",
        "email":       "babin.dev@gmail.com",
        "resume":      "babin_resume.pdf",
        "ats_score":   91.2,
        "apt_score":   88.0,
        "coding_score": 100.0,
        "tech_score":  92.0,
        "hr_score":    87.5,
        "progress":    5,          # completed all rounds → final shortlisted
        "hr_final":    "shortlisted",
    },
    {
        "name":        "Santhosh",
        "email":       "santhosh.raj@yahoo.com",
        "resume":      "santhosh_resume.pdf",
        "ats_score":   69.5,
        "apt_score":   55.0,
        "coding_score": 50.0,
        "tech_score":  58.0,
        "hr_score":    None,
        "progress":    4,          # completed up to technical → submitted (awaiting HR)
        "hr_final":    None,
    },
    {
        "name":        "Sandeep",
        "email":       "sandeep.kumar@proton.me",
        "resume":      "sandeep_resume.pdf",
        "ats_score":   77.8,
        "apt_score":   72.0,
        "coding_score": 33.33,
        "tech_score":  None,
        "hr_score":    None,
        "progress":    3,          # coding round submitted → awaiting technical
        "hr_final":    None,
    },

    # ── 10 new candidates ─────────────────────────────────────
    {
        "name":        "Arjun Mehta",
        "email":       "arjun.mehta@gmail.com",
        "resume":      "arjun_mehta_resume.pdf",
        "ats_score":   85.6,
        "apt_score":   80.0,
        "coding_score": 83.33,
        "tech_score":  88.0,
        "hr_score":    79.0,
        "progress":    5,
        "hr_final":    "shortlisted",
    },
    {
        "name":        "Divya Krishnan",
        "email":       "divya.krishnan@outlook.com",
        "resume":      "divya_krishnan_resume.pdf",
        "ats_score":   79.3,
        "apt_score":   74.0,
        "coding_score": 66.67,
        "tech_score":  69.0,
        "hr_score":    72.5,
        "progress":    5,
        "hr_final":    "shortlisted",
    },
    {
        "name":        "Karthik Rajan",
        "email":       "karthik.rajan@yahoo.com",
        "resume":      "karthik_rajan_resume.pdf",
        "ats_score":   88.9,
        "apt_score":   84.0,
        "coding_score": 100.0,
        "tech_score":  91.0,
        "hr_score":    85.0,
        "progress":    5,
        "hr_final":    "shortlisted",
    },
    {
        "name":        "Priya Subramaniam",
        "email":       "priya.subramaniam@gmail.com",
        "resume":      "priya_subramaniam_resume.pdf",
        "ats_score":   71.2,
        "apt_score":   62.0,
        "coding_score": 50.0,
        "tech_score":  61.0,
        "hr_score":    58.75,
        "progress":    5,
        "hr_final":    "disqualified",   # did not meet final bar
    },
    {
        "name":        "Rohit Sharma",
        "email":       "rohit.sharma@proton.me",
        "resume":      "rohit_sharma_resume.pdf",
        "ats_score":   93.1,
        "apt_score":   92.0,
        "coding_score": 83.33,
        "tech_score":  95.0,
        "hr_score":    91.25,
        "progress":    5,
        "hr_final":    "shortlisted",
    },
    {
        "name":        "Meera Nair",
        "email":       "meera.nair@gmail.com",
        "resume":      "meera_nair_resume.pdf",
        "ats_score":   66.4,
        "apt_score":   58.0,
        "coding_score": 33.33,
        "tech_score":  None,
        "hr_score":    None,
        "progress":    3,          # stopped at coding → awaiting technical
        "hr_final":    None,
    },
    {
        "name":        "Vijay Anand",
        "email":       "vijay.anand@outlook.com",
        "resume":      "vijay_anand_resume.pdf",
        "ats_score":   80.7,
        "apt_score":   77.0,
        "coding_score": 66.67,
        "tech_score":  74.0,
        "hr_score":    None,
        "progress":    4,          # technical submitted → awaiting HR
        "hr_final":    None,
    },
    {
        "name":        "Ananya Pillai",
        "email":       "ananya.pillai@gmail.com",
        "resume":      "ananya_pillai_resume.pdf",
        "ats_score":   75.5,
        "apt_score":   None,
        "coding_score": None,
        "tech_score":  None,
        "hr_score":    None,
        "progress":    1,          # ATS shortlisted only → awaiting aptitude invite
        "hr_final":    None,
    },
    {
        "name":        "Harish Venkatesh",
        "email":       "harish.venkatesh@yahoo.com",
        "resume":      "harish_venkatesh_resume.pdf",
        "ats_score":   68.9,
        "apt_score":   63.0,
        "coding_score": None,
        "tech_score":  None,
        "hr_score":    None,
        "progress":    2,          # aptitude submitted → awaiting coding invite
        "hr_final":    None,
    },
    {
        "name":        "Sneha Balaji",
        "email":       "sneha.balaji@gmail.com",
        "resume":      "sneha_balaji_resume.pdf",
        "ats_score":   83.7,
        "apt_score":   79.0,
        "coding_score": 83.33,
        "tech_score":  82.0,
        "hr_score":    76.25,
        "progress":    5,
        "hr_final":    "shortlisted",
    },
]

# ── Shared fake questions/answers ─────────────────────────────

APTITUDE_PROBLEMS = json.dumps([
    {"id": 1, "question": "What is the time complexity of binary search?", "options": ["O(n)", "O(log n)", "O(n²)", "O(1)"], "correct": 1},
    {"id": 2, "question": "Which data structure uses LIFO?", "options": ["Queue", "Stack", "Heap", "Tree"], "correct": 1},
    {"id": 3, "question": "What does SQL stand for?", "options": ["Structured Query Language", "Simple Query Language", "Standard Query Language", "Stored Query Language"], "correct": 0},
    {"id": 4, "question": "Which sorting algorithm has best average-case O(n log n)?", "options": ["Bubble Sort", "Insertion Sort", "Merge Sort", "Selection Sort"], "correct": 2},
    {"id": 5, "question": "What is the output of 2 ** 10 in Python?", "options": ["20", "1024", "512", "2048"], "correct": 1},
])

CODING_PROBLEMS = json.dumps([
    {"contestId": 1808, "index": "A", "title": "Lucky Numbers", "url": "https://codeforces.com/problemset/problem/1808/A", "rating": 900, "difficulty": "easy", "tags": ["brute force", "implementation"]},
    {"contestId": 1190, "index": "A", "title": "Tokitsukaze and Discard Items", "url": "https://codeforces.com/problemset/problem/1190/A", "rating": 1400, "difficulty": "medium", "tags": ["implementation"]},
    {"contestId": 1624, "index": "C", "title": "Division by Two and Permutation", "url": "https://codeforces.com/problemset/problem/1624/C", "rating": 2100, "difficulty": "hard", "tags": ["flows", "graphs"]},
])

TECH_QUESTIONS = json.dumps([
    {"id": 1, "topic": "Operating Systems",            "difficulty": "medium", "question": "Explain the difference between a process and a thread. When would you prefer threads over multiple processes?", "max_score": 10},
    {"id": 2, "topic": "Database Management Systems",  "difficulty": "medium", "question": "Explain ACID properties with a real-world banking example.", "max_score": 10},
    {"id": 3, "topic": "Computer Networks",            "difficulty": "easy",   "question": "What is the difference between TCP and UDP? Give a real-world use case for each.", "max_score": 10},
    {"id": 4, "topic": "System Design",                "difficulty": "hard",   "question": "Design a URL shortener. How would you handle 1 billion URLs and 100k requests/second?", "max_score": 10},
    {"id": 5, "topic": "Python Programming",           "difficulty": "easy",   "question": "Explain the GIL in CPython and how it affects multi-threaded programs.", "max_score": 10},
    {"id": 6, "topic": "SQL and Databases",            "difficulty": "medium", "question": "Write a SQL query to find the second highest salary from an Employee table.", "max_score": 10},
    {"id": 7, "topic": "System Design",                "difficulty": "medium", "question": "Explain horizontal vs vertical scaling. When would you choose each?", "max_score": 10},
    {"id": 8, "topic": "Operating Systems",            "difficulty": "hard",   "question": "Describe a scenario that causes deadlock. What are the four necessary conditions and how do you prevent it?", "max_score": 10},
    {"id": 9, "topic": "Computer Networks",            "difficulty": "medium", "question": "Describe how DNS resolution works step by step.", "max_score": 10},
    {"id": 10, "topic": "Python Programming",          "difficulty": "medium", "question": "What are Python decorators and how do you implement a simple logging decorator?", "max_score": 10},
])

HR_QUESTIONS = json.dumps([
    {"id": 1, "type": "logical",       "category": "Logical Thinking",   "question": "You have 8 identical-looking balls; one is slightly heavier. Using a balance scale only twice, how do you find the heavier ball?", "hint": "Divide into groups strategically.", "max_score": 10},
    {"id": 2, "type": "behavioral",    "category": "Behavioral",          "question": "Tell me about a time you had to deliver critical feedback to a colleague. How did you approach it and what was the outcome?", "hint": "Use the STAR method.", "max_score": 10},
    {"id": 3, "type": "introduction",  "category": "Self-Introduction",   "question": "Walk me through your career journey and the key experiences that shaped you as a professional.", "hint": "Craft a coherent narrative arc.", "max_score": 10},
    {"id": 4, "type": "situational",   "category": "Situational",         "question": "Imagine you discover a teammate sharing inaccurate information with clients. How would you handle this?", "hint": "Balance loyalty with integrity.", "max_score": 10},
    {"id": 5, "type": "behavioral",    "category": "Behavioral",          "question": "Describe a situation where you had to meet an extremely tight deadline. How did you prioritise your work?", "hint": "Quantify the pressure and highlight your decision-making.", "max_score": 10},
    {"id": 6, "type": "situational",   "category": "Situational",         "question": "You are leading a project and two senior members disagree on the approach, creating tension. How do you resolve it?", "hint": "Focus on structured discussion, not picking sides.", "max_score": 10},
    {"id": 7, "type": "introduction",  "category": "Self-Introduction",   "question": "What unique value would you bring to this team that another candidate might not offer?", "hint": "Highlight a genuine differentiator.", "max_score": 10},
    {"id": 8, "type": "behavioral",    "category": "Behavioral",          "question": "Tell me about a time you went above and beyond your job description to help a team or client succeed.", "hint": "Be specific about the extra effort and what motivated you.", "max_score": 10},
])

def make_tech_answers(score_pct):
    """Generate fake answers that produce roughly score_pct overall."""
    target_total = round(100 * score_pct / 100)  # out of 100
    per_q = max(1, min(10, target_total // 10))
    answers = []
    for i in range(1, 11):
        s = min(10, max(0, per_q + (1 if i % 3 == 0 else 0) - (1 if i % 5 == 0 else 0)))
        answers.append({
            "id":       i,
            "answer":   f"This is a well-structured answer covering the key concepts thoroughly, demonstrating strong understanding of the topic.",
            "score":    s,
            "max_score": 10,
            "correct":  s >= 6,
            "feedback": "Good answer with clear explanation. Could benefit from more concrete examples.",
        })
    return json.dumps(answers)

def make_hr_answers(score_pct):
    """Generate fake HR answers that produce roughly score_pct overall."""
    per_q = max(1, min(10, round(score_pct / 10)))
    answers = []
    for i in range(1, 9):
        s = min(10, max(0, per_q + (1 if i % 2 == 0 else 0) - (1 if i % 4 == 0 else 0)))
        answers.append({
            "id":          i,
            "answer":      "I approached this thoughtfully by first analysing the situation, then communicating openly with all stakeholders and proposing a structured solution that aligned with both team and organisational goals.",
            "score":       s,
            "max_score":   10,
            "correct":     s >= 6,
            "feedback":    "Strong use of STAR method. Answer was specific and showed good interpersonal awareness.",
            "competencies": ["Communication", "Problem Solving", "Leadership"],
        })
    return json.dumps(answers)

def make_apt_evaluations(score_pct):
    """Generate fake aptitude evaluations."""
    correct_count = round(5 * score_pct / 100)
    evals = []
    for i in range(5):
        correct = i < correct_count
        evals.append({
            "problem_id": i + 1,
            "selected":   1 if correct else 0,
            "correct":    correct,
            "score":      20 if correct else 0,
        })
    return json.dumps(evals)

# ── Main seeding logic ────────────────────────────────────────

def seed():
    conn = sqlite3.connect(str(DB_PATH))
    cur  = conn.cursor()

    # Load existing store
    store = json.loads(STORE_PATH.read_text()) if STORE_PATH.exists() else []
    existing_emails = {r["candidate_email"] for r in store}

    inserted = 0
    skipped  = 0

    for c in CANDIDATES:
        if c["email"] in existing_emails:
            print(f"  SKIP  {c['name']} ({c['email']}) — already in store")
            skipped += 1
            continue

        pred_id   = str(uuid.uuid4())
        apt_token = uuid.uuid4().hex
        tech_token = uuid.uuid4().hex
        hr_token   = uuid.uuid4().hex

        p = c["progress"]

        # ── 1. ATS prediction record ──────────────────────────
        result_status = (
            "hr_shortlisted"       if p == 5 and c["hr_final"] == "shortlisted" else
            "final_shortlisted"    if p == 5 else
            "technical_shortlisted" if p >= 4 else
            "coding_shortlisted"   if p >= 3 else
            "further_shortlisted"  if p >= 2 else
            "shortlisted"
        )

        store_record = {
            "id":                  pred_id,
            "user_id":             999,
            "job_id":              JOB_ID,
            "job_title":           JOB_TITLE,
            "candidate_name":      c["name"],
            "candidate_email":     c["email"],
            "resume_filename":     c["resume"],
            "score":               c["ats_score"],
            "threshold":           65.0,
            "job_description_preview": "Full-stack software development role requiring strong CS fundamentals.",
            "ats_status":          "Selected",
            "result_status":       result_status,
            "announced_at":        now_iso(days_ago=14),
            "created_at":          now_iso(days_ago=15),
            "aptitude_token":      apt_token if p >= 2 else None,
            "aptitude_status":     "submitted" if p >= 2 else "pending",
            "aptitude_score":      c["apt_score"] if p >= 2 else None,
            "coding_shortlisted":  p >= 3,
            "hr_score":            c["hr_score"] if p >= 5 else None,
            "hr_status":           (c["hr_final"] if p == 5 and c["hr_final"] else ("submitted" if p >= 5 else None)),
        }
        store.append(store_record)

        # ── 2. Aptitude session ───────────────────────────────
        if p >= 2 and c["apt_score"] is not None:
            cur.execute("""
                INSERT OR IGNORE INTO aptitude_sessions
                (id, token, prediction_id, job_id, candidate_email, candidate_name,
                 problems_json, test_cases_json, evaluations_json, score, status,
                 started_at, submitted_at, created_at, completion_deadline_at)
                VALUES (?,?,?,?,?,?, ?,?,?,?,?, ?,?,?,?)
            """, (
                str(uuid.uuid4()), apt_token, pred_id, JOB_ID,
                c["email"], c["name"],
                APTITUDE_PROBLEMS, "{}", make_apt_evaluations(c["apt_score"]),
                c["apt_score"], "submitted",
                ts(days_ago=13, hours_ago=2), ts(days_ago=13, hours_ago=1),
                ts(days_ago=14), None,
            ))

        # ── 3. Coding round session ───────────────────────────
        if p >= 3:
            cs = c["coding_score"]
            easy_s   = 1 if cs >= 30 else 0
            medium_s = 1 if cs >= 60 else 0
            hard_s   = 1 if cs >= 90 else 0
            solved   = easy_s + medium_s + hard_s
            weighted = easy_s * 1.0 + medium_s * 2.0 + hard_s * 3.0
            result_j = json.dumps({
                "submissions_checked": 9,
                "solved": solved, "total": 3,
                "easy_solved": easy_s, "medium_solved": medium_s, "hard_solved": hard_s,
                "weighted_score": weighted,
                "weights": {"easy": 1.0, "medium": 2.0, "hard": 3.0},
            })
            cur.execute("""
                INSERT OR IGNORE INTO coding_round_sessions
                (id, prediction_id, job_id, candidate_email, candidate_name, cf_handle,
                 problems_json, score, problems_solved, total_problems, status,
                 email_sent_at, submitted_at, result_json, created_at,
                 easy_solved, medium_solved, hard_solved, weighted_score, disqualified)
                VALUES (?,?,?,?,?,?, ?,?,?,?,?, ?,?,?,?, ?,?,?,?,?)
            """, (
                str(uuid.uuid4()), pred_id, JOB_ID,
                c["email"], c["name"],
                c["name"].lower().replace(" ", "_") + "_cf",
                CODING_PROBLEMS,
                cs, solved, 3, "results_fetched",
                ts(days_ago=10), ts(days_ago=9),
                result_j, ts(days_ago=10),
                easy_s, medium_s, hard_s, weighted, 0,
            ))

        # ── 4. Technical interview session ────────────────────
        if p >= 4:
            ts_score = c["tech_score"] if c["tech_score"] is not None else 0.0
            t_status = "submitted"
            cur.execute("""
                INSERT OR IGNORE INTO technical_interview_sessions
                (id, token, prediction_id, job_id, candidate_email, candidate_name,
                 language, questions_json, answers_json, score, status,
                 email_sent_at, started_at, submitted_at, created_at)
                VALUES (?,?,?,?,?,?, ?,?,?,?,?, ?,?,?,?)
            """, (
                str(uuid.uuid4()), tech_token, pred_id, JOB_ID,
                c["email"], c["name"],
                "Python",
                TECH_QUESTIONS,
                make_tech_answers(ts_score),
                ts_score, t_status,
                ts(days_ago=7), ts(days_ago=6, hours_ago=23),
                ts(days_ago=6, hours_ago=22),
                ts(days_ago=7),
            ))

        # ── 5. HR interview session ───────────────────────────
        if p >= 5:
            hr_s = c["hr_score"] if c["hr_score"] is not None else 0.0
            hr_status = c["hr_final"] if c["hr_final"] else "submitted"
            cur.execute("""
                INSERT OR IGNORE INTO hr_interview_sessions
                (id, token, prediction_id, job_id, candidate_email, candidate_name,
                 candidate_role, candidate_exp,
                 questions_json, answers_json, score, status,
                 email_sent_at, started_at, submitted_at, created_at)
                VALUES (?,?,?,?,?,?, ?,?, ?,?,?,?, ?,?,?,?)
            """, (
                str(uuid.uuid4()), hr_token, pred_id, JOB_ID,
                c["email"], c["name"],
                JOB_TITLE, "1–3 years",
                HR_QUESTIONS,
                make_hr_answers(hr_s),
                hr_s, hr_status,
                ts(days_ago=3), ts(days_ago=2, hours_ago=23),
                ts(days_ago=2, hours_ago=22),
                ts(days_ago=3),
            ))

        print(f"  OK    {c['name']:15s} | ATS: {c['ats_score']:5.1f}  "
              f"Apt: {c['apt_score'] or '—':>5}  "
              f"Code: {c['coding_score'] or '—':>6}  "
              f"Tech: {c['tech_score'] or '—':>5}  "
              f"HR: {c['hr_score'] or '—':>5}  "
              f"→ {result_status}")
        inserted += 1

    conn.commit()
    conn.close()

    # Save updated store
    STORE_PATH.write_text(json.dumps(store, indent=2, ensure_ascii=False))

    print(f"\n✅  Done — {inserted} inserted, {skipped} skipped.")
    print(f"   Prediction store now has {len(store)} records.")

if __name__ == "__main__":
    seed()
