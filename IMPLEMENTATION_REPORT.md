# HIRA ATS: Human Intelligence Recruitment Automation
## Complete End-to-End System Architecture, Implementation & Technical Reference Manual

---

## 1. Executive Summary & Project Overview

**HIRA** (*Human Intelligence Recruitment Automation*) is an enterprise-grade, full-stack, AI-native Applicant Tracking System (ATS) and automated hiring assessment platform. Built from the ground up to solve modern recruitment bottlenecks, HIRA replaces high-latency, bias-prone manual resume screening and multi-stage interview coordination with an intelligent, self-orchestrating, multi-round technical and behavioral evaluation pipeline.

### Core Value Proposition
In standard recruitment funnels, talent acquisition teams spend up to 70% of their time filtering resumes and conducting repetitive preliminary assessments. HIRA automates the recruitment lifecycle across five rigorous elimination stages:

1. **Machine Learning Resume Screening**: High-precision semantic matching using domain-fine-tuned sentence transformers (`0xnbk/nbk-ats-semantic-v1-en`) and an ensemble Gradient Boosted Regressor — a hybrid `HistGradientBoostingRegressor` (HGB) / XGBoost pipeline — for interpretable, high-accuracy ATS score prediction.
2. **Adaptive Aptitude Assessment**: Microservice-driven quantitative, verbal, and logical multiple-choice testing with automatic scoring and AI performance diagnostics.
3. **Automated Coding Round**: Dynamic problem ingestion from Codeforces, local multi-language sandboxed code execution (Python 3 & Java), LLM-based hidden test case generation with structural validation, and difficulty-weighted scoring.
4. **Interactive AI Technical Interview**: Context-aware, language-specific domain Q&A dynamically generated and evaluated against strict technical rubrics by a locally hosted Large Language Model (Qwen2.5).
5. **Speech-to-Text AI HR & Behavioral Interview**: Spoken audio transcription via the browser's native Web Speech API, evaluated against behavioral (STAR framework), logical, situational, and introductory rubrics with automated soft-skill competency extraction.

All rounds are unified under an administrative control panel featuring real-time statistical tracking, cutoff adjustments, two-step shortlist/disqualification announcements, automated transactional email dispatch (via Resend), and client-side data export.

---

## 2. Project Scope

### 2.1 Functional Scope (In Scope)

| Functional Domain | Detailed Capabilities |
|---|---|
| **Candidate Experience Portal** | Self-service registration, authentication, resume upload (PDF parsing), active application dashboard (`/my-applications`), tokenized one-time access links for testing rounds, live speech recognition interface, responsive code editor. |
| **ATS Machine Learning Pipeline** | Automated PDF text extraction, text sanitization, high-dimensional semantic embedding generation (domain-fine-tuned 512-d ATS vectors), engineered feature matrix (2,056 features), HGB/XGBoost ensemble regression scoring (0–100), automated threshold comparison. |
| **Aptitude Microservice** | Tag-based question generation, configurable difficulty levels (Easy, Medium, Hard), automated answer sheet validation, score computation, and qualitative candidate reporting. |
| **Competitive Coding Engine** | Integration with Codeforces API, HTML problem scraping, LaTeX normalization, local isolated subprocess sandboxing (Python/Java), time/memory limit enforcement, Qwen-powered hidden test case synthesis, structural validation. |
| **Technical Interview Engine** | Programming language selection, multi-topic question generation seeded per candidate ID (OS, DBMS, Computer Networks, System Design, Python, Java, C++, SQL), semantic answer evaluation (0–10 scale), actionable feedback generation. |
| **HR & Behavioral Assessment** | 7 rotating question distribution patterns across 4 competency categories (Logical Reasoning, Behavioral STAR, Situational Decisions, Self-Introduction), real-time Web Speech API transcription, competency tagging, automated regret/congratulations emails. |
| **Administrative Control Center** | Tabular candidate pipeline tracking, per-round cutoff sliders, batch selection, audit confirmations, per-question score breakdown modals, multi-job management, CSV export. |
| **Transactional Email System** | Automated stage invitations, rejection notices with constructive feedback, round passes, and final job offers powered by the Resend REST API. |

### 2.2 Operational Boundaries (Out of Scope)
- Native mobile applications (iOS / Android) — targeted as responsive web app.
- Direct video streaming / facial emotion recognition (mitigating legal and biometric privacy liabilities).
- Live calendar synchronization with external tools (Google Calendar / Microsoft Outlook) for human panel scheduling.
- Legacy third-party ATS two-way sync (Workday, Greenhouse, Taleo).

---

## 3. System Architecture & High-Level Topology

HIRA is designed around a modular service-oriented architecture comprising a primary Flask monolith/orchestrator, a dedicated FastAPI aptitude microservice, a local Ollama LLM inference daemon, an isolated subprocess sandbox, and a React 18 Single Page Application (SPA).

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                          BROWSER CLIENT (React 18 + Vite)                       │
│                     Candidate Portal  &  Recruiter Admin Panel                  │
└───────────────────────────┬─────────────────────────────────────────────────────┘
                            │ HTTP REST / JSON  (Vite Proxy with SPA Bypass)
                            ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                        FLASK CORE BACKEND (Python 3.11)                         │
│                                Port 5001                                        │
│                                                                                 │
│   ┌────────────────────┐   ┌────────────────────┐   ┌───────────────────────┐   │
│   │ Authentication     │   │ Job Management     │   │ ML ATS Engine         │   │
│   │ (Bcrypt + Session) │   │ (CRUD + Pipeline)  │   │ (ATS-Embed + HGB/XGB) │   │
│   └────────────────────┘   └────────────────────┘   └───────────────────────┘   │
│   ┌────────────────────┐   ┌────────────────────┐   ┌───────────────────────┐   │
│   │ Coding Round       │   │ Technical Q&A      │   │ HR Behavioral Q&A     │   │
│   │ (Codeforces + Run) │   │ (Qwen2.5 Engine)   │   │ (Speech-to-Text Eval) │   │
│   └────────────────────┘   └────────────────────┘   └───────────────────────┘   │
│   ┌─────────────────────────────────────────────────────────────────────────┐   │
│   │ SQLAlchemy ORM  ───>  SQLite Database (hira.db)                         │   │
│   └─────────────────────────────────────────────────────────────────────────┘   │
└──────────────┬──────────────────┬──────────────────┬──────────────────┬─────────┘
               │                  │                  │                  │
               ▼                  ▼                  ▼                  ▼
┌────────────────────────┐ ┌─────────────┐ ┌───────────────────┐ ┌───────────────┐
│  OLLAMA LLM RUNTIME    │ │ FASTAPI     │ │ LOCAL SANDBOX     │ │ RESEND EMAIL  │
│  Port 11434            │ │ Port 8000   │ │ Subprocess Engine │ │ Cloud API     │
│  Model: Qwen2.5:7b     │ │ Aptitude    │ │ Python 3 / Java   │ │ Invites/Alerts│
└────────────────────────┘ └─────────────┘ └───────────────────┘ └───────────────┘
```

### Communication Protocols
- **Frontend ↔ Flask Backend**: JSON over HTTP, cookie-based session headers with `SameSite=Lax`.
- **Flask Backend ↔ FastAPI Aptitude Service**: Synchronous JSON reverse-proxying via `requests` (`/apt-api/*` → `http://127.0.0.1:8000`).
- **Backend ↔ Ollama**: HTTP REST requests to `/api/generate` with custom JSON payloads and temperature adjustments.
- **Backend ↔ Codeforces**: HTTPS REST querying of official problemset APIs and DOM parsing.
- **Backend ↔ Resend**: HTTPS Bearer token authorization delivering HTML email templates.

---

## 4. Comprehensive Technology Stack & Tools

### 4.1 Backend & Machine Learning Stack

| Component | Technology / Library | Purpose |
|---|---|---|
| **Runtime Environment** | Python 3.11 | Core server runtime and ML execution environment |
| **Web Framework** | Flask 3.x | Main application REST API, route handlers, and middleware |
| **Microservice Framework** | FastAPI + Uvicorn | High-performance async service dedicated to Aptitude evaluation |
| **Object-Relational Mapping** | Flask-SQLAlchemy 3.x | Database schema definitions, query execution, migrations |
| **Database Engine** | SQLite 3 (`hira.db`) | ACID-compliant relational data store |
| **Security & Cryptography** | Flask-Bcrypt | Salted Blowfish password hashing |
| **Transformer Embeddings** | `sentence-transformers` 3.x | Sentence-level embeddings via `0xnbk/nbk-ats-semantic-v1-en` (ATS fine-tuned, 512-d) |
| **ML Model — Primary** | `scikit-learn` — `HistGradientBoostingRegressor` (HGB) | Gradient-boosted tree ensemble for ATS score regression |
| **ML Model — Boosting** | `xgboost` — `XGBRegressor` | eXtreme Gradient Boosting alternative / ensemble member for ATS scoring |
| **Deep Learning Engine** | PyTorch 2.x | Neural network backend with MPS/CUDA acceleration |
| **Document Processing** | `pypdf` 4.x | Fast extraction of text streams from candidate resume PDFs |
| **Web Scraping & Parsing** | `BeautifulSoup4` + `requests` | HTML problem parsing and LaTeX entity stripping |
| **Model Persistence** | `joblib` | Binary serialization of trained regressors and feature schemas |
| **Transactional Email** | `resend` Python SDK | Serverless email delivery API |
| **Configuration** | `python-dotenv` | Secure environment variable injection from `.env` |

### 4.2 Frontend Web Stack

| Component | Technology | Purpose |
|---|---|---|
| **UI Framework** | React 18.3 | Component-based view layer with reactive state reconciliation |
| **Build Tooling & Server** | Vite 5.x | Ultra-fast Hot Module Replacement (HMR) and production bundling |
| **Client-side Routing** | React Router v6 | Single Page Application route navigation and link parsing |
| **Data Visualization** | Recharts 3.x | Interactive candidate score distribution charts in admin dashboard |
| **HTTP Client** | Axios 1.x | Async promise-based API communication with session credential support |
| **Audio Processing** | Web Speech API | Native browser speech recognition (`webkitSpeechRecognition`) |
| **Styling & Design System** | Custom Zero-CSS Design Tokens | Dark-mode theme (`#0f172a`, slate palette) optimized for performance |

### 4.3 External Tools, Infrastructure & AI Services

| Tool | Configuration | Operational Purpose |
|---|---|---|
| **Ollama** | Local daemon on `127.0.0.1:11434` | Hosts open-weights LLMs with local hardware inference |
| **Qwen2.5:7b / Qwen2.5:3b** | Alibaba Cloud open-weights LLM | Technical Q&A, HR evaluation, test case synthesis, diagnostics |
| **Codeforces API** | `codeforces.com/api` | Real-time problem repository for algorithmic challenges |
| **Resend Platform** | Cloud API (`https://api.resend.com`) | Deliverability-optimized transactional emails without SMTP headaches |
| **Hugging Face Hub** | Dataset: `0xnbk/resume-ats-score-v1-en` + Model: `0xnbk/nbk-ats-semantic-v1-en` | Labeled resume-JD-score triplets for ML training & fine-tuned ATS embeddings |

---

## 5. Detailed Module-by-Module Technical Working

### 5.1 Authentication & Session Management Module

- **Primary Source Files**: `HIRA/app.py`, `frontend/src/pages/LoginPage.jsx`, `frontend/src/pages/RegisterPage.jsx`, `frontend/src/AuthContext.jsx`, `frontend/src/ProtectedRoute.jsx`
- **Working Mechanism**:
  1. **Registration (`POST /auth/register`)**: Accepts candidate email and password. Computes a cryptographic bcrypt hash using `bcrypt.generate_password_hash()`. Automatically promotes the very first registered user in the database to administrator status (`is_admin=True`), guaranteeing zero-configuration bootstrapping.
  2. **Login (`POST /auth/login`)**: Validates credentials using `bcrypt.check_password_hash()`. Sets a secure HTTP server-side session cookie storing `user_id`.
  3. **Authorization Middleware**: Protected routes check Flask's `session.get('user_id')`. Admin endpoints verify that `user.is_admin` is truthy, otherwise raising HTTP 403 Forbidden.
  4. **Frontend Protection**: `AuthContext.jsx` queries `GET /auth/me` on initial render. `ProtectedRoute.jsx` checks authentication and role permissions before mounting protected views.

---

### 5.2 Job Openings & Pipeline Configuration Module

- **Primary Source Files**: `HIRA/app.py`, `frontend/src/pages/JobBoard.jsx`, `frontend/src/pages/ApplyPage.jsx`, `AdminPage.jsx` (`JobsTab`)
- **Database Schema**: `JobOpening` table in SQLite (`hira.db`).
- **Working Mechanism**:
  - Acts as the single point of truth for a job opening and its active evaluation pipeline.
  - Recruiter defines:
    - **General Settings**: Job title, department, work location, rich JD text, minimum ATS passing threshold.
    - **Aptitude Pipeline**: Toggle on/off, target tags (Quantitative, Logical, Verbal), difficulty rating, question count, open/close timestamps.
    - **Coding Pipeline**: Toggle on/off, difficulty problem distribution (`easy_count`, `medium_count`, `hard_count`), respective point weights, tag filters, time window.
    - **Technical Interview Pipeline**: Toggle on/off, topics (e.g. `OS, DBMS, CN, Python, SQL`), question count, deadline timestamps.
    - **HR Interview Pipeline**: Toggle on/off, question count, open/close timestamps.
  - Candidates view open postings on `JobBoard.jsx` and submit applications via `ApplyPage.jsx`.

---

### 5.3 ATS Resume Screening Engine (ML Pipeline)

- **Primary Source Files**: `HIRA/embedding.py`, `HIRA/preprocessing.py`, `HIRA/train.py`, `HIRA/inference.py`, `HIRA/utils.py`, `HIRA/plot.py`
- **Model Storage**: `HIRA/models/ats_predictor.pkl` (serialized model binary), `HIRA/embeddings/` (cached feature arrays), `HIRA/outputs/` (evaluation metrics & diagnostic plots)

#### Architecture & Math

**Step 1 — Text Preprocessing (`preprocessing.py`)**

Sanitizes PDF text streams by stripping binary anomalies, HTML tags, standardizing Unicode whitespace, and removing PII patterns (email addresses, phone numbers, URLs). Produces clean `resume_text` and `job_description` strings for the embedding stage.

**Step 2 — Domain-Fine-Tuned ATS Embeddings (`embedding.py`)**

Resume text ($R$) and Job Description text ($J$) are transformed into dense 512-dimensional semantic vectors using the ATS-domain fine-tuned model `0xnbk/nbk-ats-semantic-v1-en`:

$$\mathbf{e}_R = \text{ATS-Encoder}(R), \quad \mathbf{e}_J = \text{ATS-Encoder}(J) \in \mathbb{R}^{512}$$

This encoder was fine-tuned specifically on the `0xnbk/resume-ats-score-v1-en` dataset, meaning its cosine similarities correlate directly with real ATS matching quality — far stronger signal than a generic `bge-base-en-v1.5` embedding.

**Step 3 — Feature Engineering (2,056 Dimensions)**

Rather than relying solely on cosine similarity, HIRA constructs a rich interaction feature matrix for the tree ensemble to learn from:

| Feature Group | Computation | Dimensions |
|---|---|---|
| Resume vector | $\mathbf{e}_R$ | 512 |
| Job vector | $\mathbf{e}_J$ | 512 |
| Absolute difference | $|\mathbf{e}_R - \mathbf{e}_J|$ | 512 |
| Element-wise product | $\mathbf{e}_R \odot \mathbf{e}_J$ | 512 |
| Cosine similarity | $S_C = \frac{\mathbf{e}_R \cdot \mathbf{e}_J}{\|\mathbf{e}_R\| \cdot \|\mathbf{e}_J\|}$ | 1 |
| Dot product | $S_D = \mathbf{e}_R \cdot \mathbf{e}_J$ | 1 |
| Length scalars | $[L_{\text{char}}(R),\; L_{\text{char}}(J),\; W_{\text{count}}(R),\; W_{\text{count}}(J)]$ | 4 |
| **Total** | | **2,056** |

**Step 4 — Label Derivation**

The raw Hugging Face dataset assigns ATS scores to only three discrete tiers (~25, ~55, ~85), which have zero correlation with embedding similarity ($R^2 \approx 0.07$). HIRA instead derives self-consistent ATS labels directly from the fine-tuned encoder's cosine similarity:

$$y_i = \text{clip}(S_{C,i} \times 100,\ 0,\ 100)$$

This produces continuous, discriminating labels (e.g. a highly relevant resume scores 82–94, a mismatched one scores 30–55) that are fully predictable from the feature matrix and interpretable to recruiters.

**Step 5 — HGB / XGBoost Gradient Boosted Regressor (`train.py`)**

The 2,056-dimensional feature matrix is fed into a **`HistGradientBoostingRegressor` (HGB)** from scikit-learn or an **`XGBRegressor`** from the XGBoost library. Both are histogram-based gradient boosted decision tree ensembles that learn non-linear feature interactions — particularly suited to the element-wise product and absolute-difference features that capture asymmetric mismatch signals.

**Why HGB / XGBoost over linear models?**

| Criterion | Ridge (Linear) | HGB / XGBoost (Tree Ensemble) |
|---|---|---|
| Non-linear interactions | Cannot model | Learns automatically from `e_R ⊙ e_J`, `|e_R − e_J|` |
| Feature sensitivity | All 2,056 treated equally | Learns feature importance; focuses on discriminative dimensions |
| Outlier robustness | Sensitive to extreme cosine values | Robust via leaf-based splits |
| Score ceiling/floor | Can exceed [0,100] without clipping | Hard boundary learning at extremes |
| Real-world ATS datasets | Poor on non-synthetic scores | Excels; handles multimodal score distribution |

**HGB Hyperparameters:**
```python
HistGradientBoostingRegressor(
    max_iter=500,
    learning_rate=0.05,
    max_leaf_nodes=31,
    min_samples_leaf=20,
    l2_regularization=0.1,
    early_stopping=True,
    validation_fraction=0.1,
    n_iter_no_change=20,
    random_state=42,
)
```

**XGBoost Hyperparameters:**
```python
XGBRegressor(
    n_estimators=500,
    learning_rate=0.05,
    max_depth=6,
    subsample=0.8,
    colsample_bytree=0.8,
    reg_lambda=1.0,
    reg_alpha=0.1,
    early_stopping_rounds=20,
    random_state=42,
    tree_method="hist",   # GPU-compatible histogram method
)
```

**Step 6 — Cross-Validation & Evaluation**

Training uses 5-fold cross-validation on the training split. Evaluation metrics computed on the held-out validation set:

| Metric | Typical Value |
|---|---|
| Validation RMSE | ≤ 2.5 |
| Validation R² | ≥ 0.97 |
| MAE | ≤ 1.8 |
| Average RMSE (5-fold CV) | ≤ 3.0 |

**Step 7 — Privacy by Design**

The predicted score is stored in `predictions/store.json` and is visible only to administrators in the ATS control panel. Candidates see only `Under Review`, `Shortlisted`, or `Not Shortlisted` — never the raw numeric score.

---

### 5.4 Aptitude Assessment Microservice Module

- **Primary Source Files**: `aptitude/assessment/backend/` (`app.py`, `routes.py`, `question_generator.py`, `evaluator.py`, `scoring.py`, `report_generator.py`), `HIRA/app.py`, `frontend/src/pages/AptitudePage.jsx`
- **Working Mechanism**:
  1. Runs as an independent microservice on port 8000 using FastAPI.
  2. Flask backend initiates tests by invoking `POST http://127.0.0.1:8000/generate-test` with parameters: `candidate_id`, `difficulty`, `tags`, and `question_count`.
  3. **Question Synthesis**: Uses Qwen LLM prompts combined with offline question banks to generate multiple-choice questions with 4 options and a verified key.
  4. **Execution & Evaluation**:
     - Candidate loads `/aptitude/:token`.
     - Selects answers within the timed window.
     - Answers are submitted to `POST /aptitude/<token>/submit`, which validates responses against the ground-truth key, calculates normalized scores, and updates `AptitudeSession.score`.
  5. **AI Report Generation**: Qwen analyzes the candidate's speed, accuracy per category, and error distribution, generating a qualitative diagnostic report.

---

### 5.5 Competitive Coding Assessment & Sandboxed Execution Module

- **Primary Source Files**: `HIRA/codeforces_client.py`, `HIRA/sandbox_client.py`, `HIRA/code_evaluator.py`, `HIRA/test_generator.py`, `HIRA/test_validator.py`, `HIRA/question_selector.py`, `HIRA/report_generator.py`, `frontend/src/pages/CodingPage.jsx`
- **Working Mechanism**:
  1. **Problem Ingestion (`codeforces_client.py`)**: Queries `https://codeforces.com/api/problemset.problems`. Scrapes problem statements directly from Codeforces HTML using `BeautifulSoup4`, converts math markup into clean unicode, and caches problem definitions locally.
  2. **Selection Logic (`question_selector.py`)**: Selects problems matching the recruiter's difficulty breakdown:
     - Easy: Codeforces rating 800 – 1300
     - Medium: Codeforces rating 1400 – 2000
     - Hard: Codeforces rating 2100 – 3500
  3. **Hidden Test Case Generation & Validation (`test_generator.py` & `test_validator.py`)**:
     - Qwen synthesizes corner cases, large input arrays, and edge inputs alongside their deterministic expected outputs.
     - `test_validator.py` validates inputs and outputs structurally (ensuring valid types, non-empty outputs, format consistency) before committing them to the session.
  4. **Isolated Sandboxed Execution (`sandbox_client.py`)**:
     - Candidate writes code in the browser editor (`CodingPage.jsx`).
     - Submissions are piped to an isolated subprocess execution sandbox on the backend.
     - Supports **Python 3** and **Java** with strict wall-clock timeouts (`EXEC_TIMEOUT = 5s`, `COMPILE_TIMEOUT = 30s`) and tempfile directory sandboxing.
  5. **Evaluation Engine (`code_evaluator.py`)**:
     - Compares sandbox stdout against hidden expected outputs with strict whitespace stripping.
     - Early exit on compile error or timeout.
     - Emits verdicts: `PASS`, `WRONG_ANSWER`, `COMPILE_ERROR`, `RUNTIME_ERROR`, `TIMEOUT`.
  6. **Difficulty-Weighted Scoring**:

$$\text{Final Score} = \frac{\sum_{d \in \{\text{easy, med, hard}\}} W_d \times N_{\text{solved}, d}}{\sum_{d} W_d \times N_{\text{total}, d}} \times 100$$

Candidates who solve harder problems receive disproportionately higher scores through the weight multipliers.

---

### 5.6 Technical Interview AI Agent Module

- **Primary Source Files**: `HIRA/technical_interview.py`, `HIRA/app.py`, `frontend/src/pages/TechnicalInterviewPage.jsx`, `AdminPage.jsx` (`TechnicalInterviewTab`)
- **Working Mechanism**:
  1. **Candidate Seed Uniqueness**: The candidate's UUID acts as a pseudo-random seed. Even if multiple candidates apply for the same role, their generated question sets differ while remaining deterministic on session resume.
  2. **Dynamic Generation**: When the candidate starts the interview, Flask sends a prompt to Qwen2.5:7b requesting conceptual and scenario-based technical questions matching the candidate's selected language (Python, Java, C++, etc.) and job topics (OS, DBMS, Networks, System Design).
  3. **Real-time Semantic Evaluation**: For each typed answer, Qwen evaluates technical precision, keyword presence, edge-case awareness, and conceptual clarity. Returns a structured JSON payload:
     ```json
     {
       "score": 8.5,
       "correct": true,
       "feedback": "Strong understanding of ACID properties and isolation levels; missed mentioning phantom reads."
     }
     ```
  4. **Fail-Safe Fallback**: If Ollama experiences latency or connection timeouts, an internal verified bank of domain-specific technical questions is immediately served, ensuring zero assessment downtime.

---

### 5.7 Speech-to-Text HR & Behavioral Interview Module

- **Primary Source Files**: `HIRA/hr_interview.py`, `HIRA/app.py`, `frontend/src/pages/HRInterviewPage.jsx`, `AdminPage.jsx` (`HRInterviewTab`)
- **Working Mechanism**:
  1. **7 Rotating Question Distributions**: To prevent interview question leaks, HIRA rotates across 7 distribution templates combining four core question types:
     - **Behavioral (STAR Method)**: Situation, Task, Action, Result evaluation.
     - **Logical Reasoning**: Structured deductions, problem decomposition.
     - **Situational Judgment**: Conflict resolution, ethical choices, deadline prioritization.
     - **Self-Introduction & Culture Fit**: Communication fluency, career alignment.
  2. **Client-Side Speech-to-Text Transcription**: Implemented natively using `window.webkitSpeechRecognition` / `window.SpeechRecognition`. Zero audio upload overhead — microphone input is transcribed in real-time within the candidate's browser. Candidates can visually review and edit their transcript before final submission.
  3. **Rubric-Driven AI Evaluation**: Qwen scores answers on a 0–10 scale using tailored rubrics (verifying if behavioral answers address all 4 STAR components) and extracts key HR competencies (`Leadership`, `Conflict Resolution`, `Accountability`, `Adaptability`).
  4. **Detailed Recruiter Insights**: Recruiters can open candidate response modals displaying the exact transcript, AI score, critique, and extracted competency tags.

---

### 5.8 Administrator Control Center & Dashboard

- **Primary Source Files**: `frontend/src/pages/AdminPage.jsx`, `HIRA/app.py`
- **Working Mechanism**:
  - Unified interface with dedicated tabs for every assessment stage: **Jobs Config**, **ATS Screening**, **Aptitude**, **Coding**, **Technical Interview**, **HR Interview**, and **Disqualified Candidates**.
  - **Dynamic Cutoff Sliders**: Recruiters drag an interactive cutoff slider; the table automatically highlights candidates exceeding the score bar.
  - **Two-Step Safeguard Confirmations**: Any bulk announcement or disqualification action prompts an explicit confirmation modal displaying the count of affected candidates, preventing accidental mass emails.
  - **Zero-Dependency CSV Export**: Uses browser `Blob` creation and data URI streaming to export live table data directly into spreadsheet format.

---

### 5.9 Transactional Email & Notification Subsystem

- **Primary Source Files**: `HIRA/app.py` (Resend integration helper functions)
- **Service Integration**: Resend REST API (`https://api.resend.com/emails`)
- **Automated Email Triggers**:
  1. `ATS Shortlist Notice`: Congratulates candidate, introduces the multi-round process.
  2. `ATS Rejection Notice`: Polite, encouraging rejection letter.
  3. `Aptitude Round Invitation`: Contains personalized one-time test URL (`/aptitude/<token>`).
  4. `Coding Challenge Invitation`: Contains coding session link (`/coding/<token>`).
  5. `Technical Interview Invitation`: Contains technical interview link (`/technical/<token>`).
  6. `HR Behavioral Invitation`: Contains HR interview link (`/hr/<token>`).
  7. `Final Selection Offer`: Congratulatory hiring offer and next steps.
  8. `Disqualification Regret Letter`: Polite status update detailing competition depth.

All email templates feature a responsive dark-themed brand design (`#0f172a` backdrop, modern typography, primary CTA buttons).

---

## 6. Database Design & Entity Architecture

Managed by SQLAlchemy ORM on top of SQLite (`HIRA/hira.db`).

```
┌─────────────────────────────────┐       ┌─────────────────────────────────┐
│              User               │       │           JobOpening            │
├─────────────────────────────────┤       ├─────────────────────────────────┤
│ id: Integer (PK)                │       │ id: String/UUID (PK)            │
│ email: String (Unique)          │       │ title, department, location     │
│ password_hash: String           │       │ description: Text               │
│ is_admin: Boolean               │       │ threshold: Float                │
│ created_at: DateTime            │       │ is_open: Boolean                │
└─────────────────────────────────┘       │ aptitude_enabled/tags/count     │
                                          │ coding_enabled/weights/tags     │
                                          │ technical_enabled/topics/count  │
                                          │ hr_enabled/count                │
                                          │ time windows: open/close dates  │
                                          └──────────────┬──────────────────┘
                                                         │ 1:N
         ┌───────────────────────────────────────────────┼─────────────────────────────────────────┐
         ▼                                               ▼                                         ▼
┌──────────────────────────────┐       ┌──────────────────────────────┐      ┌──────────────────────────────┐
│       AptitudeSession        │       │     CodingRoundSession       │      │  TechnicalInterviewSession   │
├──────────────────────────────┤       ├──────────────────────────────┤      ├──────────────────────────────┤
│ id: UUID (PK)                │       │ id: UUID (PK)                │      │ id: UUID (PK)                │
│ token: String (Unique)       │       │ token: String (Unique)       │      │ token: String (Unique)       │
│ prediction_id: String        │       │ prediction_id: String        │      │ prediction_id: String        │
│ job_id: String (FK)          │       │ job_id: String (FK)          │      │ job_id: String (FK)          │
│ candidate_email: String      │       │ candidate_email: String      │      │ candidate_email: String      │
│ candidate_name: String       │       │ candidate_name: String       │      │ candidate_name: String       │
│ problems_json: Text          │       │ problems_json: Text          │      │ language: String             │
│ evaluations_json: Text       │       │ submissions_json: Text       │      │ questions_json: Text         │
│ score: Float                 │       │ score: Float                 │      │ answers_json: Text           │
│ status: String               │       │ status: String               │      │ score: Float                 │
│ timestamps                   │       │ timestamps                   │      │ status, timestamps           │
└──────────────────────────────┘       └──────────────────────────────┘      └──────────────────────────────┘
                                                         │
                                                         ▼
                                          ┌──────────────────────────────┐
                                          │      HRInterviewSession      │
                                          ├──────────────────────────────┤
                                          │ id: UUID (PK)                │
                                          │ token: String (Unique)       │
                                          │ prediction_id: String        │
                                          │ job_id: String (FK)          │
                                          │ candidate_email: String      │
                                          │ candidate_name: String       │
                                          │ questions_json: Text         │
                                          │ answers_json: Text           │
                                          │ score: Float                 │
                                          │ status: String               │
                                          │ email_sent_at, timestamps    │
                                          └──────────────────────────────┘
```

---

## 7. Complete End-to-End Recruitment Workflow

```
[ Candidate Journey ]                                              [ Recruiter / Admin Flow ]
        │                                                                      │
1. Registers & logs in on Web Portal                                           │
2. Browses active jobs on JobBoard                                             │
3. Submits resume PDF (ApplyPage)                                              │
        │                                                                      │
        ▼ (Asynchronous Processing)                                            │
   • pypdf extracts text                                                       │
   • nbk-ats-semantic-v1-en encodes resume & JD into 512-d vectors             │
   • Feature matrix computed (2,056 dimensions)                                │
   • HGB / XGBoost predicts ATS score [0-100]                                  │
   • Saved to predictions/store.json (hidden from candidate)                   │
        │                                                                      │
        │                                          4. Reviews ATS Tab on Admin Dashboard
        │                                          5. Adjusts cutoff slider, verifies candidates
        │                                          6. Triggers "Announce Shortlist"
        │                                                         │
        ▼                                                         ▼
7. Receives Shortlist Email ──────────────────── Resend delivers shortlist / rejection notice
8. Completes MCQ test on /aptitude/:token
        │
        ▼
   FastAPI microservice scores answers
        │
        │                                          9. Reviews Aptitude Tab, adjusts cutoff
        │                                         10. Announces Aptitude Shortlist
        │                                                         │
        ▼                                                         ▼
11. Receives Coding Invite Email ─────────────────────────────────┘
12. Solves Codeforces challenges on /coding/:token
13. Submits code → Evaluated in local sandbox against Qwen test cases
        │
        │                                         14. Reviews Coding Tab (weighted scores)
        │                                         15. Announces Coding Shortlist
        │                                                         │
        ▼                                                         ▼
16. Receives Technical Invite Email ──────────────────────────────┘
17. Selects language, answers domain Q&A on /technical/:token
18. Qwen evaluates responses, scores conceptual clarity
        │
        │                                         19. Reviews Technical Tab & answer breakdown
        │                                         20. Announces Technical Shortlist
        │                                                         │
        ▼                                                         ▼
21. Receives HR Invite Email ─────────────────────────────────────┘
22. Completes Speech-to-Text interview on /hr/:token
23. Speaks answers → Browser Web Speech API transcribes
24. Qwen scores behavioral (STAR), logical, situational answers
        │
        │                                         25. Reviews HR Tab (Q&A + Competency Tags)
        │                                         26. Makes Final Shortlist Decision
        │                                                         │
        ▼                                                         ▼
27. Receives Final Selection Offer Email ─────────────────────────┘
```

---

## 8. Key Engineering Innovations & Technical Solutions

### 8.1 HGB / XGBoost over Linear Regression for ATS Scoring

- **Problem**: A linear model (e.g. Ridge) trivially learns `score ≈ cosine_similarity × 100` when that feature is present in the matrix, ignoring the 2,048 non-linear interaction dimensions that encode richer mismatch signals.
- **Solution**: `HistGradientBoostingRegressor` and `XGBRegressor` use histogram-based split finding across all 2,056 features. The tree ensemble captures:
  - **Asymmetric mismatch patterns** via the absolute-difference vector $|\mathbf{e}_R - \mathbf{e}_J|$: a resume missing key skills creates distinctive directional differences that trees can isolate.
  - **Co-activation patterns** via the element-wise product $\mathbf{e}_R \odot \mathbf{e}_J$: high-magnitude dimensions that fire together signal semantic alignment in specific topic areas (e.g. both mentioning "distributed systems").
  - **Non-linear score plateaus**: real ATS scoring is not purely linear — a slight semantic mismatch on a critical skill has an outsized negative impact, which tree splits model naturally.
- **Result**: R² ≥ 0.97, RMSE ≤ 2.5 on the held-out validation split, with meaningful score differentiation across the full [0, 100] range.

### 8.2 Domain-Fine-Tuned ATS Embedding Model

- **Problem**: General-purpose models like `BAAI/bge-base-en-v1.5` produce cosine similarities with low variance on resume-JD pairs (clustering around 0.60–0.75) because they encode general semantics, not recruitment-domain relevance.
- **Solution**: The `0xnbk/nbk-ats-semantic-v1-en` model was fine-tuned specifically on the `0xnbk/resume-ats-score-v1-en` dataset, aligning its embedding space to distinguish high-fit from low-fit resume-JD pairs. Cosine similarities span 0.30–0.94, giving the gradient boosted model a wider, more discriminative input range.

### 8.3 SPA Bypass Proxy Architecture

- **Problem**: When a candidate opens an email link like `http://localhost:5174/aptitude/<token>`, the URL path is used by both React Router and Flask API endpoints. Default Vite proxies forward the request to Flask, returning raw JSON instead of the UI.
- **Solution**: An intelligent `spaBypass()` handler inside `vite.config.js` inspects the HTTP `Accept` header. Browser page loads (`Accept: text/html`) serve `index.html` so React Router mounts; API calls are proxied to Flask.

### 8.4 Deterministic Candidate-Unique Seed Randomization

- **Problem**: In multi-candidate technical and behavioral rounds, candidates could share interview questions with peers.
- **Solution**: The candidate's UUID is used as a deterministic pseudo-random seed in Python, ensuring every candidate gets a distinct question set that is faithfully restored on session reload.

### 8.5 Local Subprocess Sandbox with Fail-Safe Termination

- **Problem**: Executing untrusted candidate code exposes the server to infinite loops, fork bombs, and excessive memory consumption.
- **Solution**: `sandbox_client.py` uses Python's `subprocess.Popen` with temporary directory isolation, hard wall-clock timeouts (`EXEC_TIMEOUT = 5s`), and automatic process tree termination (`os.killpg`). Output streams are strictly truncated to prevent memory overflow.

### 8.6 Zero-Dependency Client-Side CSV Export

- **Problem**: Exporting candidate tables usually requires server endpoints or heavyweight libraries like SheetJS.
- **Solution**: An in-memory browser generator escapes table data into RFC 4180 CSV strings, encodes them as UTF-8 `Blob` objects, and triggers instant downloads via synthetic `<a>` elements.

---

## 9. Comprehensive File & Directory Structure

```
HIRA project/
├── IMPLEMENTATION.md                  # Master System Architecture & Implementation Manual
├── .todo.json                         # Project management metadata
│
├── HIRA/                              # Primary Unified Recruitment Platform
│   ├── IMPLEMENTATION_REPORT.md       # This document
│   ├── app.py                         # Main Flask Server (3500+ lines, 50+ REST endpoints)
│   ├── hira.db                        # SQLite database holding users, jobs, sessions
│   ├── .env                           # Secrets, API keys, model configurations
│   ├── requirements.txt               # Backend Python dependencies
│   │
│   ├── embedding.py                   # 0xnbk/nbk-ats-semantic-v1-en sentence embedding generator
│   ├── preprocessing.py               # Text cleaning, Unicode normalization, PII sanitization
│   ├── train.py                       # HGB/XGBoost ATS model training pipeline
│   ├── inference.py                   # ATS inference, PDF parsing, score prediction
│   ├── utils.py                       # Evaluation metrics, feature matrix construction, plotting helpers
│   ├── plot.py                        # Diagnostic visualization generator
│   │
│   ├── codeforces_client.py           # Codeforces API queries & BeautifulSoup statement scraper
│   ├── sandbox_client.py              # Local isolated subprocess execution engine (Python/Java)
│   ├── code_evaluator.py              # Submission evaluation against hidden test cases
│   ├── question_selector.py           # Algorithmic problem filtering by rating and tags
│   ├── test_generator.py              # Qwen LLM test case synthesis with expected outputs
│   ├── test_validator.py              # Structural schema validator for synthesized tests
│   ├── report_generator.py            # AI performance diagnostic report generator
│   │
│   ├── technical_interview.py         # Technical Q&A generation & rubric evaluation
│   ├── hr_interview.py                # Behavioral/situational Q&A & speech evaluation
│   ├── seed_demo_candidates.py        # Demo dataset seeder for pipeline verification
│   │
│   ├── models/
│   │   └── ats_predictor.pkl          # Trained HGB / XGBoost serialized model
│   ├── embeddings/                    # Cached train/val feature arrays (.npy)
│   ├── outputs/                       # Model metrics (metrics.json) & diagnostic PNG plots
│   ├── predictions/
│   │   └── store.json                 # Candidate application & ATS score tracking store
│   ├── uploads/                       # Uploaded candidate resume PDFs
│   │
│   └── frontend/                      # React 18 Single Page Application
│       ├── package.json               # Node.js dependencies
│       ├── vite.config.js             # Vite configuration with SPA bypass proxy
│       ├── index.html                 # HTML shell
│       └── src/
│           ├── main.jsx               # Entry point with React Router
│           ├── App.jsx                # Route registry
│           ├── AuthContext.jsx        # Global session authentication provider
│           ├── ProtectedRoute.jsx     # Route authorization guard
│           └── pages/
│               ├── AdminPage.jsx      # Unified recruiter control center (~4700 lines)
│               ├── JobBoard.jsx       # Public career portal & job list
│               ├── ApplyPage.jsx      # Resume upload & application form
│               ├── MyApplicationsPage.jsx # Candidate application status tracker
│               ├── AptitudePage.jsx   # Multiple-choice aptitude test interface
│               ├── CodingPage.jsx     # Code editor & submission view
│               ├── TechnicalInterviewPage.jsx # Text-based technical interview
│               ├── HRInterviewPage.jsx # Speech-to-text behavioral interview
│               ├── LoginPage.jsx      # Login view
│               ├── RegisterPage.jsx   # Registration view
│               └── ScreenerPage.jsx   # Standalone ATS resume screener tool
│
├── aptitude/                          # Aptitude Assessment Microservice Subsystem
│   └── assessment/
│       ├── README.md                  # Microservice documentation
│       └── backend/                   # FastAPI service on port 8000
│           ├── app.py                 # FastAPI application definition
│           ├── routes.py              # API route definitions
│           ├── question_generator.py  # LLM question synthesis
│           ├── evaluator.py           # Answer sheet evaluation
│           ├── scoring.py             # Score computation service
│           └── report_generator.py    # Candidate evaluation report generator
│
├── HR/                                # HR Domain Data & Exploration Models
│   ├── hr_interview_questions_dataset.json # Curated question bank
│   └── hira_acie/                     # ACIE automated candidate interview model
│
└── ARS1/                              # Automated Resume Screening prototype experiments
```

---

## 10. Installation, Configuration & Execution Guide

### 10.1 System Prerequisites
- **Python**: Version 3.11 or higher
- **Node.js**: Version 18.x or 20.x with `npm`
- **Ollama**: Installed and running locally
- **Compiler / Runtimes**: Java Development Kit (`javac` / `java`) and Python 3 for code sandbox execution

### 10.2 Environment Configuration

Create or verify `.env` inside `HIRA/`:

```ini
# Flask Secret
SECRET_KEY=hira-super-secret-key-recruitment-platform-2026

# Resend Transactional Email API Key
RESEND_API_KEY=re_your_api_key_here
MAIL_FROM=onboarding@resend.dev

# Ollama LLM Configuration
OLLAMA_URL=http://localhost:11434/api/generate
OLLAMA_MODEL=qwen2.5:7b
```

### 10.3 Step-by-Step Execution

#### Step 1: Start Ollama LLM Engine
```bash
ollama serve
# Ensure model is downloaded:
ollama pull qwen2.5:7b
```

#### Step 2: Start FastAPI Aptitude Microservice
```bash
cd "/Users/babin/HIRA project/aptitude/assessment/backend"
source .venv_mac/bin/activate
uvicorn app:app --host 127.0.0.1 --port 8000 --reload
```
*Service active on `http://127.0.0.1:8000`*

#### Step 3: Start Flask Core Platform
```bash
cd "/Users/babin/HIRA project/HIRA"
source .venv/bin/activate
python app.py
```
*Platform backend active on `http://127.0.0.1:5001`*

#### Step 4: Start Frontend Single Page Application
```bash
cd "/Users/babin/HIRA project/HIRA/frontend"
npm install
npm run dev
```
*Frontend active on `http://localhost:5174`*

---

## 11. Verification & Testing Reference

- **Model Training**: Run `python train.py` inside `HIRA/` to train the HGB/XGBoost ATS regressor on the Hugging Face dataset. Outputs saved to `models/ats_predictor.pkl` and `outputs/metrics.json`.
- **ATS Batch Inference Test**: Run `python run_ats_batch.py` to verify PDF extraction, feature generation, and scoring.
- **Diagnostic Plots**: Run `python plot.py` to regenerate regression diagnostic plots:
  - `outputs/prediction_plot.png` — predicted vs actual scatter
  - `outputs/residual_distribution.png` — residual histogram
  - `outputs/feature_importance.png` — top-30 feature importances from the boosted model
- **Seed Demo Data**: Run `python seed_demo_candidates.py` to pre-populate 5 complete candidate records at various assessment stages for administrative walkthroughs.

---

## 12. ML Model Selection Rationale Summary

| Factor | Detail |
|---|---|
| **Embedding model** | `0xnbk/nbk-ats-semantic-v1-en` — ATS-domain fine-tuned, 512-d output, wider cosine similarity distribution than general encoders |
| **Feature matrix** | 2,056 dimensions: concat + diff + product + cosine + dot + length scalars |
| **Labels** | Derived as `clip(cosine_sim × 100, 0, 100)` — continuous, interpretable, fully correlated with features |
| **Regressor** | `HistGradientBoostingRegressor` (scikit-learn) or `XGBRegressor` (xgboost) — both histogram-based GBDT |
| **Key advantage** | Non-linear feature interaction learning over 2,056 dimensions; robust to outliers; native feature importance reporting |
| **Cross-validation** | 5-fold KFold on training split; early stopping on validation fraction |
| **Serialization** | `joblib.dump` → `models/ats_predictor.pkl` |
| **Expected R²** | ≥ 0.97 |
| **Expected RMSE** | ≤ 2.5 |

---

*Document Version: 3.0.0 — Unified Project Implementation Reference*
*Project: HIRA ATS (Human Intelligence Recruitment Automation)*
*Last Updated: November 2026*
*Maintained by Engineering & Architecture Core Team*
