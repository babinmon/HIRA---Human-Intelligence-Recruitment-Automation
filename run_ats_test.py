#!/usr/bin/env python3
"""Run ATS scoring test directly and save result to predictions store."""
import os
import sys
import json
import uuid
import traceback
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
    except:
        return []

def save_store(records):
    with open(STORE_FILE, "w", encoding="utf-8") as f:
        json.dump(records, f, indent=2, ensure_ascii=False)

def append_record(record):
    records = load_store()
    records.insert(0, record)
    save_store(records)

# Test data
candidate_name = "Jane Doe"
job_title = "Senior Software Engineer"
resume_filename = "test_resume_jane_doe.txt"
threshold = 75.0

job_description = """Senior Software Engineer — Remote

We are looking for an engineer with 5+ years of Python experience, deep expertise building REST APIs with Flask/FastAPI, SQL (PostgreSQL), React, and cloud deployments on AWS. Knowledge of microservices, async architectures, and team leadership is a strong plus.

Requirements:
- 5+ years Python, Flask/FastAPI
- Strong SQL and PostgreSQL
- React and modern frontend
- AWS (EC2, ECS, Lambda, RDS, S3)
- Microservices and Docker/Kubernetes
- CI/CD and infrastructure as code
"""

resume_path = os.path.join(BASE_DIR, "uploads", "test_resume_5d257d.txt")
with open(resume_path, "r") as f:
    resume_text = f.read()

job_desc_preview = job_description[:200]

print("=" * 60)
print("ATS SCORING TEST - DIRECT INFERENCE")
print("=" * 60)
print(f"Candidate   : {candidate_name}")
print(f"Job Title   : {job_title}")
print(f"Resume file : {resume_filename}")
print(f"Threshold   : {threshold}%")
print(f"Resume chars: {len(resume_text)}")
print(f"JD chars    : {len(job_description)}")
print()
print("Loading modules...", flush=True)

try:
    from inference import predict_ats_score
    print("  Modules OK", flush=True)
except Exception as e:
    print(f"  FAILED: {e}")
    traceback.print_exc()
    sys.exit(1)

print()
print("Running predict_ats_score()...")
print("(First run loads BAAI/bge-base-en-v1.5 model - this takes time)", flush=True)

try:
    score, status = predict_ats_score(resume_path, job_description, threshold=threshold)
    score_rounded = round(score, 2)
    print()
    print("=" * 60)
    print("RESULT")
    print("=" * 60)
    print(f"ATS Score   : {score_rounded}%")
    print(f"Threshold   : {threshold}%")
    print(f"Status      : {status}")
    print(f"Outcome     : {'✅ SHORTLISTED' if status == 'Selected' else '❌ NOT SHORTLISTED'}")
    print("=" * 60)

    # Save to predictions store
    record = {
        "id": str(uuid.uuid4()),
        "candidate_name": candidate_name,
        "job_title": job_title,
        "resume_filename": resume_filename,
        "score": score_rounded,
        "status": status,
        "threshold": threshold,
        "job_description_preview": job_desc_preview,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    append_record(record)
    print()
    print(f"Saved prediction to store (ID: {record['id'][:8]}...)")
    print(f"Total records in store: {len(load_store())}")

except Exception as e:
    print(f"\nINFERENCE FAILED: {e}")
    traceback.print_exc()
    sys.exit(1)
