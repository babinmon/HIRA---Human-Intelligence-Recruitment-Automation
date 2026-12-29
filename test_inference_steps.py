import os
import sys
import traceback

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BASE_DIR)

print("Memory before imports:", flush=True)

print("\n[1/6] Loading joblib model...", flush=True)
try:
    import joblib
    model_path = os.path.join(BASE_DIR, "models", "ats_predictor.pkl")
    print(f"    Model exists: {os.path.exists(model_path)} Size: {os.path.getsize(model_path)/1024/1024:.1f}MB", flush=True)
    model = joblib.load(model_path)
    print(f"    OK - features_in: {model.n_features_in_}", flush=True)
except Exception as e:
    print(f"    FAILED: {e}", flush=True)
    traceback.print_exc()
    sys.exit(1)

print("\n[2/6] Loading resume text...", flush=True)
try:
    resume_path = os.path.join(BASE_DIR, "uploads", "test_resume_5d257d.txt")
    resume_text = open(resume_path).read()
    print(f"    OK - resume length: {len(resume_text)} chars", flush=True)
except Exception as e:
    print(f"    FAILED: {e}", flush=True)
    traceback.print_exc()
    sys.exit(1)

jd = "Senior Software Engineer - Remote. We are looking for an engineer with 5+ years of Python experience, deep expertise building REST APIs with Flask/FastAPI, SQL PostgreSQL, React, and cloud deployments on AWS. Knowledge of microservices, async architectures, and team leadership is a strong plus."

print("\n[3/6] Importing embedding generator...", flush=True)
try:
    from embedding import BGEEmbeddingGenerator, EmbeddingConfig
    print("    OK", flush=True)
except Exception as e:
    print(f"    FAILED: {e}", flush=True)
    traceback.print_exc()
    sys.exit(1)

print("\n[4/6] Creating generator (this loads BAAI/bge-base-en-v1.5 - ~438MB)...", flush=True)
try:
    generator = BGEEmbeddingGenerator(EmbeddingConfig(batch_size=16))
    print("    OK - generator created", flush=True)
except Exception as e:
    print(f"    FAILED: {e}", flush=True)
    traceback.print_exc()
    sys.exit(1)

print("\n[5/6] Encoding pair...", flush=True)
try:
    _, _, features = generator.encode_pairs([resume_text], [jd], batch_size=1)
    print(f"    OK - features shape: {features.shape}", flush=True)
    expected = model.n_features_in_
    if features.shape[1] > expected:
        print(f"    Trimming features from {features.shape[1]} -> {expected}", flush=True)
        features = features[:, :expected]
except Exception as e:
    print(f"    FAILED: {e}", flush=True)
    traceback.print_exc()
    sys.exit(1)

print("\n[6/6] Predicting score...", flush=True)
try:
    import numpy as np
    score = float(model.predict(features)[0])
    score = float(np.clip(score, 0.0, 100.0))
    print(f"    OK - raw score: {score:.2f}", flush=True)
    threshold = 75.0
    status = "Selected" if score >= threshold else "Rejected"
    print(f"\n============= RESULT =============", flush=True)
    print(f"  ATS Score:  {score:.2f}%", flush=True)
    print(f"  Threshold:  {threshold}%", flush=True)
    print(f"  Status:     {status}", flush=True)
    print(f"==================================", flush=True)
except Exception as e:
    print(f"    FAILED: {e}", flush=True)
    traceback.print_exc()
    sys.exit(1)
