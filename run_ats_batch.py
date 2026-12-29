import os
import sys
import traceback
import json
import uuid
from datetime import datetime, timezone

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BASE_DIR)

PREDICTIONS_DIR = os.path.join(BASE_DIR, "predictions")
os.makedirs(PREDICTIONS_DIR, exist_ok=True)
STORE_FILE = os.path.join(PREDICTIONS_DIR, "store.json")

def load_store():
    if not os.path.exists(STORE_FILE):
        return []
    try:
        with open(STORE_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, list) else []
    except Exception:
        return []

def save_store(records):
    with open(STORE_FILE, "w", encoding="utf-8") as f:
        json.dump(records, f, indent=2, ensure_ascii=False)

def append_record(record):
    records = load_store()
    records.insert(0, record)
    save_store(records)

jd_swe = (
    "Senior Software Engineer - Remote. "
    "We are looking for an engineer with 5+ years of Python experience, "
    "deep expertise building REST APIs with Flask/FastAPI, SQL PostgreSQL, "
    "React, and cloud deployments on AWS. Knowledge of microservices, "
    "async architectures, and team leadership is a strong plus. "
    "Requirements: 5+ years Python Flask FastAPI Strong SQL PostgreSQL "
    "React modern frontend AWS EC2 ECS Lambda RDS S3 Microservices Docker "
    "Kubernetes CI/CD infrastructure as code."
)

jd_ai_analyst = (
    "AI Analyst - Full-time. We are seeking an AI Analyst with strong skills "
    "in Python data analysis machine learning SQL and data visualization. "
    "Experience with LLMs NLP transformer models and business intelligence "
    "tools is highly desirable. Requirements: 2+ years experience with Python "
    "for data analysis Strong SQL and database querying Machine learning "
    "scikit-learn XGBoost PyTorch TensorFlow NLP and LLM experience RAG "
    "embeddings fine-tuning Data visualization matplotlib seaborn Tableau "
    "Cloud experience AWS GCP Communication skills report writing."
)

resume_tests = [
    {
        "name": "Jane Doe (TXT)",
        "job_title": "Senior Software Engineer",
        "resume": os.path.join(BASE_DIR, "uploads", "test_resume_5d257d.txt"),
        "jd": jd_swe,
        "threshold": 75.0,
    },
    {
        "name": "Babin - AI Analyst Resume (PDF)",
        "job_title": "AI Analyst",
        "resume": os.path.join(BASE_DIR, "uploads", "Babin_Mon_S_R_-_AI_Analyst_Resume.pdf"),
        "jd": jd_ai_analyst,
        "threshold": 75.0,
    },
    {
        "name": "Babin - General Resume (PDF)",
        "job_title": "Senior Software Engineer",
        "resume": os.path.join(BASE_DIR, "uploads", "BABIN_MON_S_R_-_RESUME.pdf"),
        "jd": jd_swe,
        "threshold": 75.0,
    },
]

print("=" * 70, flush=True)
print("ATS SCORING MODULE - BATCH RUN", flush=True)
print("=" * 70, flush=True)

# === Match test_inference_steps.py import order exactly ===
# [1/6] Load joblib model FIRST (before any embedding/torch import)
print("\n[1/5] Loading joblib model first...", flush=True)
import joblib
model_path = os.path.join(BASE_DIR, "models", "ats_predictor.pkl")
print("    Model exists: %s Size: %.1fMB" % (os.path.exists(model_path), os.path.getsize(model_path)/1024/1024), flush=True)
model = joblib.load(model_path)
print("    OK - features_in: %d" % model.n_features_in_, flush=True)

# [2/6] Preload resume texts
print("\n[2/5] Preloading resume files...", flush=True)
from pypdf import PdfReader
from pathlib import Path

def _load_resume(resume_input):
    path = Path(resume_input)
    if path.exists() and path.suffix.lower() == ".pdf":
        reader = PdfReader(str(path))
        pages = []
        for page in reader.pages:
            t = page.extract_text() or ""
            pages.append(t)
        return "\n".join(pages).strip()
    if path.exists() and path.is_file():
        return path.read_text(encoding="utf-8", errors="ignore")
    return resume_input

resume_texts_cache = {}
for t in resume_tests:
    if os.path.exists(t["resume"]):
        txt = _load_resume(t["resume"])
        resume_texts_cache[t["resume"]] = txt
        print("    OK - %s (%d chars)" % (os.path.basename(t["resume"]), len(txt)), flush=True)
    else:
        print("    MISSING - %s" % t["resume"], flush=True)

# [3/6] Import embedding generator AFTER model load
print("\n[3/5] Importing embedding generator...", flush=True)
from embedding import BGEEmbeddingGenerator, EmbeddingConfig
print("    OK", flush=True)

# [4/6] Create generator
print("\n[4/5] Creating BGE embedding generator (loads model onto device)...", flush=True)
generator = BGEEmbeddingGenerator(EmbeddingConfig(batch_size=16))
print("    OK - generator created (device: %s)" % generator.device, flush=True)

# [5/6] Encode pairs and predict for each resume
import numpy as np
from utils import shortlist

results = []
print("\n[5/5] Running predictions for all resume+JD pairs...", flush=True)
for idx, t in enumerate(resume_tests, 1):
    print("\n" + "-" * 70, flush=True)
    print("TEST #%d: %s" % (idx, t["name"]), flush=True)
    print("  Job Title : %s" % t["job_title"], flush=True)
    print("  Resume    : %s" % os.path.basename(t["resume"]), flush=True)
    print("  Threshold : %.1f%%" % t["threshold"], flush=True)
    print("  Encoding pair...", flush=True)
    try:
        resume_text = resume_texts_cache.get(t["resume"], "")
        if not resume_text:
            raise ValueError("Resume text empty or file not found")
        _, _, features = generator.encode_pairs([resume_text], [t["jd"]], batch_size=1)
        print("    OK - features shape: %s" % (features.shape,), flush=True)
        expected = model.n_features_in_
        if features.shape[1] != expected:
            raise RuntimeError(
                "Feature dimension mismatch: model expects %d, pipeline produced %d. "
                "Delete cached embeddings and retrain: "
                "rm embeddings/train_embeddings.npy embeddings/val_embeddings.npy && python train.py"
                % (expected, features.shape[1])
            )
        score = float(model.predict(features)[0])
        score = float(np.clip(score, 0.0, 100.0))
        score_r = round(score, 2)
        status = shortlist(score, threshold=t["threshold"])
        outcome = "SHORTLISTED" if status == "Selected" else "NOT SHORTLISTED"
        print("  ATS Score : %.2f%%" % score_r, flush=True)
        print("  Status    : %s" % status, flush=True)
        print("  Outcome   : %s" % outcome, flush=True)
        record = {
            "id": str(uuid.uuid4()),
            "candidate_name": t["name"],
            "job_title": t["job_title"],
            "resume_filename": os.path.basename(t["resume"]),
            "score": score_r,
            "status": status,
            "threshold": t["threshold"],
            "job_description_preview": t["jd"][:200],
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        append_record(record)
        results.append((t, score_r, status, outcome))
    except Exception as e:
        print("  FAILED: %s" % e, file=sys.stderr, flush=True)
        traceback.print_exc()
        results.append((t, None, "Error", "FAILED"))

print("\n" + "=" * 70, flush=True)
print("SUMMARY OF ALL ATS SCORES", flush=True)
print("=" * 70, flush=True)
header = "%-34s %-24s %7s  %-13s  %s" % ("Candidate", "Job", "Score", "Status", "Outcome")
print(header, flush=True)
print("-" * 70, flush=True)
for t, score, status, outcome in results:
    score_str = "%.2f%%" % score if score is not None else "ERR"
    line = "%-34s %-24s %7s  %-13s  %s" % (t["name"][:34], t["job_title"][:24], score_str, status, outcome)
    print(line, flush=True)
print("=" * 70, flush=True)
print("Total records in predictions store: %d" % len(load_store()), flush=True)
