import traceback
import os
import sys

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BASE_DIR)

print("Step 1: Importing inference module...")
try:
    from inference import predict_ats_score
    print("  OK - inference imported")
except Exception as e:
    print(f"  FAILED: {e}")
    traceback.print_exc()
    sys.exit(1)

resume_path = os.path.join(BASE_DIR, "uploads", "test_resume_5d257d.txt")
jd = "Senior Software Engineer - Remote. We are looking for an engineer with 5+ years of Python experience, deep expertise building REST APIs with Flask/FastAPI, SQL PostgreSQL, React, and cloud deployments on AWS. Knowledge of microservices, async architectures, and team leadership is a strong plus."

print(f"Step 2: Resume exists: {os.path.exists(resume_path)}")
print(f"Step 3: Running predict_ats_score (this may take a while to load the model)...")
try:
    score, status = predict_ats_score(resume_path, jd, threshold=75)
    print(f"Step 4: SUCCESS!")
    print(f"  ATS Score: {score}")
    print(f"  Status: {status}")
except Exception as e:
    print(f"Step 4: FAILED!")
    print(f"  Error: {e}")
    traceback.print_exc()
    sys.exit(1)
