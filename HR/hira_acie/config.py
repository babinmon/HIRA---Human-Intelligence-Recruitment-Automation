"""
HIRA ACIE — Central Configuration
All tunable parameters live here.
"""
import os

# ── Paths ──────────────────────────────────────────────────────────────────────
BASE_DIR   = os.path.dirname(os.path.abspath(__file__))
DATA_DIR   = os.path.join(BASE_DIR, "data")
REPORT_DIR = os.path.join(BASE_DIR, "reports")

DATASET_PATH   = r"C:\Users\NanthaKumar\OneDrive\Onedrive\HR\hr_interview_questions_dataset_half.json"
INDEX_PATH     = os.path.join(DATA_DIR, "faiss_index.bin")
METADATA_PATH  = os.path.join(DATA_DIR, "metadata.pkl")

os.makedirs(DATA_DIR,   exist_ok=True)
os.makedirs(REPORT_DIR, exist_ok=True)

# ── Embedding model ────────────────────────────────────────────────────────────
EMBEDDING_MODEL = "all-MiniLM-L6-v2"   # fast, 384-dim, good quality
EMBEDDING_DIM   = 384
INDEX_SAMPLE_SIZE = 50_000             # records to index (keeps index < 200 MB)

# ── RAG retrieval ──────────────────────────────────────────────────────────────
RAG_TOP_K = 5                          # candidates returned per query

# ── Interview flow ─────────────────────────────────────────────────────────────
MIN_QUESTIONS  = 10
MAX_QUESTIONS  = 15

# Competency → dataset category mapping
COMPETENCY_CATEGORY_MAP = {
    "adaptability":          "Adaptability",
    "motivation":            "Motivation",
    "leadership":            "Leadership",
    "company_fit":           "Culture Fit",
    "time_management":       "Work Style",
    "career_goals":          "Career Goals",
    "teamwork":              "Team Collaboration",
    "conflict_resolution":   "Conflict Resolution",
}

# Competency → default question difficulty mapping
DIFFICULTY_MAP = {
    "Easy":   1,
    "Medium": 2,
    "Hard":   3,
}

# ── Scoring thresholds ─────────────────────────────────────────────────────────
SCORE_STRONG_HIRE  = 90
SCORE_HIRE         = 80
SCORE_BORDERLINE   = 65

# ── All scored competencies ────────────────────────────────────────────────────
COMPETENCIES = [
    "communication",
    "confidence",
    "leadership",
    "teamwork",
    "problem_solving",
    "adaptability",
    "decision_making",
    "professionalism",
    "emotional_intelligence",
    "learning_ability",
]

# ── STAR keywords (English) ────────────────────────────────────────────────────
STAR_SITUATION_KW  = ["when", "situation", "context", "background", "at the time", "once", "last year", "project"]
STAR_TASK_KW       = ["my role", "responsible", "needed to", "had to", "was tasked", "goal", "objective"]
STAR_ACTION_KW     = ["i did", "i took", "i decided", "i implemented", "i spoke", "i reached out", "i created", "i resolved", "i built"]
STAR_RESULT_KW     = ["result", "outcome", "achieved", "resolved", "improved", "reduced", "saved", "successfully", "as a result", "in the end"]

# ── LLM (optional — used when OPENAI_API_KEY is set) ──────────────────────────
OPENAI_MODEL       = "gpt-4o-mini"
USE_LLM_SCORING    = False    # set True if OpenAI key available
