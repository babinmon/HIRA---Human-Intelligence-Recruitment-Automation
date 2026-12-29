#!/bin/bash
cd "$(dirname "$0")"

JD="Senior Software Engineer - Remote. We are looking for an engineer with 5+ years of Python experience, deep expertise building REST APIs with Flask/FastAPI, SQL PostgreSQL, React, and cloud deployments on AWS. Knowledge of microservices, async architectures, and team leadership is a strong plus."

curl -X POST http://127.0.0.1:5001/predict \
  -F "resume=@uploads/test_resume_5d257d.txt" \
  -F "candidate_name=Jane Doe" \
  -F "job_title=Senior Software Engineer" \
  -F "threshold=75" \
  -F "job_description=${JD}"
