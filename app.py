"""Flask API — HIRA ATS with multi-job-opening support."""
from __future__ import annotations

import json
import os
import sys
import uuid
from datetime import datetime, timezone


def _as_naive_utc(dt):
    """Strip tzinfo so a tz-aware datetime can be compared with naive DB datetimes.
    SQLite stores datetimes without timezone; all comparisons must use naive datetimes.
    """
    if dt is None:
        return None
    return dt.replace(tzinfo=None) if dt.tzinfo is not None else dt


def _utcnow():
    """Return current UTC time as a *naive* datetime (no tzinfo), matching SQLite storage."""
    return datetime.utcnow()
from pathlib import Path

from dotenv import load_dotenv
load_dotenv(Path(__file__).resolve().parent / ".env", override=False)

import resend

from flask import Flask, jsonify, request, session
from flask.wrappers import Response
from flask_sqlalchemy import SQLAlchemy
from flask_bcrypt import Bcrypt
from werkzeug.utils import secure_filename

sys.path.insert(0, str(Path(__file__).resolve().parent))
from inference import predict_ats_score

# ─────────────────────────────────────────────────────────────
# App setup
# ─────────────────────────────────────────────────────────────
BASE_DIR = Path(__file__).resolve().parent

app = Flask(__name__)
app.config["SECRET_KEY"]                  = os.environ.get("SECRET_KEY", "hira-secret-change-in-prod-2024")
app.config["MAX_CONTENT_LENGTH"]          = 10 * 1024 * 1024  # 10 MB
app.config["SQLALCHEMY_DATABASE_URI"]     = f"sqlite:///{BASE_DIR / 'hira.db'}"
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False

resend.api_key = os.environ.get("RESEND_API_KEY", "")
MAIL_FROM      = os.environ.get("MAIL_FROM", "onboarding@resend.dev")

db     = SQLAlchemy(app)
bcrypt = Bcrypt(app)

ALLOWED_EXTENSIONS = {"pdf", "txt"}
PREDICTIONS_DIR    = BASE_DIR / "predictions"
PREDICTIONS_DIR.mkdir(exist_ok=True)
STORE_FILE  = PREDICTIONS_DIR / "store.json"
UPLOADS_DIR = BASE_DIR / "uploads"
UPLOADS_DIR.mkdir(exist_ok=True)

RESULT_PENDING           = "pending"
RESULT_SHORTLISTED       = "shortlisted"
RESULT_FURTHER_SHORTLIST = "further_shortlisted"
RESULT_REJECTED          = "rejected"

# ─────────────────────────────────────────────────────────────
# Models
# ─────────────────────────────────────────────────────────────

class User(db.Model):
    __tablename__ = "users"
    id            = db.Column(db.Integer, primary_key=True)
    email         = db.Column(db.String(256), unique=True, nullable=False)
    password_hash = db.Column(db.String(256), nullable=False)
    is_admin      = db.Column(db.Boolean, default=False, nullable=False)
    created_at    = db.Column(db.DateTime, default=_utcnow)

    def set_password(self, pw: str) -> None:
        self.password_hash = bcrypt.generate_password_hash(pw).decode()

    def check_password(self, pw: str) -> bool:
        return bcrypt.check_password_hash(self.password_hash, pw)

    def to_dict(self) -> dict:
        return {"id": self.id, "email": self.email,
                "is_admin": self.is_admin,
                "created_at": self.created_at.isoformat() if self.created_at else None}


class JobOpening(db.Model):
    """Each row is one job posting created by the admin."""
    __tablename__ = "job_openings"
    id          = db.Column(db.String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    title       = db.Column(db.String(512), nullable=False)
    department  = db.Column(db.String(256), default="")
    location    = db.Column(db.String(256), default="")
    description = db.Column(db.Text,        nullable=False)
    threshold   = db.Column(db.Float,       default=75.0)
    is_open     = db.Column(db.Boolean,     default=True)
    # Aptitude test settings (admin configures per-job)
    aptitude_enabled   = db.Column(db.Boolean, default=False)
    aptitude_tags      = db.Column(db.String(512), default="")   # CSV of CF tags
    aptitude_difficulty= db.Column(db.String(32),  default="easy")
    aptitude_count     = db.Column(db.Integer,      default=25)   # MCQ count
    # Test windows (ISO8601 timestamps, nullable)
    test_open_at         = db.Column(db.DateTime, nullable=True)   # earliest login
    test_close_at        = db.Column(db.DateTime, nullable=True)   # latest login
    aptitude_deadline_at = db.Column(db.DateTime, nullable=True)   # latest completion
    # Cutoff for further shortlisting after window closes (percentage)
    further_shortlist_cutoff = db.Column(db.Float, default=0.0)
    aptitude_window_closed = db.Column(db.Boolean, default=False)
    # Coding round settings
    coding_enabled       = db.Column(db.Boolean, default=False)
    coding_difficulty    = db.Column(db.String(32),  default="easy")   # easy/medium/hard
    coding_problem_count = db.Column(db.Integer,      default=3)
    coding_tags          = db.Column(db.String(512), default="")        # CSV of CF problem tags
    coding_open_at       = db.Column(db.DateTime, nullable=True)
    coding_close_at      = db.Column(db.DateTime, nullable=True)
    # Per-difficulty problem counts and scoring weights
    easy_count      = db.Column(db.Integer, default=1)
    medium_count    = db.Column(db.Integer, default=1)
    hard_count      = db.Column(db.Integer, default=1)
    easy_weight     = db.Column(db.Float,   default=1.0)   # pts per easy solved
    medium_weight   = db.Column(db.Float,   default=2.0)   # pts per medium solved
    hard_weight     = db.Column(db.Float,   default=3.0)   # pts per hard solved
    # Technical interview settings
    technical_enabled  = db.Column(db.Boolean,  default=False)
    technical_open_at  = db.Column(db.DateTime, nullable=True)
    technical_close_at = db.Column(db.DateTime, nullable=True)
    technical_topics   = db.Column(db.String(512), default="")   # CSV e.g. "OS,DBMS,CN,SD,Python"
    technical_q_count  = db.Column(db.Integer,  default=10)      # questions per session
    # HR interview settings
    hr_enabled      = db.Column(db.Boolean,  default=False)
    hr_open_at      = db.Column(db.DateTime, nullable=True)
    hr_close_at     = db.Column(db.DateTime, nullable=True)
    hr_q_count      = db.Column(db.Integer,  default=8)          # HR questions per session
    created_at  = db.Column(db.DateTime,    default=_utcnow)
    updated_at  = db.Column(db.DateTime,    default=_utcnow,
                             onupdate=_utcnow)

    def to_dict(self, admin: bool = False) -> dict:
        d = {
            "id":          self.id,
            "title":       self.title,
            "department":  self.department or "",
            "location":    self.location or "",
            "description": self.description,
            "is_open":     self.is_open,
            "created_at":  _iso_utc(self.created_at),
            "updated_at":  _iso_utc(self.updated_at),
            "aptitude_enabled":  self.aptitude_enabled,
            "coding_enabled":    self.coding_enabled,
            "technical_enabled": self.technical_enabled,
            "hr_enabled":        self.hr_enabled,
        }
        if admin:
            d["threshold"]           = self.threshold
            d["aptitude_tags"]       = self.aptitude_tags or ""
            d["aptitude_difficulty"] = self.aptitude_difficulty or "easy"
            d["aptitude_count"]      = self.aptitude_count or 25
            d["test_open_at"]         = _iso_utc(self.test_open_at)
            d["test_close_at"]        = _iso_utc(self.test_close_at)
            d["aptitude_deadline_at"] = _iso_utc(self.aptitude_deadline_at)
            d["further_shortlist_cutoff"] = float(self.further_shortlist_cutoff or 0.0)
            d["aptitude_window_closed"]   = bool(self.aptitude_window_closed)
            # Coding round
            d["coding_difficulty"]    = self.coding_difficulty or "easy"
            d["coding_problem_count"] = self.coding_problem_count or 3
            d["coding_tags"]          = self.coding_tags or ""
            d["coding_open_at"]       = _iso_utc(self.coding_open_at)
            d["coding_close_at"]      = _iso_utc(self.coding_close_at)
            d["easy_count"]           = self.easy_count   or 1
            d["medium_count"]         = self.medium_count or 1
            d["hard_count"]           = self.hard_count   or 1
            d["easy_weight"]          = float(self.easy_weight   or 1.0)
            d["medium_weight"]        = float(self.medium_weight or 2.0)
            d["hard_weight"]          = float(self.hard_weight   or 3.0)
            # Technical interview
            d["technical_enabled"]  = bool(self.technical_enabled)
            d["technical_open_at"]  = _iso_utc(self.technical_open_at)
            d["technical_close_at"] = _iso_utc(self.technical_close_at)
            d["technical_topics"]   = self.technical_topics  or ""
            d["technical_q_count"]  = self.technical_q_count or 10
            # HR interview
            d["hr_enabled"]   = bool(self.hr_enabled)
            d["hr_open_at"]   = _iso_utc(self.hr_open_at)
            d["hr_close_at"]  = _iso_utc(self.hr_close_at)
            d["hr_q_count"]   = self.hr_q_count or 8
        return d





class AptitudeSession(db.Model):
    """One row per candidate aptitude test attempt, keyed by a secret token."""
    __tablename__ = "aptitude_sessions"

    id              = db.Column(db.String(36), primary_key=True,
                                default=lambda: str(uuid.uuid4()))
    token           = db.Column(db.String(64), unique=True, nullable=False,
                                default=lambda: uuid.uuid4().hex)
    prediction_id   = db.Column(db.String(36), nullable=False)   # links to store.json record
    job_id          = db.Column(db.String(36), nullable=False)
    candidate_email = db.Column(db.String(256), default="")
    candidate_name  = db.Column(db.String(512), default="")
    problems_json   = db.Column(db.Text, default="[]")
    test_cases_json = db.Column(db.Text, default="{}")
    evaluations_json= db.Column(db.Text, default="[]")
    score           = db.Column(db.Float, nullable=True)
    status          = db.Column(db.String(32), default="pending")
    # "pending" → not started  |  "started" → in progress
    # "submitted" → final      |  "expired" → time ran out
    started_at           = db.Column(db.DateTime, nullable=True)
    submitted_at         = db.Column(db.DateTime, nullable=True)
    completion_deadline_at = db.Column(db.DateTime, nullable=True)  # hard per-session cutoff
    created_at      = db.Column(db.DateTime,
                                default=_utcnow)

    def to_dict(self, include_problems: bool = False) -> dict:
        d = {
            "id":              self.id,
            "token":           self.token,
            "prediction_id":   self.prediction_id,
            "job_id":          self.job_id,
            "candidate_email": self.candidate_email,
            "candidate_name":  self.candidate_name,
            "score":           self.score,
            "status":          self.status,
            "started_at":               _iso_utc(self.started_at),
            "submitted_at":             _iso_utc(self.submitted_at),
            "completion_deadline_at":   _iso_utc(self.completion_deadline_at),
            "created_at":               _iso_utc(self.created_at),
        }
        if include_problems:
            try:
                d["problems"] = json.loads(self.problems_json or "[]")
            except Exception:
                d["problems"] = []
        return d



# ─────────────────────────────────────────────────────────────
# Coding Round Session model
# ─────────────────────────────────────────────────────────────

class TechnicalInterviewSession(db.Model):
    """One row per candidate technical interview invitation."""
    __tablename__ = "technical_interview_sessions"

    id              = db.Column(db.String(36), primary_key=True,
                                default=lambda: str(uuid.uuid4()))
    token           = db.Column(db.String(64), unique=True, nullable=False,
                                default=lambda: uuid.uuid4().hex)
    prediction_id   = db.Column(db.String(36), nullable=False)
    job_id          = db.Column(db.String(36), nullable=False)
    candidate_email = db.Column(db.String(256), default="")
    candidate_name  = db.Column(db.String(512), default="")
    language        = db.Column(db.String(64),  default="")    # chosen by candidate
    questions_json  = db.Column(db.Text, default="[]")         # [{id,topic,question,max_score,...}]
    answers_json    = db.Column(db.Text, default="[]")         # [{id,answer,score,feedback,...}]
    score           = db.Column(db.Float, nullable=True)       # 0-100 overall percentage
    status          = db.Column(db.String(32), default="invited")
    # invited | started | submitted
    email_sent_at   = db.Column(db.DateTime, nullable=True)
    started_at      = db.Column(db.DateTime, nullable=True)
    submitted_at    = db.Column(db.DateTime, nullable=True)
    created_at      = db.Column(db.DateTime, default=_utcnow)

    def to_dict(self) -> dict:
        try:
            questions = json.loads(self.questions_json or "[]")
        except Exception:
            questions = []
        try:
            answers = json.loads(self.answers_json or "[]")
        except Exception:
            answers = []
        return {
            "id":              self.id,
            "token":           self.token,
            "prediction_id":   self.prediction_id,
            "job_id":          self.job_id,
            "candidate_email": self.candidate_email,
            "candidate_name":  self.candidate_name,
            "language":        self.language,
            "questions":       questions,
            "answers":         answers,
            "score":           self.score,
            "status":          self.status,
            "email_sent_at":   _iso_utc(self.email_sent_at),
            "started_at":      _iso_utc(self.started_at),
            "submitted_at":    _iso_utc(self.submitted_at),
            "created_at":      _iso_utc(self.created_at),
        }


class CodingRoundSession(db.Model):
    """One row per candidate coding round invitation / result."""
    __tablename__ = "coding_round_sessions"

    id              = db.Column(db.String(36), primary_key=True,
                                default=lambda: str(uuid.uuid4()))
    prediction_id   = db.Column(db.String(36), nullable=False)
    job_id          = db.Column(db.String(36), nullable=False)
    candidate_email = db.Column(db.String(256), default="")
    candidate_name  = db.Column(db.String(512), default="")
    cf_handle       = db.Column(db.String(128), default="")       # Codeforces username (submitted by candidate)
    problems_json   = db.Column(db.Text, default="[]")            # list of {contestId, index, title, url, difficulty}
    score           = db.Column(db.Float,  nullable=True)         # % solved (solved/total*100)
    problems_solved = db.Column(db.Integer, default=0)
    total_problems  = db.Column(db.Integer, default=0)
    easy_solved     = db.Column(db.Integer, default=0)
    medium_solved   = db.Column(db.Integer, default=0)
    hard_solved     = db.Column(db.Integer, default=0)
    weighted_score  = db.Column(db.Float,  nullable=True)         # weighted points score (0–100)
    disqualified    = db.Column(db.Boolean, default=False)
    status          = db.Column(db.String(32), default="invited") # invited|handle_set|results_fetched|expired|disqualified
    email_sent_at   = db.Column(db.DateTime, nullable=True)
    submitted_at    = db.Column(db.DateTime, nullable=True)       # when handle was submitted
    result_json     = db.Column(db.Text, default="{}")            # raw CF API user.status results
    created_at      = db.Column(db.DateTime,
                                default=_utcnow)

    def to_dict(self) -> dict:
        problems = []
        try:
            problems = json.loads(self.problems_json or "[]")
        except Exception:
            pass
        return {
            "id":              self.id,
            "prediction_id":   self.prediction_id,
            "job_id":          self.job_id,
            "candidate_email": self.candidate_email,
            "candidate_name":  self.candidate_name,
            "cf_handle":       self.cf_handle,
            "problems":        problems,
            "score":           self.score,
            "problems_solved": self.problems_solved,
            "total_problems":  self.total_problems,
            "easy_solved":     self.easy_solved   or 0,
            "medium_solved":   self.medium_solved or 0,
            "hard_solved":     self.hard_solved   or 0,
            "weighted_score":  self.weighted_score,
            "disqualified":    bool(self.disqualified),
            "status":          self.status,
            "email_sent_at":   _iso_utc(self.email_sent_at),
            "submitted_at":    _iso_utc(self.submitted_at),
            "created_at":      _iso_utc(self.created_at),
        }


class HRInterviewSession(db.Model):
    """One row per candidate HR interview invitation."""
    __tablename__ = "hr_interview_sessions"

    id              = db.Column(db.String(36), primary_key=True,
                                default=lambda: str(uuid.uuid4()))
    token           = db.Column(db.String(64), unique=True, nullable=False,
                                default=lambda: uuid.uuid4().hex)
    prediction_id   = db.Column(db.String(36), nullable=False)
    job_id          = db.Column(db.String(36), nullable=False)
    candidate_email = db.Column(db.String(256), default="")
    candidate_name  = db.Column(db.String(512), default="")
    candidate_role  = db.Column(db.String(256), default="")
    candidate_exp   = db.Column(db.String(64),  default="")
    questions_json  = db.Column(db.Text, default="[]")   # [{id,type,category,question,hint,max_score}]
    answers_json    = db.Column(db.Text, default="[]")   # [{id,answer,score,max_score,feedback,competencies}]
    score           = db.Column(db.Float, nullable=True)  # 0-100 overall percentage
    status          = db.Column(db.String(32), default="invited")
    # invited | started | submitted
    email_sent_at   = db.Column(db.DateTime, nullable=True)
    started_at      = db.Column(db.DateTime, nullable=True)
    submitted_at    = db.Column(db.DateTime, nullable=True)
    created_at      = db.Column(db.DateTime, default=_utcnow)

    def to_dict(self) -> dict:
        try:
            questions = json.loads(self.questions_json or "[]")
        except Exception:
            questions = []
        try:
            answers = json.loads(self.answers_json or "[]")
        except Exception:
            answers = []
        return {
            "id":              self.id,
            "token":           self.token,
            "prediction_id":   self.prediction_id,
            "job_id":          self.job_id,
            "candidate_email": self.candidate_email,
            "candidate_name":  self.candidate_name,
            "candidate_role":  self.candidate_role,
            "candidate_exp":   self.candidate_exp,
            "questions":       questions,
            "answers":         answers,
            "score":           self.score,
            "status":          self.status,
            "email_sent_at":   _iso_utc(self.email_sent_at),
            "started_at":      _iso_utc(self.started_at),
            "submitted_at":    _iso_utc(self.submitted_at),
            "created_at":      _iso_utc(self.created_at),
        }


# ─────────────────────────────────────────────────────────────
# DB init
# ─────────────────────────────────────────────────────────────

def init_db() -> None:
    with app.app_context():
        db.create_all()


# ─────────────────────────────────────────────────────────────
# Auth helpers
# ─────────────────────────────────────────────────────────────

def allowed_file(filename: str) -> bool:
    return "." in filename and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS

def current_user_id() -> int | None:
    return session.get("user_id")

def require_login():
    if not current_user_id():
        return jsonify({"error": "Authentication required"}), 401
    return None

def require_admin():
    uid = current_user_id()
    if not uid:
        return jsonify({"error": "Authentication required"}), 401
    u = db.session.get(User, uid)
    if not u or not u.is_admin:
        return jsonify({"error": "Admin access required"}), 403
    return None


# ─────────────────────────────────────────────────────────────
# Prediction store helpers
# ─────────────────────────────────────────────────────────────

def _load_store() -> list[dict]:
    if not STORE_FILE.exists():
        return []
    try:
        with STORE_FILE.open("r", encoding="utf-8") as fh:
            data = json.load(fh)
            return data if isinstance(data, list) else []
    except (json.JSONDecodeError, OSError):
        return []

def _save_store(records: list[dict]) -> None:
    with STORE_FILE.open("w", encoding="utf-8") as fh:
        json.dump(records, fh, indent=2, ensure_ascii=False)

def _append_prediction(record: dict) -> None:
    records = _load_store()
    records.insert(0, record)
    _save_store(records)

def _parse_dt_iso(s) -> datetime | None:
    """Parse an ISO8601 datetime string (with or without timezone). Returns UTC-aware datetime or None."""
    if not s:
        return None
    try:
        if isinstance(s, datetime):
            dt = s
        else:
            text = str(s).strip()
            if not text:
                return None
            if text.endswith("Z"):
                text = text[:-1] + "+00:00"
            dt = datetime.fromisoformat(text)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.astimezone(timezone.utc)
    except (TypeError, ValueError):
        return None


def _format_dt_for_email(dt: datetime | None) -> str:
    if not dt:
        return ""
    # Friendly human-readable format — UTC to keep dates unambiguous with candidates worldwide
    return dt.strftime("%A, %d %B %Y · %I:%M %p UTC")


def _make_aware(dt) -> datetime | None:
    """Return dt as a UTC-aware datetime. If naive, attach UTC. If None, return None."""
    if dt is None:
        return None
    if isinstance(dt, datetime) and dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def _naive_utc(dt) -> datetime | None:
    """Return dt as a naive UTC datetime for DB comparisons.
    Strips tzinfo if present; returns None if dt is None."""
    if dt is None:
        return None
    if isinstance(dt, datetime) and dt.tzinfo is not None:
        return dt.replace(tzinfo=None)
    return dt


def _iso_utc(dt) -> str | None:
    """Serialize a datetime to an ISO-8601 string with an explicit 'Z' UTC suffix.
    Naive datetimes are assumed to be UTC (as stored by the app).
    Returns None if dt is None."""
    if dt is None:
        return None
    s = dt.isoformat()
    # Strip any existing +00:00 offset then append Z for unambiguous UTC
    if s.endswith("+00:00"):
        s = s[:-6]
    return s + "Z"


def _window_status_for_job(job: JobOpening, now: datetime) -> str:
    """Return: 'not_open' | 'open' | 'login_closed' | 'completed' | 'no_window'.
    ``now`` must be a naive UTC datetime (matching SQLite storage).
    """
    open_dt  = _naive_utc(job.test_open_at)
    close_dt = _naive_utc(job.test_close_at)
    dead_dt  = _naive_utc(job.aptitude_deadline_at)
    if not open_dt and not close_dt and not dead_dt:
        return "no_window"
    if dead_dt and now >= dead_dt:
        return "completed"
    if open_dt and now < open_dt:
        return "not_open"
    if close_dt and now >= close_dt:
        return "login_closed"
    return "open"


def _compute_stats(records: list[dict]) -> dict:
    if not records:
        return {"total": 0, "shortlisted": 0, "rejected": 0, "pending": 0,
                "further_shortlisted": 0,
                "shortlist_rate": 0.0, "avg_score": 0.0, "max_score": 0.0, "min_score": 0.0}
    scores      = [r["score"] for r in records if isinstance(r.get("score"), (int, float))]
    shortlisted = sum(1 for r in records if r.get("result_status") == RESULT_SHORTLISTED)
    rejected    = sum(1 for r in records if r.get("result_status") == RESULT_REJECTED)
    pending     = sum(1 for r in records if (r.get("result_status") or RESULT_PENDING) == RESULT_PENDING)
    further     = sum(1 for r in records if r.get("result_status") == RESULT_FURTHER_SHORTLIST)
    return {
        "total": len(records), "shortlisted": shortlisted, "rejected": rejected, "pending": pending,
        "further_shortlisted": further,
        "shortlist_rate": round((shortlisted + further) / len(records) * 100, 2),
        "avg_score": round(sum(scores) / len(scores), 2) if scores else 0.0,
        "max_score": round(max(scores), 2) if scores else 0.0,
        "min_score": round(min(scores), 2) if scores else 0.0,
    }


def _strip_score(r: dict) -> dict:
    return {k: v for k, v in r.items()
            if k not in ("score", "ats_status", "threshold", "job_description_preview", "aptitude_score")}


# ─────────────────────────────────────────────────────────────
# Email helpers (Resend)
# ─────────────────────────────────────────────────────────────

def _send_shortlist_email(to_email: str, candidate_name: str,
                          job_title: str,
                          aptitude_link: str = "",
                          test_open_at: datetime | None = None,
                          test_close_at: datetime | None = None,
                          aptitude_deadline_at: datetime | None = None) -> bool:
    if not resend.api_key or not to_email:
        return False
    try:
        name = candidate_name or "Candidate"
        role = job_title or "the advertised position"

        # Build optional window-information block
        window_lines = []
        if test_open_at:
            window_lines.append(
                f"<tr><td style='padding:6px 10px;color:#94a3b8;font-size:13px;'>Test window opens</td>"
                f"<td style='padding:6px 10px;color:#e2e8f0;font-size:13.5px;font-weight:700;'>"
                f"🕒 {_format_dt_for_email(test_open_at)}</td></tr>"
            )
        if test_close_at:
            window_lines.append(
                f"<tr><td style='padding:6px 10px;color:#94a3b8;font-size:13px;'>Last login (start) time</td>"
                f"<td style='padding:6px 10px;color:#f87171;font-size:13.5px;font-weight:700;'>"
                f"⏰ {_format_dt_for_email(test_close_at)}</td></tr>"
            )
        if aptitude_deadline_at:
            window_lines.append(
                f"<tr><td style='padding:6px 10px;color:#94a3b8;font-size:13px;'>Must be completed by</td>"
                f"<td style='padding:6px 10px;color:#fbbf24;font-size:13.5px;font-weight:700;'>"
                f"🏁 {_format_dt_for_email(aptitude_deadline_at)}</td></tr>"
            )
        window_block = ""
        if window_lines:
            window_block = f"""
      <div style="margin:18px 0 0;text-align:left;">
        <p style="margin:0 0 8px;font-size:13px;color:#94a3b8;font-weight:700;
                  letter-spacing:0.3px;">TEST SCHEDULE</p>
        <table style="width:100%;border-collapse:collapse;
                      background:rgba(15,23,42,0.55);border-radius:10px;overflow:hidden;">
          <tbody>
            {''.join(window_lines)}
          </tbody>
        </table>
      </div>"""

        # Build optional aptitude test CTA block
        aptitude_block = ""
        if aptitude_link:
            aptitude_block = f"""
    <div style="background:rgba(99,102,241,0.1);border:1px solid rgba(99,102,241,0.35);
                border-radius:12px;padding:20px 24px;margin-bottom:24px;text-align:center;">
      <p style="margin:0 0 6px;font-size:15px;color:#e2e8f0;font-weight:800;">
        📝 Next Step — Aptitude Assessment</p>
      <p style="margin:0 0 16px;font-size:13.5px;color:#94a3b8;line-height:1.6;">
        As part of our selection process, please complete a short
        <strong style="color:#c7d2fe;">MCQ aptitude test</strong> (logical reasoning,
        quantitative &amp; analytical thinking). It takes approximately
        <strong style="color:#c7d2fe;">15–30 minutes</strong>.</p>
      <a href="{aptitude_link}"
         style="display:inline-block;background:linear-gradient(135deg,#6366f1,#8b5cf6);
                color:#fff;text-decoration:none;border-radius:10px;padding:13px 32px;
                font-weight:700;font-size:14.5px;letter-spacing:0.3px;
                box-shadow:0 6px 20px rgba(99,102,241,0.4);">
        Start Aptitude Test →
      </a>
      {window_block}
      <p style="margin:18px 0 0;font-size:12px;color:#475569;line-height:1.6;">
        This link is <strong style="color:#94a3b8;">personal</strong> — do not share it.<br/>
        Your score will be recorded and reviewed by the hiring team.
      </p>
    </div>"""

        resend.Emails.send({
            "from": MAIL_FROM,
            "to":   [to_email],
            "subject": f"🎉 Congratulations! You've been shortlisted — {role}",
            "html": f"""
<div style="font-family:sans-serif;max-width:560px;margin:0 auto;background:#0f172a;
            color:#e2e8f0;border-radius:16px;overflow:hidden;">
  <div style="background:linear-gradient(135deg,#1e1b4b,#312e81);
              padding:32px 36px;text-align:center;">
    <div style="display:inline-block;background:linear-gradient(135deg,#6366f1,#8b5cf6);
                border-radius:14px;padding:12px 20px;font-size:28px;font-weight:900;
                color:#fff;letter-spacing:-0.5px;">HIRA ATS</div>
  </div>
  <div style="padding:36px;">
    <div style="font-size:48px;text-align:center;margin-bottom:16px;">🎉</div>
    <h1 style="font-size:22px;font-weight:800;color:#4ade80;text-align:center;margin:0 0 8px;">
      Congratulations, {name}!</h1>
    <p style="text-align:center;color:#94a3b8;font-size:14px;margin:0 0 28px;">
      Your application has been reviewed by our hiring team.</p>
    <div style="background:rgba(34,197,94,0.08);border:1px solid rgba(34,197,94,0.3);
                border-radius:12px;padding:20px 24px;margin-bottom:24px;">
      <p style="margin:0 0 8px;font-size:14px;color:#e2e8f0;">
        You have been <strong style="color:#4ade80;">SHORTLISTED</strong> for:</p>
      <p style="margin:0;font-size:18px;font-weight:700;color:#f8fafc;">{role}</p>
    </div>
    {aptitude_block}
    <p style="font-size:14px;color:#94a3b8;line-height:1.6;margin:0 0 24px;">
      Our recruitment team will be in touch with you shortly to discuss next steps.</p>
    <div style="border-top:1px solid #1e293b;padding-top:20px;text-align:center;
                font-size:12px;color:#475569;">
      HIRA Recruitment Platform · Do not reply to this automated email.</div>
  </div>
</div>""",
        })
        return True
    except Exception:
        return False


def _send_rejection_email(to_email: str, candidate_name: str, job_title: str) -> bool:
    if not resend.api_key or not to_email:
        return False
    try:
        name = candidate_name or "Candidate"
        role = job_title or "the advertised position"
        resend.Emails.send({
            "from": MAIL_FROM,
            "to":   [to_email],
            "subject": f"Application Update — {role}",
            "html": f"""
<div style="font-family:sans-serif;max-width:560px;margin:0 auto;background:#0f172a;
            color:#e2e8f0;border-radius:16px;overflow:hidden;">
  <div style="background:linear-gradient(135deg,#1e1b4b,#312e81);
              padding:32px 36px;text-align:center;">
    <div style="display:inline-block;background:linear-gradient(135deg,#6366f1,#8b5cf6);
                border-radius:14px;padding:12px 20px;font-size:28px;font-weight:900;
                color:#fff;letter-spacing:-0.5px;">HIRA ATS</div>
  </div>
  <div style="padding:36px;">
    <h1 style="font-size:20px;font-weight:800;color:#f8fafc;margin:0 0 8px;">
      Dear {name},</h1>
    <p style="color:#94a3b8;font-size:14px;margin:0 0 24px;">
      Thank you for applying for <strong style="color:#e2e8f0;">{role}</strong>.</p>
    <div style="background:rgba(239,68,68,0.07);border:1px solid rgba(239,68,68,0.25);
                border-radius:12px;padding:18px 22px;margin-bottom:24px;">
      <p style="margin:0;font-size:14px;color:#cbd5e1;line-height:1.6;">
        After careful review, we regret that your application has
        <strong style="color:#f87171;">not been selected</strong> to proceed at this time.</p>
    </div>
    <p style="font-size:14px;color:#94a3b8;line-height:1.6;">
      We encourage you to apply for future openings that match your profile.</p>
    <div style="border-top:1px solid #1e293b;padding-top:20px;text-align:center;
                font-size:12px;color:#475569;margin-top:24px;">
      HIRA Recruitment Platform · Do not reply to this automated email.</div>
  </div>
</div>""",
        })
        return True
    except Exception:
        return False


def _send_aptitude_rejection_email(
    to_email: str,
    candidate_name: str,
    job_title: str,
    aptitude_score,        # float | None — None means they never submitted
    cutoff_pct: float,
) -> bool:
    """Send a tailored rejection email after aptitude window closes.

    Two variants:
    - Candidate submitted but scored below cutoff → shows their score.
    - Candidate never submitted (expired/pending) → omits score, says window closed.
    """
    if not resend.api_key or not to_email:
        return False
    try:
        name = candidate_name or "Candidate"
        role = job_title or "the advertised position"

        if aptitude_score is not None:
            score_line = f"""
    <div style="background:rgba(239,68,68,0.08);border:1px solid rgba(239,68,68,0.25);
                border-radius:10px;padding:14px 18px;margin:16px 0;text-align:center;">
      <p style="margin:0;font-size:13px;color:#94a3b8;">Your aptitude score</p>
      <p style="margin:4px 0 0;font-size:28px;font-weight:800;color:#f87171;">{aptitude_score:.1f}%</p>
      <p style="margin:4px 0 0;font-size:12px;color:#64748b;">Cutoff required: {cutoff_pct:.0f}%</p>
    </div>"""
            reason_text = (
                f"Unfortunately, your aptitude score did not meet the {cutoff_pct:.0f}% "
                "threshold required to advance to the next round."
            )
        else:
            score_line = ""
            reason_text = (
                "The aptitude test window has now closed. "
                "We did not receive a completed submission from you before the deadline."
            )

        resend.Emails.send({
            "from": MAIL_FROM,
            "to":   [to_email],
            "subject": f"Aptitude Round Update — {role}",
            "html": f"""
<div style="font-family:sans-serif;max-width:560px;margin:0 auto;background:#0f172a;
            color:#e2e8f0;border-radius:16px;overflow:hidden;">
  <div style="background:linear-gradient(135deg,#1e1b4b,#312e81);
              padding:32px 36px;text-align:center;">
    <div style="display:inline-block;background:linear-gradient(135deg,#6366f1,#8b5cf6);
                border-radius:14px;padding:12px 20px;font-size:28px;font-weight:900;
                color:#fff;letter-spacing:-0.5px;">HIRA ATS</div>
  </div>
  <div style="padding:36px;">
    <h1 style="font-size:20px;font-weight:800;color:#f8fafc;margin:0 0 6px;">
      Dear {name},</h1>
    <p style="color:#94a3b8;font-size:14px;margin:0 0 20px;">
      Thank you for taking the aptitude assessment for
      <strong style="color:#e2e8f0;">{role}</strong>.</p>
    <div style="background:rgba(239,68,68,0.07);border:1px solid rgba(239,68,68,0.25);
                border-radius:12px;padding:18px 22px;margin-bottom:20px;">
      <p style="margin:0;font-size:14px;color:#cbd5e1;line-height:1.6;">
        {reason_text}</p>
    </div>
    {score_line}
    <p style="font-size:14px;color:#94a3b8;line-height:1.6;margin:16px 0 0;">
      We appreciate the time you invested and encourage you to apply for future
      openings that match your profile.</p>
    <div style="border-top:1px solid #1e293b;padding-top:20px;text-align:center;
                font-size:12px;color:#475569;margin-top:28px;">
      HIRA Recruitment Platform · Do not reply to this automated email.</div>
  </div>
</div>""",
        })
        return True
    except Exception:
        return False


# ─────────────────────────────────────────────────────────────
# CORS
# ─────────────────────────────────────────────────────────────

@app.after_request
def add_cors_headers(response: Response) -> Response:
    origin = request.headers.get("Origin", "")
    if origin in ("http://localhost:5174", "http://127.0.0.1:5174",
                  "http://localhost:5173", "http://127.0.0.1:5173"):
        response.headers["Access-Control-Allow-Origin"] = origin
    response.headers["Access-Control-Allow-Headers"]     = "Content-Type"
    response.headers["Access-Control-Allow-Methods"]     = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
    response.headers["Access-Control-Allow-Credentials"] = "true"
    return response


# ─────────────────────────────────────────────────────────────
# Auth routes
# ─────────────────────────────────────────────────────────────

@app.route("/auth/register", methods=["POST", "OPTIONS"])
def register() -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    pw    = (data.get("password") or "").strip()
    if not email or not pw:
        return jsonify({"error": "Email and password are required"}), 400
    if len(pw) < 6:
        return jsonify({"error": "Password must be at least 6 characters"}), 400
    if "@" not in email:
        return jsonify({"error": "Invalid email address"}), 400
    if User.query.filter_by(email=email).first():
        return jsonify({"error": "An account with this email already exists"}), 409
    is_first = User.query.count() == 0
    u = User(email=email, is_admin=is_first)
    u.set_password(pw)
    db.session.add(u)
    db.session.commit()
    session["user_id"] = u.id
    return jsonify({"user": u.to_dict()}), 201


@app.route("/auth/login", methods=["POST", "OPTIONS"])
def login() -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").strip().lower()
    pw    = (data.get("password") or "").strip()
    if not email or not pw:
        return jsonify({"error": "Email and password are required"}), 400
    u = User.query.filter_by(email=email).first()
    if not u or not u.check_password(pw):
        return jsonify({"error": "Invalid email or password"}), 401
    session["user_id"] = u.id
    return jsonify({"user": u.to_dict()})


@app.route("/auth/logout", methods=["POST", "OPTIONS"])
def logout() -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    session.pop("user_id", None)
    return jsonify({"ok": True})


@app.route("/auth/me", methods=["GET"])
def me() -> Response:
    uid = current_user_id()
    if not uid: return jsonify({"user": None})
    u = db.session.get(User, uid)
    return jsonify({"user": u.to_dict() if u else None})


# ─────────────────────────────────────────────────────────────
# Job Openings — public read + admin CRUD
# ─────────────────────────────────────────────────────────────

@app.route("/jobs", methods=["GET", "OPTIONS"])
def list_jobs() -> Response:
    """Public: returns open jobs (no threshold). Admin: returns all jobs with threshold + applicant counts."""
    if request.method == "OPTIONS": return jsonify({}), 200
    uid      = current_user_id()
    is_admin = False
    if uid:
        u = db.session.get(User, uid)
        is_admin = u and u.is_admin

    if is_admin:
        jobs    = JobOpening.query.order_by(JobOpening.created_at.desc()).all()
        records = _load_store()

        # Build per-job count maps in one pass — O(n) over predictions
        applicant_count   = {}   # job_id -> total submissions
        shortlisted_count = {}   # job_id -> shortlisted
        rejected_count    = {}   # job_id -> rejected
        further_count     = {}   # job_id -> further_shortlisted

        for r in records:
            jid = r.get("job_id")
            if not jid:
                continue
            applicant_count[jid]   = applicant_count.get(jid, 0) + 1
            if r.get("result_status") == RESULT_SHORTLISTED:
                shortlisted_count[jid] = shortlisted_count.get(jid, 0) + 1
            elif r.get("result_status") == RESULT_REJECTED:
                rejected_count[jid] = rejected_count.get(jid, 0) + 1
            elif r.get("result_status") == RESULT_FURTHER_SHORTLIST:
                further_count[jid] = further_count.get(jid, 0) + 1

        job_list = []
        for j in jobs:
            d = j.to_dict(admin=True)
            total = applicant_count.get(j.id, 0)
            short = shortlisted_count.get(j.id, 0)
            rej   = rejected_count.get(j.id, 0)
            further = further_count.get(j.id, 0)
            d["applicants"]   = total
            d["shortlisted"]  = short
            d["rejected"]     = rejected_count.get(j.id, 0)
            d["further_shortlisted"] = further
            d["pending"]      = max(total - short - rej - further, 0)
            job_list.append(d)

        return jsonify({"jobs": job_list})
    else:
        jobs = JobOpening.query.filter_by(is_open=True).order_by(JobOpening.created_at.desc()).all()
        return jsonify({"jobs": [j.to_dict(admin=False) for j in jobs]})


@app.route("/jobs/<job_id>", methods=["GET", "OPTIONS"])
def get_job(job_id: str) -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    job = db.session.get(JobOpening, job_id)
    if not job: return jsonify({"error": "Job not found"}), 404
    uid      = current_user_id()
    is_admin = False
    if uid:
        u = db.session.get(User, uid)
        is_admin = u and u.is_admin
    if not job.is_open and not is_admin:
        return jsonify({"error": "This position is no longer accepting applications"}), 403
    return jsonify({"job": job.to_dict(admin=is_admin)})


@app.route("/jobs", methods=["POST", "OPTIONS"])
def create_job() -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err
    data = request.get_json(silent=True) or {}
    title = (data.get("title") or "").strip()
    desc  = (data.get("description") or "").strip()
    if not title: return jsonify({"error": "Job title is required"}), 400
    if not desc:  return jsonify({"error": "Job description is required"}), 400
    try:
        threshold = float(data.get("threshold", 75.0))
        threshold = max(0.0, min(100.0, threshold))
    except (TypeError, ValueError):
        return jsonify({"error": "threshold must be a number 0–100"}), 400

    # Window datetimes — accept ISO8601 strings, allow nulls
    test_open_at     = _parse_dt_iso(data.get("test_open_at"))
    test_close_at    = _parse_dt_iso(data.get("test_close_at"))
    aptitude_deadline_at = _parse_dt_iso(data.get("aptitude_deadline_at"))

    # Validation: order must be open < close <= deadline
    if test_open_at and test_close_at and test_close_at <= test_open_at:
        return jsonify({"error": "test_close_at must be after test_open_at"}), 400
    if test_close_at and aptitude_deadline_at and aptitude_deadline_at < test_close_at:
        return jsonify({"error": "aptitude_deadline_at cannot be earlier than test_close_at"}), 400

    try:
        further_cutoff = float(data.get("further_shortlist_cutoff", 0.0))
        further_cutoff = max(0.0, min(100.0, further_cutoff))
    except (TypeError, ValueError):
        further_cutoff = 0.0

    job = JobOpening(
        title              = title,
        department         = (data.get("department") or "").strip(),
        location           = (data.get("location") or "").strip(),
        description        = desc,
        threshold          = threshold,
        is_open            = True,
        aptitude_enabled   = bool(data.get("aptitude_enabled", False)),
        aptitude_tags      = (data.get("aptitude_tags") or "").strip(),
        aptitude_difficulty= (data.get("aptitude_difficulty") or "easy").strip(),
        aptitude_count     = max(10, min(50, int(data.get("aptitude_count", 25)))),
        test_open_at         = test_open_at,
        test_close_at        = test_close_at,
        aptitude_deadline_at = aptitude_deadline_at,
        further_shortlist_cutoff = further_cutoff,
        aptitude_window_closed   = False,
        # Coding round
        coding_enabled       = bool(data.get("coding_enabled", False)),
        coding_difficulty    = (data.get("coding_difficulty") or "easy").strip(),
        coding_problem_count = max(1, min(10, int(data.get("coding_problem_count", 3)))),
        coding_tags          = (data.get("coding_tags") or "").strip(),
        coding_open_at       = _parse_dt_iso(data.get("coding_open_at")),
        coding_close_at      = _parse_dt_iso(data.get("coding_close_at")),
        easy_count    = max(0, min(10, int(data.get("easy_count",   1)))),
        medium_count  = max(0, min(10, int(data.get("medium_count", 1)))),
        hard_count    = max(0, min(10, int(data.get("hard_count",   1)))),
        easy_weight   = max(0.1, float(data.get("easy_weight",   1.0))),
        medium_weight = max(0.1, float(data.get("medium_weight", 2.0))),
        hard_weight   = max(0.1, float(data.get("hard_weight",   3.0))),
        # Technical interview
        technical_enabled  = bool(data.get("technical_enabled", False)),
        technical_open_at  = _parse_dt_iso(data.get("technical_open_at")),
        technical_close_at = _parse_dt_iso(data.get("technical_close_at")),
        technical_topics   = (data.get("technical_topics") or "").strip(),
        technical_q_count  = max(5, min(20, int(data.get("technical_q_count", 10)))),
        # HR interview
        hr_enabled  = bool(data.get("hr_enabled", False)),
        hr_open_at  = _parse_dt_iso(data.get("hr_open_at")),
        hr_close_at = _parse_dt_iso(data.get("hr_close_at")),
        hr_q_count  = max(4, min(15, int(data.get("hr_q_count", 8)))),
    )
    db.session.add(job)
    db.session.commit()
    return jsonify({"job": job.to_dict(admin=True)}), 201



@app.route("/jobs/<job_id>", methods=["PUT", "PATCH", "OPTIONS"])
def update_job(job_id: str) -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err
    job = db.session.get(JobOpening, job_id)
    if not job: return jsonify({"error": "Job not found"}), 404
    data = request.get_json(silent=True) or {}
    if "title"       in data: job.title       = str(data["title"]).strip()
    if "department"  in data: job.department  = str(data["department"]).strip()
    if "location"    in data: job.location    = str(data["location"]).strip()
    if "description" in data: job.description = str(data["description"]).strip()
    if "is_open"     in data: job.is_open     = bool(data["is_open"])
    if "threshold"   in data:
        try:
            job.threshold = max(0.0, min(100.0, float(data["threshold"])))
        except (TypeError, ValueError):
            return jsonify({"error": "threshold must be a number"}), 400
    # Aptitude settings
    if "aptitude_enabled"    in data: job.aptitude_enabled    = bool(data["aptitude_enabled"])
    if "aptitude_tags"       in data: job.aptitude_tags       = str(data["aptitude_tags"]).strip()
    if "aptitude_difficulty" in data: job.aptitude_difficulty = str(data["aptitude_difficulty"]).strip()
    if "aptitude_count"      in data:
        try:
            job.aptitude_count = max(10, min(50, int(data["aptitude_count"])))
        except (TypeError, ValueError):
            pass
    # Window fields — allow setting to None via empty string
    if "test_open_at" in data:
        job.test_open_at = _parse_dt_iso(data.get("test_open_at"))
    if "test_close_at" in data:
        job.test_close_at = _parse_dt_iso(data.get("test_close_at"))
    if "aptitude_deadline_at" in data:
        job.aptitude_deadline_at = _parse_dt_iso(data.get("aptitude_deadline_at"))
    if "further_shortlist_cutoff" in data:
        try:
            job.further_shortlist_cutoff = max(0.0, min(100.0, float(data["further_shortlist_cutoff"])))
        except (TypeError, ValueError):
            pass
    if "aptitude_window_closed" in data:
        job.aptitude_window_closed = bool(data["aptitude_window_closed"])
    # Coding round settings
    if "coding_enabled"       in data: job.coding_enabled       = bool(data["coding_enabled"])
    if "coding_difficulty"    in data: job.coding_difficulty    = str(data["coding_difficulty"]).strip()
    if "coding_tags"          in data: job.coding_tags          = str(data["coding_tags"]).strip()
    if "coding_problem_count" in data:
        try:
            job.coding_problem_count = max(1, min(10, int(data["coding_problem_count"])))
        except (TypeError, ValueError):
            pass
    if "coding_open_at"  in data: job.coding_open_at  = _parse_dt_iso(data.get("coding_open_at"))
    if "coding_close_at" in data: job.coding_close_at = _parse_dt_iso(data.get("coding_close_at"))
    # Coding weights
    if "easy_count"    in data:
        try: job.easy_count    = max(0, min(10, int(data["easy_count"])))
        except: pass
    if "medium_count"  in data:
        try: job.medium_count  = max(0, min(10, int(data["medium_count"])))
        except: pass
    if "hard_count"    in data:
        try: job.hard_count    = max(0, min(10, int(data["hard_count"])))
        except: pass
    if "easy_weight"   in data:
        try: job.easy_weight   = max(0.1, float(data["easy_weight"]))
        except: pass
    if "medium_weight" in data:
        try: job.medium_weight = max(0.1, float(data["medium_weight"]))
        except: pass
    if "hard_weight"   in data:
        try: job.hard_weight   = max(0.1, float(data["hard_weight"]))
        except: pass
    # Technical interview settings
    if "technical_enabled"  in data: job.technical_enabled  = bool(data["technical_enabled"])
    if "technical_open_at"  in data: job.technical_open_at  = _parse_dt_iso(data.get("technical_open_at"))
    if "technical_close_at" in data: job.technical_close_at = _parse_dt_iso(data.get("technical_close_at"))
    if "technical_topics"   in data: job.technical_topics   = str(data["technical_topics"]).strip()
    if "technical_q_count"  in data:
        try: job.technical_q_count = max(5, min(20, int(data["technical_q_count"])))
        except: pass
    # HR interview settings
    if "hr_enabled"  in data: job.hr_enabled  = bool(data["hr_enabled"])
    if "hr_open_at"  in data: job.hr_open_at  = _parse_dt_iso(data.get("hr_open_at"))
    if "hr_close_at" in data: job.hr_close_at = _parse_dt_iso(data.get("hr_close_at"))
    if "hr_q_count"  in data:
        try: job.hr_q_count = max(4, min(15, int(data["hr_q_count"])))
        except: pass

    # Validate order
    if job.test_open_at and job.test_close_at and job.test_close_at <= job.test_open_at:
        return jsonify({"error": "test_close_at must be after test_open_at"}), 400
    if job.test_close_at and job.aptitude_deadline_at and job.aptitude_deadline_at < job.test_close_at:
        return jsonify({"error": "aptitude_deadline_at cannot be earlier than test_close_at"}), 400

    job.updated_at = _utcnow()
    db.session.commit()
    return jsonify({"job": job.to_dict(admin=True)})



@app.route("/jobs/<job_id>", methods=["DELETE", "OPTIONS"])
def delete_job(job_id: str) -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err
    job = db.session.get(JobOpening, job_id)
    if not job: return jsonify({"error": "Job not found"}), 404
    db.session.delete(job)
    db.session.commit()
    return jsonify({"ok": True})


# ─────────────────────────────────────────────────────────────
# Predict (resume submission — users only, admin blocked)
# ─────────────────────────────────────────────────────────────

@app.route("/predict", methods=["POST", "OPTIONS"])
def predict() -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_login()
    if err: return err

    # Admins do not apply for jobs
    uid = current_user_id()
    u   = db.session.get(User, uid)
    if u and u.is_admin:
        return jsonify({"error": "Admins cannot submit job applications"}), 403

    if "resume" not in request.files:
        return jsonify({"error": "No resume file provided"}), 400

    file            = request.files["resume"]
    job_id          = request.form.get("job_id", "").strip()
    candidate_name  = request.form.get("candidate_name", "").strip()
    candidate_email = request.form.get("candidate_email", "").strip()

    if not file.filename:
        return jsonify({"error": "No file selected"}), 400
    if not allowed_file(file.filename):
        return jsonify({"error": "Only PDF or TXT files are supported"}), 400

    # Resolve the job
    job = None
    if job_id:
        job = db.session.get(JobOpening, job_id)
    if not job:
        return jsonify({"error": "A valid job opening must be selected"}), 400
    if not job.is_open:
        return jsonify({"error": "This position is no longer accepting applications"}), 400

    job_description = job.description
    job_title       = job.title
    threshold       = job.threshold

    filename  = secure_filename(file.filename)
    save_path = UPLOADS_DIR / filename
    file.save(str(save_path))

    try:
        score, _ats_status = predict_ats_score(str(save_path), job_description, threshold=threshold)
        rounded_score      = round(score, 2)

        record = {
            "id":                      str(uuid.uuid4()),
            "user_id":                 uid,
            "job_id":                  job.id,
            "job_title":               job_title,
            "candidate_name":          candidate_name or filename,
            "candidate_email":         candidate_email,
            "resume_filename":         filename,
            "score":                   rounded_score,
            "threshold":               threshold,
            "job_description_preview": job_description[:200],
            "ats_status":              _ats_status,
            "result_status":           RESULT_PENDING,
            "announced_at":            None,
            "created_at":              datetime.now(timezone.utc).isoformat(),
        }
        _append_prediction(record)

        return jsonify({
            "id":  record["id"],
            "ok":  True,
            "message": "Your application has been submitted. "
                       "You will be notified by email once the team reviews it.",
        })
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500
    finally:
        save_path.unlink(missing_ok=True)


# ─────────────────────────────────────────────────────────────
# Admin: announce results
# ─────────────────────────────────────────────────────────────

@app.route("/admin/announce", methods=["POST", "OPTIONS"])
def announce_results() -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err

    data   = request.get_json(silent=True) or {}
    ids    = data.get("ids") or []
    action = (data.get("action") or "shortlist").strip().lower()

    if not ids:
        return jsonify({"error": "No prediction IDs provided"}), 400
    if action not in ("shortlist", "reject", "further_shortlist"):
        return jsonify({"error": "action must be 'shortlist', 'further_shortlist', or 'reject'"}), 400

    if action == "further_shortlist":
        new_status = RESULT_FURTHER_SHORTLIST
    elif action == "shortlist":
        new_status  = RESULT_SHORTLISTED
    else:
        new_status = RESULT_REJECTED

    records     = _load_store()
    id_set      = set(ids)
    emails_sent = 0
    updated     = 0
    now_iso     = datetime.now(timezone.utc).isoformat()
    frontend_url = os.environ.get("FRONTEND_URL", "http://localhost:5174")

    for r in records:
        if r.get("id") not in id_set:
            continue
        # further shortlist / reject can be applied at any phase
        # shortlist is only allowed if currently pending
        if new_status == RESULT_SHORTLISTED and (r.get("result_status") or RESULT_PENDING) != RESULT_PENDING:
            continue
        if new_status == RESULT_FURTHER_SHORTLIST:
            prev = r.get("result_status") or RESULT_PENDING
            if prev not in (RESULT_SHORTLISTED, RESULT_FURTHER_SHORTLIST):
                continue  # must have been shortlisted already

        r["result_status"] = new_status
        r["announced_at"]  = now_iso
        updated += 1

        aptitude_link = ""
        if new_status == RESULT_SHORTLISTED:
            # Create an aptitude session if the job has aptitude enabled
            job = db.session.get(JobOpening, r.get("job_id", ""))
            if job and job.aptitude_enabled:
                apt_sess = AptitudeSession(
                    prediction_id   = r["id"],
                    job_id          = job.id,
                    candidate_email = r.get("candidate_email", ""),
                    candidate_name  = r.get("candidate_name", ""),
                    status          = "pending",
                    # Per-session hard deadline inherits the job-level deadline if set
                    completion_deadline_at = job.aptitude_deadline_at,
                )
                db.session.add(apt_sess)
                db.session.flush()   # populate apt_sess.token
                aptitude_link = f"{frontend_url}/aptitude/{apt_sess.token}"
                # Store the token back in the prediction record for easy lookup
                r["aptitude_token"]  = apt_sess.token
                r["aptitude_status"] = "pending"
                r["aptitude_score"]  = r.get("aptitude_score")

            sent = _send_shortlist_email(
                r.get("candidate_email", ""),
                r.get("candidate_name", ""),
                r.get("job_title", ""),
                aptitude_link=aptitude_link,
                test_open_at=job.test_open_at if job else None,
                test_close_at=job.test_close_at if job else None,
                aptitude_deadline_at=job.aptitude_deadline_at if job else None,
            )
            if sent:
                emails_sent += 1
        elif new_status == RESULT_REJECTED:
            _send_rejection_email(
                r.get("candidate_email", ""),
                r.get("candidate_name", ""),
                r.get("job_title", ""),
            )
        elif new_status == RESULT_FURTHER_SHORTLIST:
            # Announce further shortlist by email (reuse shortlist email without aptitude link,
            # with a different subject line)
            if resend.api_key and r.get("candidate_email"):
                try:
                    resend.Emails.send({
                        "from": MAIL_FROM,
                        "to":   [r.get("candidate_email", "")],
                        "subject": f"🎯 Aptitude Passed — Further Shortlisted for {r.get('job_title','the role')}",
                        "html": f"""
<div style="font-family:sans-serif;max-width:560px;margin:0 auto;background:#0f172a;
            color:#e2e8f0;border-radius:16px;overflow:hidden;">
  <div style="background:linear-gradient(135deg,#064e3b,#065f46);
              padding:32px 36px;text-align:center;">
    <div style="display:inline-block;background:linear-gradient(135deg,#10b981,#059669);
                border-radius:14px;padding:12px 20px;font-size:28px;font-weight:900;
                color:#fff;letter-spacing:-0.5px;">HIRA ATS</div>
  </div>
  <div style="padding:36px;">
    <div style="font-size:48px;text-align:center;margin-bottom:16px;">🎯</div>
    <h1 style="font-size:22px;font-weight:800;color:#34d399;text-align:center;margin:0 0 8px;">
      Further Shortlisted!</h1>
    <p style="text-align:center;color:#94a3b8;font-size:14px;margin:0 0 28px;">
      Your aptitude score has cleared the threshold.</p>
    <div style="background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.3);
                border-radius:12px;padding:20px 24px;margin-bottom:24px;">
      <p style="margin:0 0 8px;font-size:14px;color:#e2e8f0;">
        You have been <strong style="color:#34d399;">FURTHER SHORTLISTED</strong> for:</p>
      <p style="margin:0;font-size:18px;font-weight:700;color:#f8fafc;">
        {r.get('job_title','the advertised role')}</p>
    </div>
    <p style="font-size:14px;color:#94a3b8;line-height:1.6;margin:0 0 24px;">
      Congratulations! Our hiring team will be in touch shortly to schedule the next round.
      Please keep an eye on your inbox.</p>
    <div style="border-top:1px solid #1e293b;padding-top:20px;text-align:center;
                font-size:12px;color:#475569;">
      HIRA Recruitment Platform · Do not reply to this automated email.</div>
  </div>
</div>""",
                    })
                    emails_sent += 1
                except Exception:
                    pass

    db.session.commit()
    _save_store(records)
    return jsonify({"ok": True, "updated": updated, "emails_sent": emails_sent, "action": action})


# ─────────────────────────────────────────────────────────────
# Predictions list + per-user status
# ─────────────────────────────────────────────────────────────

@app.route("/predictions", methods=["GET", "OPTIONS"])
def list_predictions() -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_login()
    if err: return err

    records  = _load_store()
    uid      = current_user_id()
    u        = db.session.get(User, uid)
    is_admin = u and u.is_admin

    if not is_admin:
        records = [_strip_score(r) for r in records if r.get("user_id") == uid]

    # optional filters
    job_id_filter = request.args.get("job_id", "").strip()
    if job_id_filter:
        records = [r for r in records if r.get("job_id") == job_id_filter]

    rs_filter = request.args.get("result_status", "").strip()
    if rs_filter:
        records = [r for r in records if (r.get("result_status") or RESULT_PENDING) == rs_filter]

    search = request.args.get("search", "").strip().lower()
    if search:
        records = [r for r in records if
                   search in (r.get("candidate_name")  or "").lower() or
                   search in (r.get("job_title")       or "").lower() or
                   search in (r.get("resume_filename") or "").lower() or
                   search in (r.get("candidate_email") or "").lower()]

    limit = request.args.get("limit", type=int)
    if limit and limit > 0:
        records = records[:limit]

    all_records = _load_store() if is_admin else records
    return jsonify({"records": records, "stats": _compute_stats(all_records)})


@app.route("/predictions/my-status", methods=["GET"])
def my_status() -> Response:
    err = require_login()
    if err: return err
    uid     = current_user_id()
    records = [r for r in _load_store() if r.get("user_id") == uid]
    return jsonify({"submissions": [
        {"id": r["id"], "candidate_name": r.get("candidate_name"),
         "job_id": r.get("job_id"), "job_title": r.get("job_title"),
         "result_status": r.get("result_status", RESULT_PENDING),
         "announced_at": r.get("announced_at"), "created_at": r.get("created_at")}
        for r in records
    ]})


@app.route("/predictions/<pred_id>", methods=["DELETE", "OPTIONS"])
def delete_prediction(pred_id: str) -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err
    records     = _load_store()
    new_records = [r for r in records if r.get("id") != pred_id]
    if len(new_records) == len(records):
        return jsonify({"error": "Not found"}), 404
    _save_store(new_records)
    return jsonify({"ok": True})


@app.route("/predictions", methods=["DELETE", "OPTIONS"])
def clear_predictions() -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err
    _save_store([])
    return jsonify({"ok": True})


@app.route("/stats", methods=["GET"])
def stats() -> Response:
    err = require_login()
    if err: return err
    return jsonify(_compute_stats(_load_store()))


@app.route("/health", methods=["GET"])
def health() -> Response:
    return jsonify({"status": "ok", "store_records": len(_load_store())})


@app.route("/admin/users", methods=["GET"])
def list_users() -> Response:
    err = require_admin()
    if err: return err
    users = User.query.order_by(User.created_at.asc()).all()
    return jsonify({"users": [u.to_dict() for u in users]})


# ─────────────────────────────────────────────────────────────
# Aptitude Assessment Routes — bridge to FastAPI (port 8000)
# ─────────────────────────────────────────────────────────────
# The FastAPI aptitude backend runs independently on port 8000.
# These routes act as a thin bridge:
#   1. Validate the HIRA session token
#   2. Forward to FastAPI
#   3. Update the AptitudeSession row in HIRA's DB
#   4. Return the FastAPI response to the frontend
# ─────────────────────────────────────────────────────────────
import requests as http_requests

FASTAPI_BASE = os.environ.get("APTITUDE_API_URL", "http://127.0.0.1:8000")


def _fastapi(method: str, path: str, timeout: int = 120, **kwargs):
    """Thin wrapper around the FastAPI aptitude backend."""
    url = f"{FASTAPI_BASE}{path}"
    resp = http_requests.request(method, url, timeout=timeout, **kwargs)
    resp.raise_for_status()
    return resp.json()


# ── Admin: list HIRA aptitude sessions ───────────────────────

@app.route("/aptitude/sessions", methods=["GET", "OPTIONS"])
def apt_list_sessions() -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err

    job_id = request.args.get("job_id", "").strip()
    q = AptitudeSession.query
    if job_id:
        q = q.filter_by(job_id=job_id)
    sessions = q.order_by(AptitudeSession.created_at.desc()).all()
    return jsonify({"sessions": [s.to_dict() for s in sessions]})


# ── Candidate: load session by HIRA token ────────────────────

@app.route("/aptitude/tags", methods=["GET", "OPTIONS"])
def apt_get_tags() -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    """Return a curated list of aptitude topic tags the admin can pick from."""
    tags = [
        "Quantitative Aptitude",
        "Logical Reasoning",
        "Analytical Thinking",
        "Problem Solving",
        "Critical Thinking",
        "Numerical Ability",
        "Pattern Recognition",
        "Data Interpretation",
        "Percentage",
        "Ratio",
        "Profit and Loss",
        "Time and Work",
        "Time Speed Distance",
        "Simple Interest",
        "Average",
        "Number Series",
        "Coding-Decoding",
        "Direction Sense",
        "Puzzles",
        "Arithmetic",
        "Algebra",
        "Geometry",
        "Verbal Reasoning",
        "Non-Verbal Reasoning",
        "Data Sufficiency",
    ]
    return jsonify({"tags": tags})


@app.route("/aptitude/<token>", methods=["GET", "OPTIONS"])
def apt_get_session(token: str) -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200

    # Always return JSON — the React SPA handles rendering at /aptitude/:token.
    # The email link points to the frontend (port 5174) which serves the React page directly.
    # This endpoint is only called by the React app via axios (JSON client).
    sess = AptitudeSession.query.filter_by(token=token).first()
    if not sess:
        return jsonify({"error": "Invalid or expired test link"}), 404
    job  = db.session.get(JobOpening, sess.job_id)
    resp = sess.to_dict()
    resp["job_title"] = job.title if job else ""

    # Expose window info to the frontend for display + enforcement
    now = _utcnow()
    if job:
        resp["test_open_at"]         = _iso_utc(job.test_open_at)
        resp["test_close_at"]        = _iso_utc(job.test_close_at)
        resp["aptitude_deadline_at"] = _iso_utc(job.aptitude_deadline_at)
        resp["window_status"]        = _window_status_for_job(job, now)
        resp["window_closed_manually"] = bool(job.aptitude_window_closed)
    else:
        resp["window_status"] = "no_window"
        resp["window_closed_manually"] = False

    # Server-side window / status check — return an explicit error the UI can render.
    if resp["window_closed_manually"]:
        resp["block_reason"] = "The aptitude window for this job has been closed by the admin."
    elif resp["window_status"] == "not_open":
        resp["block_reason"] = f"The test window opens on {_format_dt_for_email(job.test_open_at)}. Please come back later."
    elif resp["window_status"] == "completed":
        resp["block_reason"] = "The completion deadline for this test has passed."
    elif resp["window_status"] == "login_closed" and sess.status == "pending":
        resp["block_reason"] = "The login window for starting the test is now closed."

    return jsonify({"session": resp})


# ── Candidate: start test — calls FastAPI /generate-test ─────

@app.route("/aptitude/<token>/start", methods=["POST", "OPTIONS"])
def apt_start(token: str) -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200

    sess = AptitudeSession.query.filter_by(token=token).first()
    if not sess:
        return jsonify({"error": "Invalid or expired test link"}), 404
    if sess.status == "submitted":
        return jsonify({"error": "This test has already been submitted"}), 400

    job = db.session.get(JobOpening, sess.job_id)
    now = _utcnow()

    # ── Window enforcement ───────────────────────────────────────
    if job and job.aptitude_window_closed:
        return jsonify({"error": "The aptitude window for this job has been closed by the admin."}), 403
    if job:
        ws = _window_status_for_job(job, now)
        if ws == "not_open":
            return jsonify({"error": f"The test window opens on {_format_dt_for_email(job.test_open_at)}. Please come back later."}), 403
        if ws == "completed":
            return jsonify({"error": "The completion deadline for this test has passed."}), 403
        if ws == "login_closed" and sess.status != "started":
            return jsonify({"error": "The login window for starting the test is now closed."}), 403

    # Already started — return the existing FastAPI session data
    if sess.status == "started" and sess.problems_json and sess.problems_json != "{}":
        try:
            questions_data = _fastapi("GET", f"/questions",
                                      params={"session_id": sess.problems_json})
            resp = sess.to_dict()
            resp["job_title"] = job.title if job else ""
            resp["aptitude_deadline_at"] = _iso_utc(job.aptitude_deadline_at) if job else None
            resp["session_data"] = questions_data
            return jsonify({"session": resp})
        except Exception:
            pass  # fall through to regenerate

    if not job:
        return jsonify({"error": "Job not found"}), 404

    # Map job aptitude settings to FastAPI difficulty format
    difficulty_map = {"easy": "Easy", "medium": "Medium", "hard": "Hard"}
    difficulty = difficulty_map.get(job.aptitude_difficulty or "easy", "Medium")
    q_count    = max(10, min(50, job.aptitude_count or 25))

    # Split CSV tags into a list (trim, remove blanks)
    raw_tags = (job.aptitude_tags or "").strip()
    tags_list = [t.strip() for t in raw_tags.split(",") if t.strip()]

    try:
        payload = {
            "candidate_name": sess.candidate_name or "Candidate",
            "candidate_id":   sess.candidate_email or sess.id,
            "difficulty":     difficulty,
            "question_count": q_count,
        }
        if tags_list:
            payload["tags"] = tags_list
        data = _fastapi("POST", "/generate-test", timeout=600, json=payload)
    except Exception as exc:
        return jsonify({"error": f"Failed to generate questions: {exc}"}), 502

    # Compute per-session completion deadline:
    #   - if job has aptitude_deadline_at → use that
    #   - otherwise, fall back to: now + (q_count * 90 s) for a generous default
    per_session_deadline: datetime | None = job.aptitude_deadline_at
    if per_session_deadline is None:
        from datetime import timedelta
        per_session_deadline = now + timedelta(seconds=q_count * 90)

    # Store the FastAPI session_id in problems_json (repurposing the field)
    sess.problems_json = data.get("session_id", "")
    sess.status        = "started"
    sess.started_at    = now
    sess.completion_deadline_at = per_session_deadline
    db.session.commit()

    resp = sess.to_dict()
    resp["job_title"] = job.title if job else ""
    resp["aptitude_deadline_at"] = _iso_utc(job.aptitude_deadline_at)
    resp["session_data"] = data   # contains session_id + questions
    return jsonify({"session": resp})


# ── Candidate: submit answers — calls FastAPI /submit ────────

@app.route("/aptitude/<token>/submit", methods=["POST", "OPTIONS"])
def apt_submit(token: str) -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200

    sess = AptitudeSession.query.filter_by(token=token).first()
    if not sess:
        return jsonify({"error": "Invalid token"}), 404
    if sess.status == "submitted":
        # Return cached result
        try:
            result = _fastapi("GET", "/result",
                              params={"session_id": sess.problems_json})
            return jsonify({"result": result, "already_submitted": True})
        except Exception:
            return jsonify({"error": "Session already submitted"}), 400

    if sess.status != "started":
        return jsonify({"error": "Session not started yet"}), 400

    now = _utcnow()
    job = db.session.get(JobOpening, sess.job_id)

    # ── Deadline enforcement ─────────────────────────────────────
    if job and job.aptitude_window_closed:
        return jsonify({"error": "The aptitude window for this job has been closed by the admin."}), 403
    if job and job.aptitude_deadline_at and now >= _naive_utc(job.aptitude_deadline_at):
        # Force mark expired but still accept the last submission
        pass
    if sess.completion_deadline_at and now >= _naive_utc(sess.completion_deadline_at):
        pass

    body = request.get_json(silent=True) or {}
    answers = body.get("answers", [])
    if not answers:
        return jsonify({"error": "No answers provided"}), 400

    fastapi_session_id = sess.problems_json
    try:
        result = _fastapi("POST", "/submit", json={
            "session_id":     fastapi_session_id,
            "candidate_name": sess.candidate_name or "Candidate",
            "candidate_id":   sess.candidate_email or sess.id,
            "answers":        answers,
        })
    except Exception as exc:
        return jsonify({"error": f"Submission failed: {exc}"}), 502

    # Persist score + status
    overall_score           = result.get("percentage", 0.0)
    sess.score              = overall_score
    sess.status             = "submitted"
    sess.submitted_at       = now
    sess.evaluations_json   = json.dumps(result)
    db.session.commit()

    # Write aptitude score back into the prediction store record
    records = _load_store()
    for rec in records:
        if rec.get("id") == sess.prediction_id:
            rec["aptitude_score"]  = overall_score
            rec["aptitude_status"] = "submitted"
            break
    _save_store(records)

    return jsonify({"result": result})


# ── Candidate / Admin: get result ────────────────────────────

@app.route("/aptitude/<token>/result", methods=["GET", "OPTIONS"])
def apt_result(token: str) -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    sess = AptitudeSession.query.filter_by(token=token).first()
    if not sess:
        return jsonify({"error": "Invalid token"}), 404
    if sess.status != "submitted":
        return jsonify({"error": "Assessment not yet submitted"}), 400
    try:
        result = _fastapi("GET", "/result",
                          params={"session_id": sess.problems_json})
        return jsonify({"result": result})
    except Exception as exc:
        # Fall back to cached evaluations
        cached = json.loads(sess.evaluations_json or "{}")
        if cached:
            return jsonify({"result": cached})
        return jsonify({"error": str(exc)}), 502


# ── Candidate: download PDF report ───────────────────────────

@app.route("/aptitude/<token>/report", methods=["GET", "OPTIONS"])
def apt_report(token: str) -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    sess = AptitudeSession.query.filter_by(token=token).first()
    if not sess:
        return jsonify({"error": "Invalid token"}), 404
    if sess.status != "submitted":
        return jsonify({"error": "Submit the assessment first"}), 400
    try:
        pdf_resp = http_requests.get(
            f"{FASTAPI_BASE}/report",
            params={"session_id": sess.problems_json},
            timeout=30,
        )
        pdf_resp.raise_for_status()
        from flask import make_response
        r = make_response(pdf_resp.content)
        r.headers["Content-Type"]        = "application/pdf"
        r.headers["Content-Disposition"] = (
            f'attachment; filename="hira-aptitude-{sess.token[:8]}.pdf"'
        )
        return r
    except Exception as exc:
        return jsonify({"error": f"Report download failed: {exc}"}), 502


# ── Admin: close aptitude window + optionally auto shortlist ─────────

@app.route("/admin/aptitude/close-window/<job_id>", methods=["POST", "OPTIONS"])
def apt_close_window(job_id: str) -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err
    job = db.session.get(JobOpening, job_id)
    if not job:
        return jsonify({"error": "Job not found"}), 404
    if not job.aptitude_enabled:
        return jsonify({"error": "Aptitude is not enabled for this job"}), 400

    body = request.get_json(silent=True) or {}
    cutoff_pct = body.get("cutoff_pct")
    auto_apply = bool(body.get("auto_apply_further_shortlist", False))

    now = _utcnow()

    # 1. Mark all pending/started sessions as "expired" (window closed before submit)
    expired_count = 0
    submitted_count = 0
    sessions = AptitudeSession.query.filter_by(job_id=job_id).all()
    for sess in sessions:
        if sess.status == "submitted":
            submitted_count += 1
        elif sess.status in ("pending", "started"):
            sess.status = "expired"
            expired_count += 1
    job.aptitude_window_closed = True
    # Also implicitly set deadlines to now (harmless; enforces any future checks)
    if job.test_close_at is None or now > _as_naive_utc(job.test_close_at):
        job.test_close_at = now
    if job.aptitude_deadline_at is None or now > _as_naive_utc(job.aptitude_deadline_at):
        job.aptitude_deadline_at = now
    job.updated_at = now

    # 2. Optionally auto-promote candidates whose aptitude_score >= cutoff
    further_shortlisted_ids = []
    rejected_ids = []
    if cutoff_pct is None:
        cutoff_pct = float(job.further_shortlist_cutoff or 0.0)
    else:
        try:
            cutoff_pct = max(0.0, min(100.0, float(cutoff_pct)))
        except (TypeError, ValueError):
            cutoff_pct = float(job.further_shortlist_cutoff or 0.0)

    if auto_apply:
        job.further_shortlist_cutoff = cutoff_pct
        records = _load_store()
        for r in records:
            if r.get("job_id") != job_id:
                continue
            prev = r.get("result_status") or RESULT_PENDING
            if prev not in (RESULT_SHORTLISTED, RESULT_FURTHER_SHORTLIST):
                continue
            score = r.get("aptitude_score")
            if isinstance(score, (int, float)) and score >= cutoff_pct:
                if prev != RESULT_FURTHER_SHORTLIST:
                    r["result_status"] = RESULT_FURTHER_SHORTLIST
                    r["announced_at"]  = now.isoformat()
                    further_shortlisted_ids.append(r["id"])
            else:
                # Scored below cutoff OR never submitted aptitude → reject
                if prev != RESULT_REJECTED:
                    r["result_status"] = RESULT_REJECTED
                    r["announced_at"]  = now.isoformat()
                    rejected_ids.append(r["id"])
        _save_store(records)

        # Send further-shortlist emails
        emails_sent = 0
        if further_shortlisted_ids:
            id_set = set(further_shortlisted_ids)
            for r in records:
                if r.get("id") not in id_set:
                    continue
                if resend.api_key and r.get("candidate_email"):
                    try:
                        resend.Emails.send({
                            "from": MAIL_FROM,
                            "to":   [r.get("candidate_email", "")],
                            "subject": f"🎯 Aptitude Passed — Further Shortlisted for {r.get('job_title','the role')}",
                            "html": f"""
<div style="font-family:sans-serif;max-width:560px;margin:0 auto;background:#0f172a;
            color:#e2e8f0;border-radius:16px;overflow:hidden;">
  <div style="background:linear-gradient(135deg,#064e3b,#065f46);
              padding:32px 36px;text-align:center;">
    <div style="display:inline-block;background:linear-gradient(135deg,#10b981,#059669);
                border-radius:14px;padding:12px 20px;font-size:28px;font-weight:900;
                color:#fff;letter-spacing:-0.5px;">HIRA ATS</div>
  </div>
  <div style="padding:36px;">
    <div style="font-size:48px;text-align:center;margin-bottom:16px;">🎯</div>
    <h1 style="font-size:22px;font-weight:800;color:#34d399;text-align:center;margin:0 0 8px;">
      Further Shortlisted!</h1>
    <p style="text-align:center;color:#94a3b8;font-size:14px;margin:0 0 28px;">
      Your aptitude score ({r.get('aptitude_score',0)}%) has cleared the {cutoff_pct}% threshold.</p>
    <div style="background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.3);
                border-radius:12px;padding:20px 24px;margin-bottom:24px;">
      <p style="margin:0 0 8px;font-size:14px;color:#e2e8f0;">
        You have been <strong style="color:#34d399;">FURTHER SHORTLISTED</strong> for:</p>
      <p style="margin:0;font-size:18px;font-weight:700;color:#f8fafc;">
        {r.get('job_title','the advertised role')}</p>
    </div>
    <p style="font-size:14px;color:#94a3b8;line-height:1.6;margin:0 0 24px;">
      Our hiring team will be in touch shortly to schedule the next round.
      Please keep an eye on your inbox.</p>
    <div style="border-top:1px solid #1e293b;padding-top:20px;text-align:center;
                font-size:12px;color:#475569;">
      HIRA Recruitment Platform · Do not reply to this automated email.</div>
  </div>
</div>""",
                        })
                        emails_sent += 1
                    except Exception:
                        pass

        # Send rejection emails to candidates who scored below cutoff or didn't submit
        if rejected_ids:
            id_set = set(rejected_ids)
            for r in records:
                if r.get("id") not in id_set:
                    continue
                sent = _send_aptitude_rejection_email(
                    to_email       = r.get("candidate_email", ""),
                    candidate_name = r.get("candidate_name", ""),
                    job_title      = r.get("job_title", job.title),
                    aptitude_score = r.get("aptitude_score"),
                    cutoff_pct     = cutoff_pct,
                )
                if sent:
                    emails_sent += 1
    else:
        # auto_apply is False — still send "window closed" notifications to candidates
        # whose sessions expired (never started or didn't submit in time).
        emails_sent = 0
        if expired_count > 0:
            records = _load_store()
            # Collect session tokens of the sessions we just expired
            expired_emails: set[str] = set()
            for sess in sessions:
                if sess.status == "expired" and sess.candidate_email:
                    expired_emails.add(sess.candidate_email)
            for r in records:
                if r.get("job_id") != job_id:
                    continue
                if r.get("candidate_email") not in expired_emails:
                    continue
                # Only notify if they were shortlisted (i.e., passed ATS but missed the test)
                if r.get("result_status") not in (RESULT_SHORTLISTED, RESULT_FURTHER_SHORTLIST):
                    continue
                sent = _send_aptitude_rejection_email(
                    to_email       = r.get("candidate_email", ""),
                    candidate_name = r.get("candidate_name", ""),
                    job_title      = r.get("job_title", job.title),
                    aptitude_score = None,   # never submitted
                    cutoff_pct     = cutoff_pct,
                )
                if sent:
                    emails_sent += 1

    db.session.commit()
    out = {
        "ok": True,
        "job_id": job.id,
        "expired_sessions": expired_count,
        "submitted_sessions": submitted_count,
        "cutoff_pct": cutoff_pct,
        "further_shortlisted": len(further_shortlisted_ids),
        "auto_rejected": len(rejected_ids),
        "emails_sent": emails_sent if auto_apply else 0,
    }
    if auto_apply:
        out["further_shortlisted_ids"] = further_shortlisted_ids
        out["rejected_ids"] = rejected_ids
    return jsonify(out)


# ─────────────────────────────────────────────────────────────
# Background scheduler — auto-close expired windows
# ─────────────────────────────────────────────────────────────

_scheduler_started = False

def _scheduler_tick() -> None:
    """Run every minute: mark windows closed, expire pending sessions, auto-apply further shortlist if cutoff configured."""
    try:
        with app.app_context():
            now = _utcnow()
            jobs = JobOpening.query.filter_by(aptitude_enabled=True, aptitude_window_closed=False).all()
            for job in jobs:
                close_it = False
                if job.aptitude_deadline_at and now >= _as_naive_utc(job.aptitude_deadline_at):
                    close_it = True
                elif job.test_close_at and now >= _as_naive_utc(job.test_close_at):
                    # If we also have no deadline set, still wait for a 24h grace to finish
                    if job.aptitude_deadline_at is None:
                        from datetime import timedelta
                        # Only auto-close when close_at + 24h passed (grace for in-progress tests)
                        if now >= _as_naive_utc(job.test_close_at) + timedelta(hours=24):
                            close_it = True
                if not close_it:
                    continue

                # ── Expire pending/started sessions ──────────────────
                expired_count = 0
                submitted_count = 0
                sessions = AptitudeSession.query.filter_by(job_id=job.id).all()
                for sess in sessions:
                    if sess.status == "submitted":
                        submitted_count += 1
                    elif sess.status in ("pending", "started"):
                        sess.status = "expired"
                        expired_count += 1
                job.aptitude_window_closed = True
                job.updated_at = now
                db.session.commit()
                app.logger.info(
                    "[scheduler] Closed aptitude window for job %s (expired=%d, submitted=%d)",
                    job.id, expired_count, submitted_count,
                )

                # ── Auto-apply cutoff + send emails if cutoff is set ─
                cutoff_pct = float(job.further_shortlist_cutoff or 0.0)
                records = _load_store()
                further_shortlisted_ids = []
                rejected_ids = []

                for r in records:
                    if r.get("job_id") != job.id:
                        continue
                    prev = r.get("result_status") or RESULT_PENDING
                    if prev not in (RESULT_SHORTLISTED, RESULT_FURTHER_SHORTLIST):
                        continue
                    score = r.get("aptitude_score")
                    if isinstance(score, (int, float)) and score >= cutoff_pct:
                        if prev != RESULT_FURTHER_SHORTLIST:
                            r["result_status"] = RESULT_FURTHER_SHORTLIST
                            r["announced_at"]  = now.isoformat()
                            further_shortlisted_ids.append(r["id"])
                    else:
                        if prev != RESULT_REJECTED:
                            r["result_status"] = RESULT_REJECTED
                            r["announced_at"]  = now.isoformat()
                            rejected_ids.append(r["id"])

                if further_shortlisted_ids or rejected_ids:
                    _save_store(records)

                # Send further-shortlist emails
                emails_sent = 0
                if further_shortlisted_ids:
                    id_set = set(further_shortlisted_ids)
                    for r in records:
                        if r.get("id") not in id_set:
                            continue
                        if resend.api_key and r.get("candidate_email"):
                            try:
                                resend.Emails.send({
                                    "from": MAIL_FROM,
                                    "to":   [r.get("candidate_email", "")],
                                    "subject": f"🎯 Aptitude Passed — Further Shortlisted for {r.get('job_title', job.title)}",
                                    "html": f"""
<div style="font-family:sans-serif;max-width:560px;margin:0 auto;background:#0f172a;
            color:#e2e8f0;border-radius:16px;overflow:hidden;">
  <div style="background:linear-gradient(135deg,#064e3b,#065f46);
              padding:32px 36px;text-align:center;">
    <div style="display:inline-block;background:linear-gradient(135deg,#10b981,#059669);
                border-radius:14px;padding:12px 20px;font-size:28px;font-weight:900;
                color:#fff;letter-spacing:-0.5px;">HIRA ATS</div>
  </div>
  <div style="padding:36px;">
    <div style="font-size:48px;text-align:center;margin-bottom:16px;">🎯</div>
    <h1 style="font-size:22px;font-weight:800;color:#34d399;text-align:center;margin:0 0 8px;">
      Further Shortlisted!</h1>
    <p style="text-align:center;color:#94a3b8;font-size:14px;margin:0 0 28px;">
      Your aptitude score ({r.get('aptitude_score', 0)}%) has cleared the {cutoff_pct}% threshold.</p>
    <div style="background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.3);
                border-radius:12px;padding:20px 24px;margin-bottom:24px;">
      <p style="margin:0 0 8px;font-size:14px;color:#e2e8f0;">
        You have been <strong style="color:#34d399;">FURTHER SHORTLISTED</strong> for:</p>
      <p style="margin:0;font-size:18px;font-weight:700;color:#f8fafc;">
        {r.get('job_title', job.title)}</p>
    </div>
    <p style="font-size:14px;color:#94a3b8;line-height:1.6;margin:0 0 24px;">
      Our hiring team will be in touch shortly to schedule the next round.</p>
    <div style="border-top:1px solid #1e293b;padding-top:20px;text-align:center;
                font-size:12px;color:#475569;">
      HIRA Recruitment Platform · Do not reply to this automated email.</div>
  </div>
</div>""",
                                })
                                emails_sent += 1
                            except Exception:
                                pass

                # Send rejection emails
                if rejected_ids:
                    id_set = set(rejected_ids)
                    for r in records:
                        if r.get("id") not in id_set:
                            continue
                        sent = _send_aptitude_rejection_email(
                            to_email       = r.get("candidate_email", ""),
                            candidate_name = r.get("candidate_name", ""),
                            job_title      = r.get("job_title", job.title),
                            aptitude_score = r.get("aptitude_score"),
                            cutoff_pct     = cutoff_pct,
                        )
                        if sent:
                            emails_sent += 1

                app.logger.info(
                    "[scheduler] Job %s: further_shortlisted=%d, rejected=%d, emails_sent=%d",
                    job.id, len(further_shortlisted_ids), len(rejected_ids), emails_sent,
                )
    except Exception as exc:
        app.logger.warning("[scheduler] tick failed: %s", exc)


def _start_scheduler() -> None:
    global _scheduler_started
    if _scheduler_started:
        return
    try:
        from apscheduler.schedulers.background import BackgroundScheduler
        sched = BackgroundScheduler(daemon=True, timezone="UTC")
        sched.add_job(_scheduler_tick, "interval", minutes=1, id="hira_window_closer")
        sched.start()
        _scheduler_started = True
        app.logger.info("Started APScheduler background worker for aptitude window auto-close.")
    except Exception as exc:
        app.logger.warning("APScheduler could not start (%s). Windows will still be closed via the admin button.", exc)



# ─────────────────────────────────────────────────────────────
# Coding Round — Email helper
# ─────────────────────────────────────────────────────────────

def _send_coding_invite_email(
    to_email: str,
    candidate_name: str,
    job_title: str,
    problems: list,
    coding_open_at=None,
    coding_close_at=None,
    handle_submit_url: str = "",
) -> bool:
    """Send the coding round invitation email with Codeforces problem links."""
    if not resend.api_key or not to_email:
        return False
    try:
        name  = candidate_name or "Candidate"
        role  = job_title or "the advertised position"

        # Build problem list HTML
        problem_rows = ""
        for i, p in enumerate(problems, 1):
            problem_rows += (
                f"<tr>"
                f"<td style='padding:8px 12px;color:#94a3b8;font-size:13px;'>{i}.</td>"
                f"<td style='padding:8px 12px;'>"
                f"<a href='{p.get('url','')}' style='color:#818cf8;font-weight:700;font-size:13.5px;text-decoration:none;'>"
                f"{p.get('title','Problem')}</a>"
                f"<span style='margin-left:8px;font-size:11.5px;color:#64748b;'>"
                f"({p.get('difficulty','').capitalize()})</span>"
                f"</td>"
                f"</tr>"
            )

        # Build window block
        window_lines = []
        if coding_open_at:
            window_lines.append(
                f"<tr><td style='padding:6px 10px;color:#94a3b8;font-size:13px;'>Window opens</td>"
                f"<td style='padding:6px 10px;color:#e2e8f0;font-size:13.5px;font-weight:700;'>"
                f"🕒 {_format_dt_for_email(coding_open_at)}</td></tr>"
            )
        if coding_close_at:
            window_lines.append(
                f"<tr><td style='padding:6px 10px;color:#94a3b8;font-size:13px;'>Window closes</td>"
                f"<td style='padding:6px 10px;color:#f87171;font-size:13.5px;font-weight:700;'>"
                f"⏰ {_format_dt_for_email(coding_close_at)}</td></tr>"
            )
        window_html = ""
        if window_lines:
            window_html = f"""
      <div style="margin:16px 0 0;text-align:left;">
        <p style="margin:0 0 8px;font-size:13px;color:#94a3b8;font-weight:700;letter-spacing:0.3px;">CODING WINDOW</p>
        <table style="width:100%;border-collapse:collapse;background:rgba(15,23,42,0.55);border-radius:10px;overflow:hidden;">
          <tbody>{''.join(window_lines)}</tbody>
        </table>
      </div>"""

        handle_btn = ""
        if handle_submit_url:
            handle_btn = f"""
    <div style="text-align:center;margin:20px 0;">
      <a href="{handle_submit_url}"
         style="display:inline-block;background:linear-gradient(135deg,#6366f1,#8b5cf6);
                color:#fff;text-decoration:none;border-radius:10px;padding:13px 32px;
                font-weight:700;font-size:14.5px;letter-spacing:0.3px;
                box-shadow:0 6px 20px rgba(99,102,241,0.4);">
        Register My Codeforces Handle →
      </a>
      <p style="margin:10px 0 0;font-size:12px;color:#475569;">
        Submit your Codeforces handle so we can track your submissions automatically.
      </p>
    </div>"""

        resend.Emails.send({
            "from": MAIL_FROM,
            "to":   [to_email],
            "subject": f"💻 Coding Round Invitation — {role}",
            "html": f"""
<div style="font-family:sans-serif;max-width:560px;margin:0 auto;background:#0f172a;
            color:#e2e8f0;border-radius:16px;overflow:hidden;">
  <div style="background:linear-gradient(135deg,#1e1b4b,#312e81);
              padding:32px 36px;text-align:center;">
    <div style="display:inline-block;background:linear-gradient(135deg,#6366f1,#8b5cf6);
                border-radius:14px;padding:12px 20px;font-size:28px;font-weight:900;
                color:#fff;letter-spacing:-0.5px;">HIRA ATS</div>
  </div>
  <div style="padding:36px;">
    <div style="font-size:48px;text-align:center;margin-bottom:16px;">💻</div>
    <h1 style="font-size:22px;font-weight:800;color:#818cf8;text-align:center;margin:0 0 8px;">
      Coding Round Invitation</h1>
    <p style="text-align:center;color:#94a3b8;font-size:14px;margin:0 0 24px;">
      Congratulations <strong style="color:#e2e8f0;">{name}</strong>! You have been invited to
      the coding round for <strong style="color:#c7d2fe;">{role}</strong>.</p>

    <div style="background:rgba(99,102,241,0.08);border:1px solid rgba(99,102,241,0.3);
                border-radius:12px;padding:20px 22px;margin-bottom:20px;">
      <p style="margin:0 0 12px;font-size:13px;font-weight:700;color:#a5b4fc;letter-spacing:0.5px;">
        YOUR PROBLEMS</p>
      <table style="width:100%;border-collapse:collapse;">
        <tbody>{problem_rows}</tbody>
      </table>
      {window_html}
    </div>

    <div style="background:rgba(15,23,42,0.6);border:1px solid #1e293b;
                border-radius:12px;padding:16px 18px;margin-bottom:20px;font-size:13px;color:#94a3b8;line-height:1.7;">
      <strong style="color:#e2e8f0;">Instructions:</strong><br/>
      1. Log in to <a href="https://codeforces.com" style="color:#818cf8;">codeforces.com</a>
         (create an account if you don't have one).<br/>
      2. Solve the problems above within the time window.<br/>
      3. Register your Codeforces handle below so we can verify your submissions.
    </div>

    {handle_btn}

    <div style="border-top:1px solid #1e293b;padding-top:20px;text-align:center;
                font-size:12px;color:#475569;">
      HIRA Recruitment Platform · Do not reply to this automated email.
    </div>
  </div>
</div>""",
        })
        return True
    except Exception:
        return False


def _send_disqualification_email(to_email: str, candidate_name: str,
                                  job_title: str, stage: str, reason: str = "") -> bool:
    """Send a disqualification notification email via Resend."""
    if not resend.api_key or not to_email:
        return False
    try:
        name = candidate_name or "Candidate"
        role = job_title or "the advertised position"
        stage_label = {
            "resume":   "Resume Screening",
            "aptitude": "Aptitude Assessment",
            "coding":   "Coding Round",
        }.get(stage, stage.replace("_"," ").title())

        reason_html = ""
        if reason:
            reason_html = f"""
    <div style="background:rgba(239,68,68,0.07);border:1px solid rgba(239,68,68,0.2);
                border-radius:10px;padding:14px 16px;margin:16px 0;font-size:13px;color:#cbd5e1;line-height:1.6;">
      <strong style="color:#f87171;">Reason:</strong> {reason}
    </div>"""

        resend.Emails.send({
            "from": MAIL_FROM,
            "to":   [to_email],
            "subject": f"Application Update — {role}",
            "html": f"""
<div style="font-family:sans-serif;max-width:560px;margin:0 auto;background:#0f172a;
            color:#e2e8f0;border-radius:16px;overflow:hidden;">
  <div style="background:linear-gradient(135deg,#1e1b4b,#312e81);
              padding:32px 36px;text-align:center;">
    <div style="display:inline-block;background:linear-gradient(135deg,#6366f1,#8b5cf6);
                border-radius:14px;padding:12px 20px;font-size:28px;font-weight:900;
                color:#fff;letter-spacing:-0.5px;">HIRA ATS</div>
  </div>
  <div style="padding:36px;">
    <div style="font-size:42px;text-align:center;margin-bottom:16px;">📋</div>
    <h1 style="font-size:20px;font-weight:800;color:#f8fafc;text-align:center;margin:0 0 8px;">
      Application Update</h1>
    <p style="text-align:center;color:#94a3b8;font-size:14px;margin:0 0 24px;">
      Dear <strong style="color:#e2e8f0;">{name}</strong>,</p>
    <p style="font-size:14px;color:#94a3b8;line-height:1.6;margin:0 0 20px;">
      Thank you for your interest in the role of
      <strong style="color:#e2e8f0;">{role}</strong> and for participating in our recruitment process.</p>
    <div style="background:rgba(239,68,68,0.08);border:1px solid rgba(239,68,68,0.3);
                border-radius:12px;padding:18px 22px;margin-bottom:20px;">
      <p style="margin:0 0 8px;font-size:14px;color:#e2e8f0;">
        After reviewing your performance in the
        <strong style="color:#f87171;">{stage_label}</strong>,
        we regret to inform you that you have <strong style="color:#f87171;">not been selected</strong>
        to proceed to the next stage of our hiring process.</p>
    </div>
    {reason_html}
    <p style="font-size:13.5px;color:#64748b;line-height:1.6;">
      We appreciate the time and effort you invested in this process.
      We encourage you to apply for future opportunities that match your skills and experience.</p>
    <div style="border-top:1px solid #1e293b;padding-top:20px;text-align:center;
                font-size:12px;color:#475569;margin-top:24px;">
      HIRA Recruitment Platform · Do not reply to this automated email.</div>
  </div>
</div>""",
        })
        return True
    except Exception:
        return False


DISQ_FILE = PREDICTIONS_DIR / "disqualified.json"


def _load_disqualified() -> list[dict]:
    if not DISQ_FILE.exists():
        return []
    try:
        with DISQ_FILE.open("r", encoding="utf-8") as fh:
            data = json.load(fh)
            return data if isinstance(data, list) else []
    except (json.JSONDecodeError, OSError):
        return []


def _append_disqualified(record: dict) -> None:
    records = _load_disqualified()
    records.insert(0, record)
    with DISQ_FILE.open("w", encoding="utf-8") as fh:
        json.dump(records, fh, indent=2, ensure_ascii=False)


# ─────────────────────────────────────────────────────────────
# Coding Round Routes
# ─────────────────────────────────────────────────────────────

@app.route("/admin/coding/sessions", methods=["GET", "OPTIONS"])
def coding_list_sessions() -> Response:
    """Admin: list all coding round sessions, optionally filtered by job_id."""
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err
    job_id = request.args.get("job_id", "").strip()
    q = CodingRoundSession.query
    if job_id:
        q = q.filter_by(job_id=job_id)
    sessions = q.order_by(CodingRoundSession.created_at.desc()).all()
    return jsonify({"sessions": [s.to_dict() for s in sessions]})


@app.route("/admin/coding/send-invites/<job_id>", methods=["POST", "OPTIONS"])
def coding_send_invites(job_id: str) -> Response:
    """Admin: send coding round invitation emails to all further-shortlisted candidates
    for the given job. Fetches Codeforces problems based on job coding settings."""
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err

    job = db.session.get(JobOpening, job_id)
    if not job:
        return jsonify({"error": "Job not found"}), 404
    if not job.coding_enabled:
        return jsonify({"error": "Coding round is not enabled for this job"}), 400

    # Find all further-shortlisted candidates for this job
    records     = _load_store()
    candidates  = [
        r for r in records
        if r.get("job_id") == job_id and r.get("result_status") == RESULT_FURTHER_SHORTLIST
    ]
    if not candidates:
        return jsonify({"error": "No further-shortlisted candidates found for this job"}), 400

    # Fetch Codeforces problems — split by difficulty to honour per-level counts
    try:
        from codeforces_client import get_problems, difficulty_to_rating_range
        import random
        all_problems = get_problems()

        easy_n   = int(job.easy_count   or 1)
        medium_n = int(job.medium_count or 1)
        hard_n   = int(job.hard_count   or 1)

        def _pick(diff_label: str, count: int) -> list:
            """Pick `count` random problems of the given difficulty."""
            if count <= 0:
                return []
            mn, mx = difficulty_to_rating_range(diff_label)
            pool = [p for p in all_problems if mn <= (p.get("rating") or 0) <= mx]
            if job.coding_tags:
                wanted = {t.strip().lower() for t in job.coding_tags.split(",") if t.strip()}
                pool = [p for p in pool
                        if wanted.intersection({tag.lower() for tag in p.get("tags", [])})]
            if not pool:
                return []
            return random.sample(pool, min(count, len(pool)))

        chosen_easy   = _pick("easy",   easy_n)
        chosen_medium = _pick("medium", medium_n)
        chosen_hard   = _pick("hard",   hard_n)

        if not (chosen_easy or chosen_medium or chosen_hard):
            return jsonify({"error": "No Codeforces problems found matching the configured settings"}), 502

        def _to_dict(p: dict, diff: str) -> dict:
            return {
                "contestId": p["contestId"],
                "index":     p["index"],
                "title":     p.get("name", ""),
                "url":       f"https://codeforces.com/problemset/problem/{p['contestId']}/{p['index']}",
                "rating":    p.get("rating"),
                "difficulty": diff,
                "tags":      p.get("tags", []),
            }

        problems_list = (
            [_to_dict(p, "easy")   for p in chosen_easy]   +
            [_to_dict(p, "medium") for p in chosen_medium] +
            [_to_dict(p, "hard")   for p in chosen_hard]
        )
    except Exception as exc:
        return jsonify({"error": f"Failed to fetch Codeforces problems: {exc}"}), 502

    frontend_url = os.environ.get("FRONTEND_URL", "http://localhost:5174")
    now          = _utcnow()
    emails_sent  = 0
    created      = 0
    skipped      = 0

    for rec in candidates:
        # Skip if already has a coding session
        existing = CodingRoundSession.query.filter_by(
            prediction_id=rec["id"], job_id=job_id
        ).first()
        if existing:
            skipped += 1
            continue

        sess = CodingRoundSession(
            prediction_id   = rec["id"],
            job_id          = job_id,
            candidate_email = rec.get("candidate_email", ""),
            candidate_name  = rec.get("candidate_name", ""),
            problems_json   = json.dumps(problems_list),
            total_problems  = len(problems_list),
            status          = "invited",
            email_sent_at   = now,
        )
        db.session.add(sess)
        db.session.flush()

        handle_url = f"{frontend_url}/coding/{sess.id}"
        sent = _send_coding_invite_email(
            to_email         = rec.get("candidate_email", ""),
            candidate_name   = rec.get("candidate_name", ""),
            job_title        = job.title,
            problems         = problems_list,
            coding_open_at   = job.coding_open_at,
            coding_close_at  = job.coding_close_at,
            handle_submit_url = handle_url,
        )
        if sent:
            emails_sent += 1
        created += 1

    db.session.commit()
    return jsonify({
        "ok":          True,
        "created":     created,
        "skipped":     skipped,
        "emails_sent": emails_sent,
        "problems":    problems_list,
    })


@app.route("/coding/<session_id>/handle", methods=["GET", "OPTIONS"])
def coding_get_session(session_id: str) -> Response:
    """Public: get coding session info (for the candidate handle-submit page)."""
    if request.method == "OPTIONS": return jsonify({}), 200
    sess = db.session.get(CodingRoundSession, session_id)
    if not sess:
        return jsonify({"error": "Invalid or expired coding round link"}), 404
    job = db.session.get(JobOpening, sess.job_id)
    return jsonify({
        "id":              sess.id,
        "candidate_name":  sess.candidate_name,
        "candidate_email": sess.candidate_email,
        "job_title":       job.title if job else "",
        "problems":        json.loads(sess.problems_json or "[]"),
        "status":          sess.status,
        "cf_handle":       sess.cf_handle,
        "coding_open_at":  _iso_utc(job.coding_open_at)  if job else None,
        "coding_close_at": _iso_utc(job.coding_close_at) if job else None,
    })


@app.route("/coding/<session_id>/submit-handle", methods=["POST", "OPTIONS"])
def coding_submit_handle(session_id: str) -> Response:
    """Public: candidate submits their Codeforces handle."""
    if request.method == "OPTIONS": return jsonify({}), 200
    sess = db.session.get(CodingRoundSession, session_id)
    if not sess:
        return jsonify({"error": "Invalid or expired coding round link"}), 404
    data   = request.get_json(silent=True) or {}
    handle = (data.get("cf_handle") or "").strip()
    if not handle:
        return jsonify({"error": "Codeforces handle is required"}), 400
    sess.cf_handle    = handle
    sess.status       = "handle_set"
    sess.submitted_at = _utcnow()
    db.session.commit()
    return jsonify({"ok": True, "cf_handle": handle})


@app.route("/admin/coding/fetch-results/<job_id>", methods=["POST", "OPTIONS"])
def coding_fetch_results(job_id: str) -> Response:
    """Admin: poll Codeforces API for each candidate's submissions and update weighted scores."""
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err

    job = db.session.get(JobOpening, job_id)
    if not job:
        return jsonify({"error": "Job not found"}), 404

    sessions = CodingRoundSession.query.filter_by(job_id=job_id).all()
    if not sessions:
        return jsonify({"error": "No coding sessions found for this job"}), 404

    # Scoring weights from job config
    easy_w   = float(job.easy_weight   or 1.0)
    medium_w = float(job.medium_weight or 2.0)
    hard_w   = float(job.hard_weight   or 3.0)

    updated    = 0
    errors_out = []

    for sess in sessions:
        if not sess.cf_handle:
            continue
        try:
            problems = json.loads(sess.problems_json or "[]")
            cf_url = f"https://codeforces.com/api/user.status?handle={sess.cf_handle}&count=500"
            import requests as _req
            resp = _req.get(cf_url, timeout=15)
            resp.raise_for_status()
            cf_data = resp.json()
            if cf_data.get("status") != "OK":
                errors_out.append(f"{sess.cf_handle}: CF API error — {cf_data.get('comment','')}")
                continue

            submissions = cf_data.get("result", [])
            # Build solved set: (contestId, index) with verdict OK
            solved_set = set()
            for sub in submissions:
                if sub.get("verdict") == "OK":
                    prob = sub.get("problem", {})
                    solved_set.add((prob.get("contestId"), prob.get("index")))

            # Count solved per difficulty
            easy_solved   = 0
            medium_solved = 0
            hard_solved   = 0
            solved_count  = 0

            for p in problems:
                key = (p.get("contestId"), p.get("index"))
                if key in solved_set:
                    solved_count += 1
                    diff = (p.get("difficulty") or "easy").lower()
                    if diff == "easy":    easy_solved   += 1
                    elif diff == "medium": medium_solved += 1
                    elif diff == "hard":   hard_solved   += 1
                    else:                  easy_solved   += 1  # unknown → treat as easy

            total = len(problems)

            # Weighted score: sum of (solved × weight) / max_possible × 100
            max_pts = (
                sum(1 for p in problems if (p.get("difficulty") or "easy").lower() == "easy")   * easy_w +
                sum(1 for p in problems if (p.get("difficulty") or "easy").lower() == "medium") * medium_w +
                sum(1 for p in problems if (p.get("difficulty") or "easy").lower() == "hard")   * hard_w
            )
            raw_pts = easy_solved * easy_w + medium_solved * medium_w + hard_solved * hard_w
            weighted_pct = round(raw_pts / max_pts * 100, 2) if max_pts > 0 else 0.0
            simple_pct   = round(solved_count / total * 100, 2) if total else 0.0

            sess.problems_solved = solved_count
            sess.total_problems  = total
            sess.easy_solved     = easy_solved
            sess.medium_solved   = medium_solved
            sess.hard_solved     = hard_solved
            sess.score           = simple_pct
            sess.weighted_score  = weighted_pct
            sess.result_json     = json.dumps({
                "submissions_checked": len(submissions),
                "solved":    solved_count, "total":   total,
                "easy_solved": easy_solved, "medium_solved": medium_solved, "hard_solved": hard_solved,
                "weighted_score": weighted_pct, "weights": {"easy": easy_w, "medium": medium_w, "hard": hard_w},
            })
            sess.status = "results_fetched"
            updated += 1
        except Exception as exc:
            errors_out.append(f"{sess.cf_handle}: {exc}")

    db.session.commit()
    return jsonify({"ok": True, "updated": updated, "errors": errors_out})


@app.route("/admin/coding/announce/<job_id>", methods=["POST", "OPTIONS"])
def coding_announce(job_id: str) -> Response:
    """Admin: shortlist or disqualify candidates based on coding round scores.
    Body: { action: 'shortlist'|'disqualify', ids: [session_id,...], reason: '' }
    """
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err

    job = db.session.get(JobOpening, job_id)
    if not job:
        return jsonify({"error": "Job not found"}), 404

    data   = request.get_json(silent=True) or {}
    ids    = data.get("ids") or []
    action = (data.get("action") or "shortlist").strip().lower()
    reason = (data.get("reason") or "").strip()

    if not ids:
        return jsonify({"error": "No session IDs provided"}), 400
    if action not in ("shortlist", "disqualify"):
        return jsonify({"error": "action must be 'shortlist' or 'disqualify'"}), 400

    id_set      = set(ids)
    emails_sent = 0
    updated     = 0
    now_iso     = datetime.now(timezone.utc).isoformat()
    now_dt      = datetime.now(timezone.utc)

    # Load predictions to update result_status
    predictions = _load_store()
    pred_by_id  = {r["id"]: r for r in predictions}

    sessions = CodingRoundSession.query.filter(
        CodingRoundSession.id.in_(list(id_set)),
        CodingRoundSession.job_id == job_id,
    ).all()

    for sess in sessions:
        if action == "shortlist":
            # Mark prediction as further_shortlisted (coding round passed)
            pred = pred_by_id.get(sess.prediction_id)
            if pred:
                pred["result_status"]      = RESULT_FURTHER_SHORTLIST
                pred["announced_at"]       = now_iso
                pred["coding_shortlisted"] = True
            sess.status = "results_fetched"  # keep, mark with a flag
            # Send congratulation email
            if resend.api_key and sess.candidate_email:
                try:
                    resend.Emails.send({
                        "from": MAIL_FROM,
                        "to":   [sess.candidate_email],
                        "subject": f"🎉 Coding Round Cleared — {job.title}",
                        "html": f"""
<div style="font-family:sans-serif;max-width:560px;margin:0 auto;background:#0f172a;
            color:#e2e8f0;border-radius:16px;overflow:hidden;">
  <div style="background:linear-gradient(135deg,#064e3b,#065f46);padding:32px 36px;text-align:center;">
    <div style="display:inline-block;background:linear-gradient(135deg,#10b981,#059669);
                border-radius:14px;padding:12px 20px;font-size:28px;font-weight:900;color:#fff;">HIRA ATS</div>
  </div>
  <div style="padding:36px;">
    <div style="font-size:48px;text-align:center;margin-bottom:16px;">🎉</div>
    <h1 style="font-size:22px;font-weight:800;color:#34d399;text-align:center;margin:0 0 8px;">
      Coding Round Cleared!</h1>
    <p style="text-align:center;color:#94a3b8;font-size:14px;margin:0 0 28px;">
      Congratulations <strong style="color:#e2e8f0;">{sess.candidate_name or 'Candidate'}</strong>!</p>
    <div style="background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.3);
                border-radius:12px;padding:20px 24px;margin-bottom:24px;">
      <p style="margin:0 0 8px;font-size:14px;color:#e2e8f0;">
        You have <strong style="color:#34d399;">CLEARED</strong> the coding round for:</p>
      <p style="margin:0;font-size:18px;font-weight:700;color:#f8fafc;">{job.title}</p>
      {f'<p style="margin:8px 0 0;font-size:13px;color:#64748b;">Score: <strong style="color:#34d399;">{sess.weighted_score:.1f}%</strong> (weighted)</p>' if sess.weighted_score is not None else ''}
    </div>
    <p style="font-size:14px;color:#94a3b8;line-height:1.6;">
      Our hiring team will be in touch shortly with the next steps.</p>
    <div style="border-top:1px solid #1e293b;padding-top:20px;text-align:center;font-size:12px;color:#475569;">
      HIRA Recruitment Platform · Do not reply to this email.</div>
  </div>
</div>""",
                    })
                    emails_sent += 1
                except Exception:
                    pass
        else:  # disqualify
            sess.disqualified = True
            sess.status       = "disqualified"
            pred = pred_by_id.get(sess.prediction_id)
            if pred:
                pred["result_status"] = RESULT_REJECTED
                pred["announced_at"]  = now_iso

            # Record in disqualified store
            _append_disqualified({
                "id":              str(uuid.uuid4()),
                "prediction_id":   sess.prediction_id,
                "job_id":          job_id,
                "job_title":       job.title,
                "candidate_name":  sess.candidate_name,
                "candidate_email": sess.candidate_email,
                "disqualified_at": now_iso,
                "stage":           "coding",
                "reason":          reason or f"Did not meet the coding round threshold. Score: {sess.weighted_score}%",
                "ats_score":       pred.get("score") if pred else None,
                "aptitude_score":  pred.get("aptitude_score") if pred else None,
                "coding_score":    sess.weighted_score,
                "created_at":      now_iso,
            })

            # Send disqualification email
            sent = _send_disqualification_email(
                to_email=sess.candidate_email,
                candidate_name=sess.candidate_name,
                job_title=job.title,
                stage="coding",
                reason=reason,
            )
            if sent:
                emails_sent += 1

        updated += 1

    db.session.commit()
    _save_store(list(pred_by_id.values()))
    return jsonify({"ok": True, "updated": updated, "emails_sent": emails_sent, "action": action})


@app.route("/admin/disqualified", methods=["GET", "OPTIONS"])
def list_disqualified() -> Response:
    """Admin: list all disqualified candidates across all jobs/stages."""
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err

    records = _load_disqualified()

    job_id = request.args.get("job_id", "").strip()
    if job_id:
        records = [r for r in records if r.get("job_id") == job_id]

    stage = request.args.get("stage", "").strip()
    if stage:
        records = [r for r in records if r.get("stage") == stage]

    return jsonify({"disqualified": records, "total": len(records)})


# ─────────────────────────────────────────────────────────────
# Technical Interview Routes
# ─────────────────────────────────────────────────────────────

def _send_technical_invite_email(
    to_email: str,
    candidate_name: str,
    job_title: str,
    interview_url: str,
    open_at=None,
    close_at=None,
) -> bool:
    if not resend.api_key or not to_email:
        return False
    try:
        name = candidate_name or "Candidate"
        role = job_title or "the advertised position"
        window_rows = ""
        if open_at:
            window_rows += (f"<tr><td style='padding:6px 10px;color:#94a3b8;font-size:13px;'>Interview opens</td>"
                            f"<td style='padding:6px 10px;color:#e2e8f0;font-size:13.5px;font-weight:700;'>"
                            f"🕒 {_format_dt_for_email(open_at)}</td></tr>")
        if close_at:
            window_rows += (f"<tr><td style='padding:6px 10px;color:#94a3b8;font-size:13px;'>Interview closes</td>"
                            f"<td style='padding:6px 10px;color:#f87171;font-size:13.5px;font-weight:700;'>"
                            f"⏰ {_format_dt_for_email(close_at)}</td></tr>")
        window_block = ""
        if window_rows:
            window_block = f"""
    <div style="margin:16px 0;text-align:left;">
      <p style="margin:0 0 8px;font-size:13px;color:#94a3b8;font-weight:700;letter-spacing:0.3px;">INTERVIEW WINDOW</p>
      <table style="width:100%;border-collapse:collapse;background:rgba(15,23,42,0.55);border-radius:10px;overflow:hidden;">
        <tbody>{window_rows}</tbody>
      </table>
    </div>"""

        resend.Emails.send({
            "from": MAIL_FROM,
            "to":   [to_email],
            "subject": f"🎤 Technical Interview Invitation — {role}",
            "html": f"""
<div style="font-family:sans-serif;max-width:560px;margin:0 auto;background:#0f172a;
            color:#e2e8f0;border-radius:16px;overflow:hidden;">
  <div style="background:linear-gradient(135deg,#1e1b4b,#312e81);padding:32px 36px;text-align:center;">
    <div style="display:inline-block;background:linear-gradient(135deg,#6366f1,#8b5cf6);
                border-radius:14px;padding:12px 20px;font-size:28px;font-weight:900;
                color:#fff;letter-spacing:-0.5px;">HIRA ATS</div>
  </div>
  <div style="padding:36px;">
    <div style="font-size:48px;text-align:center;margin-bottom:16px;">🎤</div>
    <h1 style="font-size:22px;font-weight:800;color:#818cf8;text-align:center;margin:0 0 8px;">
      Technical Interview Invitation</h1>
    <p style="text-align:center;color:#94a3b8;font-size:14px;margin:0 0 24px;">
      Congratulations <strong style="color:#e2e8f0;">{name}</strong>! You have been selected for
      the technical interview round for <strong style="color:#c7d2fe;">{role}</strong>.</p>
    <div style="background:rgba(99,102,241,0.08);border:1px solid rgba(99,102,241,0.3);
                border-radius:12px;padding:20px 22px;margin-bottom:20px;">
      <p style="margin:0 0 12px;font-size:13px;font-weight:700;color:#a5b4fc;letter-spacing:0.5px;">
        ABOUT THE INTERVIEW</p>
      <ul style="margin:0;padding-left:18px;color:#94a3b8;font-size:13.5px;line-height:2;">
        <li>AI-powered technical interview with written answers</li>
        <li>Topics: OS, DBMS, Computer Networks, System Design, Language-specific</li>
        <li>Choose your primary programming language at the start</li>
        <li>Your answers are evaluated by AI and reviewed by the hiring team</li>
      </ul>
      {window_block}
    </div>
    <div style="text-align:center;margin:24px 0;">
      <a href="{interview_url}"
         style="display:inline-block;background:linear-gradient(135deg,#6366f1,#8b5cf6);
                color:#fff;text-decoration:none;border-radius:10px;padding:14px 36px;
                font-weight:700;font-size:15px;letter-spacing:0.3px;
                box-shadow:0 6px 20px rgba(99,102,241,0.4);">
        Start Technical Interview →
      </a>
    </div>
    <p style="font-size:12px;color:#475569;text-align:center;line-height:1.6;">
      This link is <strong style="color:#94a3b8;">personal</strong> — do not share it.<br/>
      Your responses will be evaluated and reviewed by the hiring team.
    </p>
    <div style="border-top:1px solid #1e293b;padding-top:20px;text-align:center;
                font-size:12px;color:#475569;">
      HIRA Recruitment Platform · Do not reply to this automated email.</div>
  </div>
</div>""",
        })
        return True
    except Exception:
        return False


# ── Admin: list sessions ──────────────────────────────────────

@app.route("/technical/sessions", methods=["GET", "OPTIONS"])
def tech_list_sessions() -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err
    job_id = request.args.get("job_id", "").strip()
    q = TechnicalInterviewSession.query
    if job_id:
        q = q.filter_by(job_id=job_id)
    sessions = q.order_by(TechnicalInterviewSession.created_at.desc()).all()
    return jsonify({"sessions": [s.to_dict() for s in sessions]})


# ── Admin: send invites to coding-shortlisted candidates ─────

@app.route("/admin/technical/send-invites/<job_id>", methods=["POST", "OPTIONS"])
def tech_send_invites(job_id: str) -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err

    job = db.session.get(JobOpening, job_id)
    if not job: return jsonify({"error": "Job not found"}), 404
    if not job.technical_enabled:
        return jsonify({"error": "Technical interview not enabled for this job"}), 400

    records    = _load_store()
    candidates = [
        r for r in records
        if r.get("job_id") == job_id and r.get("result_status") in (
            RESULT_FURTHER_SHORTLIST, "coding_shortlisted"
        )
    ]
    if not candidates:
        return jsonify({"error": "No coding-shortlisted candidates found for this job"}), 400

    frontend_url = os.environ.get("FRONTEND_URL", "http://localhost:5174")
    now          = _utcnow()
    created = skipped = emails_sent = 0

    for rec in candidates:
        existing = TechnicalInterviewSession.query.filter_by(
            prediction_id=rec["id"], job_id=job_id
        ).first()
        if existing:
            skipped += 1
            continue

        sess = TechnicalInterviewSession(
            prediction_id   = rec["id"],
            job_id          = job_id,
            candidate_email = rec.get("candidate_email", ""),
            candidate_name  = rec.get("candidate_name", ""),
            status          = "invited",
            email_sent_at   = now,
        )
        db.session.add(sess)
        db.session.flush()

        url  = f"{frontend_url}/technical/{sess.token}"
        sent = _send_technical_invite_email(
            to_email       = rec.get("candidate_email", ""),
            candidate_name = rec.get("candidate_name", ""),
            job_title      = job.title,
            interview_url  = url,
            open_at        = job.technical_open_at,
            close_at       = job.technical_close_at,
        )
        if sent:
            emails_sent += 1
        created += 1

    db.session.commit()
    return jsonify({"ok": True, "created": created, "skipped": skipped, "emails_sent": emails_sent})


# ── Candidate: load session by token ─────────────────────────

@app.route("/technical/<token>", methods=["GET", "OPTIONS"])
def tech_get_session(token: str) -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    sess = TechnicalInterviewSession.query.filter_by(token=token).first()
    if not sess:
        return jsonify({"error": "Invalid or expired interview link"}), 404
    job  = db.session.get(JobOpening, sess.job_id)
    data = sess.to_dict()
    data["job_title"]          = job.title if job else ""
    data["technical_open_at"]  = _iso_utc(job.technical_open_at)  if job else None
    data["technical_close_at"] = _iso_utc(job.technical_close_at) if job else None
    data["available_topics"]   = (job.technical_topics or "").split(",") if job else []
    data["q_count"]            = job.technical_q_count or 10 if job else 10

    # Window enforcement
    if job and job.technical_close_at:
        now = _utcnow()
        if _naive_utc(job.technical_close_at) < now and sess.status == "invited":
            data["block_reason"] = "The interview window has closed."

    return jsonify({"session": data})


# ── Candidate: start — pick language, generate questions ─────

@app.route("/technical/<token>/start", methods=["POST", "OPTIONS"])
def tech_start(token: str) -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200

    sess = TechnicalInterviewSession.query.filter_by(token=token).first()
    if not sess: return jsonify({"error": "Invalid token"}), 404
    if sess.status == "submitted":
        return jsonify({"error": "You have already completed this interview"}), 400

    # If already started, return current state
    if sess.status == "started":
        return jsonify({"session": sess.to_dict()})

    body     = request.get_json(silent=True) or {}
    language = (body.get("language") or "Python").strip()

    job = db.session.get(JobOpening, sess.job_id)
    if not job: return jsonify({"error": "Job not found"}), 404

    # Window check
    now = _utcnow()
    if job.technical_close_at and _naive_utc(job.technical_close_at) < now:
        return jsonify({"error": "The interview window has closed."}), 403

    # Generate questions via Qwen
    try:
        from technical_interview import generate_questions, TOPIC_CATALOGUE
    except ImportError as exc:
        return jsonify({"error": f"Technical interview engine not available: {exc}"}), 500

    raw_topics = (job.technical_topics or "").strip()
    topics = [t.strip() for t in raw_topics.split(",") if t.strip()] if raw_topics else None
    q_count = max(5, min(20, job.technical_q_count or 10))

    questions = generate_questions(
        candidate_id = sess.id,
        language     = language,
        topics       = topics,
        count        = q_count,
    )

    sess.language       = language
    sess.questions_json = json.dumps(questions)
    sess.answers_json   = json.dumps([])
    sess.status         = "started"
    sess.started_at     = now
    db.session.commit()

    return jsonify({"session": sess.to_dict()})


# ── Candidate: submit one answer at a time ───────────────────

@app.route("/technical/<token>/answer", methods=["POST", "OPTIONS"])
def tech_submit_answer(token: str) -> Response:
    """
    Body: { question_id: int, answer: str }
    Evaluates the answer via Qwen and stores it.
    Returns { score, max_score, feedback } for immediate display.
    """
    if request.method == "OPTIONS": return jsonify({}), 200

    sess = TechnicalInterviewSession.query.filter_by(token=token).first()
    if not sess: return jsonify({"error": "Invalid token"}), 404
    if sess.status != "started":
        return jsonify({"error": "Interview not started or already submitted"}), 400

    body = request.get_json(silent=True) or {}
    qid  = int(body.get("question_id", 0))
    ans  = (body.get("answer") or "").strip()

    questions = json.loads(sess.questions_json or "[]")
    q_obj = next((q for q in questions if q["id"] == qid), None)
    if not q_obj:
        return jsonify({"error": f"Question {qid} not found"}), 404

    try:
        from technical_interview import evaluate_answer
    except ImportError as exc:
        return jsonify({"error": str(exc)}), 500

    result = evaluate_answer(
        question  = q_obj["question"],
        answer    = ans,
        language  = sess.language,
        max_score = q_obj.get("max_score", 10),
    )

    # Update answers_json
    answers = json.loads(sess.answers_json or "[]")
    # Replace if already answered, else append
    answers = [a for a in answers if a.get("id") != qid]
    answers.append({
        "id":        qid,
        "answer":    ans,
        "score":     result["score"],
        "max_score": result["max_score"],
        "correct":   result["correct"],
        "feedback":  result["feedback"],
    })
    sess.answers_json = json.dumps(answers)
    db.session.commit()

    return jsonify({
        "question_id": qid,
        "score":       result["score"],
        "max_score":   result["max_score"],
        "correct":     result["correct"],
        "feedback":    result["feedback"],
    })


# ── Candidate: finish — mark submitted, compute final score ──

@app.route("/technical/<token>/finish", methods=["POST", "OPTIONS"])
def tech_finish(token: str) -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200

    sess = TechnicalInterviewSession.query.filter_by(token=token).first()
    if not sess: return jsonify({"error": "Invalid token"}), 404

    if sess.status == "submitted":
        return jsonify({"session": sess.to_dict()})
    if sess.status != "started":
        return jsonify({"error": "Interview not started"}), 400

    answers   = json.loads(sess.answers_json or "[]")
    questions = json.loads(sess.questions_json or "[]")

    total_scored  = sum(a.get("score", 0) for a in answers)
    total_max     = sum(q.get("max_score", 10) for q in questions) or 1
    overall_pct   = round(total_scored / total_max * 100, 2)

    sess.score        = overall_pct
    sess.status       = "submitted"
    sess.submitted_at = _utcnow()
    db.session.commit()

    # Write score back to prediction store
    records = _load_store()
    for rec in records:
        if rec.get("id") == sess.prediction_id:
            rec["technical_score"]  = overall_pct
            rec["technical_status"] = "submitted"
            break
    _save_store(records)

    return jsonify({"session": sess.to_dict(), "score": overall_pct})


# ── Admin: get full session detail (questions + answers) ─────

@app.route("/technical/<token>/detail", methods=["GET", "OPTIONS"])
def tech_detail(token: str) -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err
    sess = TechnicalInterviewSession.query.filter_by(token=token).first()
    if not sess: return jsonify({"error": "Not found"}), 404
    return jsonify({"session": sess.to_dict()})


# ── Admin: announce final shortlist from technical round ─────

@app.route("/admin/technical/announce/<job_id>", methods=["POST", "OPTIONS"])
def tech_announce(job_id: str) -> Response:
    """Body: { action: 'shortlist'|'disqualify', ids: [session_id,...], reason: '' }"""
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err

    job = db.session.get(JobOpening, job_id)
    if not job: return jsonify({"error": "Job not found"}), 404

    data   = request.get_json(silent=True) or {}
    ids    = set(data.get("ids") or [])
    action = (data.get("action") or "shortlist").strip().lower()
    reason = (data.get("reason") or "").strip()

    if not ids: return jsonify({"error": "No session IDs provided"}), 400
    if action not in ("shortlist", "disqualify"):
        return jsonify({"error": "action must be shortlist or disqualify"}), 400

    sessions = TechnicalInterviewSession.query.filter(
        TechnicalInterviewSession.id.in_(list(ids)),
        TechnicalInterviewSession.job_id == job_id,
    ).all()

    predictions = _load_store()
    pred_by_id  = {r["id"]: r for r in predictions}
    now_iso     = datetime.now(timezone.utc).isoformat()
    emails_sent = updated = 0

    for sess in sessions:
        pred = pred_by_id.get(sess.prediction_id)
        if action == "shortlist":
            if pred:
                pred["result_status"] = "final_shortlisted"
                pred["announced_at"]  = now_iso
            if resend.api_key and sess.candidate_email:
                try:
                    resend.Emails.send({
                        "from": MAIL_FROM,
                        "to":   [sess.candidate_email],
                        "subject": f"🎉 Final Shortlist — {job.title}",
                        "html": f"""
<div style="font-family:sans-serif;max-width:560px;margin:0 auto;background:#0f172a;
            color:#e2e8f0;border-radius:16px;overflow:hidden;">
  <div style="background:linear-gradient(135deg,#064e3b,#065f46);padding:32px 36px;text-align:center;">
    <div style="display:inline-block;background:linear-gradient(135deg,#10b981,#059669);
                border-radius:14px;padding:12px 20px;font-size:28px;font-weight:900;color:#fff;">HIRA ATS</div>
  </div>
  <div style="padding:36px;text-align:center;">
    <div style="font-size:52px;margin-bottom:16px;">🎉</div>
    <h1 style="font-size:22px;font-weight:800;color:#34d399;margin:0 0 8px;">Congratulations!</h1>
    <p style="color:#94a3b8;font-size:14px;margin:0 0 24px;">
      You have been <strong style="color:#34d399;">FINALLY SHORTLISTED</strong> for
      <strong style="color:#f8fafc;">{job.title}</strong>.</p>
    <p style="font-size:14px;color:#64748b;line-height:1.7;">
      Our HR team will contact you shortly with the next steps. 
      Thank you for completing all rounds of our recruitment process.</p>
    <div style="border-top:1px solid #1e293b;padding-top:20px;margin-top:24px;font-size:12px;color:#475569;">
      HIRA Recruitment Platform</div>
  </div>
</div>""",
                    })
                    emails_sent += 1
                except Exception:
                    pass
        else:
            if pred:
                pred["result_status"] = RESULT_REJECTED
                pred["announced_at"]  = now_iso
            _append_disqualified({
                "id":              str(uuid.uuid4()),
                "prediction_id":   sess.prediction_id,
                "job_id":          job_id,
                "job_title":       job.title,
                "candidate_name":  sess.candidate_name,
                "candidate_email": sess.candidate_email,
                "disqualified_at": now_iso,
                "stage":           "technical",
                "reason":          reason or "Did not meet technical interview threshold.",
                "ats_score":       pred.get("score") if pred else None,
                "aptitude_score":  pred.get("aptitude_score") if pred else None,
                "coding_score":    pred.get("coding_score") if pred else None,
                "created_at":      now_iso,
            })
            sent = _send_disqualification_email(
                sess.candidate_email, sess.candidate_name, job.title, "technical", reason)
            if sent: emails_sent += 1
        updated += 1

    _save_store(list(pred_by_id.values()))
    db.session.commit()
    return jsonify({"ok": True, "updated": updated, "emails_sent": emails_sent})


# ─────────────────────────────────────────────────────────────
# HR Interview Routes
# ─────────────────────────────────────────────────────────────

def _send_hr_invite_email(
    to_email: str,
    candidate_name: str,
    job_title: str,
    interview_url: str,
    open_at=None,
    close_at=None,
) -> bool:
    if not resend.api_key or not to_email:
        return False
    try:
        name = candidate_name or "Candidate"
        role = job_title or "the advertised position"
        window_rows = ""
        if open_at:
            window_rows += (f"<tr><td style='padding:6px 10px;color:#94a3b8;font-size:13px;'>Interview opens</td>"
                            f"<td style='padding:6px 10px;color:#e2e8f0;font-size:13.5px;font-weight:700;'>"
                            f"🕒 {_format_dt_for_email(open_at)}</td></tr>")
        if close_at:
            window_rows += (f"<tr><td style='padding:6px 10px;color:#94a3b8;font-size:13px;'>Interview closes</td>"
                            f"<td style='padding:6px 10px;color:#f87171;font-size:13.5px;font-weight:700;'>"
                            f"⏰ {_format_dt_for_email(close_at)}</td></tr>")
        window_block = ""
        if window_rows:
            window_block = f"""
    <div style="margin:16px 0;text-align:left;">
      <p style="margin:0 0 8px;font-size:13px;color:#94a3b8;font-weight:700;letter-spacing:0.3px;">INTERVIEW WINDOW</p>
      <table style="width:100%;border-collapse:collapse;background:rgba(15,23,42,0.55);border-radius:10px;overflow:hidden;">
        <tbody>{window_rows}</tbody>
      </table>
    </div>"""

        resend.Emails.send({
            "from": MAIL_FROM,
            "to":   [to_email],
            "subject": f"🧑‍💼 HR Interview Invitation — {role}",
            "html": f"""
<div style="font-family:sans-serif;max-width:560px;margin:0 auto;background:#0f172a;
            color:#e2e8f0;border-radius:16px;overflow:hidden;">
  <div style="background:linear-gradient(135deg,#1e1b4b,#312e81);padding:32px 36px;text-align:center;">
    <div style="display:inline-block;background:linear-gradient(135deg,#6366f1,#8b5cf6);
                border-radius:14px;padding:12px 20px;font-size:28px;font-weight:900;
                color:#fff;letter-spacing:-0.5px;">HIRA ATS</div>
  </div>
  <div style="padding:36px;">
    <div style="font-size:48px;text-align:center;margin-bottom:16px;">🧑‍💼</div>
    <h1 style="font-size:22px;font-weight:800;color:#818cf8;text-align:center;margin:0 0 8px;">
      HR Interview Invitation</h1>
    <p style="text-align:center;color:#94a3b8;font-size:14px;margin:0 0 24px;">
      Congratulations <strong style="color:#e2e8f0;">{name}</strong>! You have been selected for
      the HR interview round for <strong style="color:#c7d2fe;">{role}</strong>.</p>
    <div style="background:rgba(99,102,241,0.08);border:1px solid rgba(99,102,241,0.3);
                border-radius:12px;padding:20px 22px;margin-bottom:20px;">
      <p style="margin:0 0 12px;font-size:13px;font-weight:700;color:#a5b4fc;letter-spacing:0.5px;">
        ABOUT THE INTERVIEW</p>
      <ul style="margin:0;padding-left:18px;color:#94a3b8;font-size:13.5px;line-height:2;">
        <li>AI-powered HR interview with speech-to-text response</li>
        <li>Questions cover logical thinking, behavioral, situational, and self-introduction</li>
        <li>Answer each question by speaking — your speech is transcribed automatically</li>
        <li>Your answers are evaluated by AI and reviewed by the hiring team</li>
      </ul>
      {window_block}
    </div>
    <div style="text-align:center;margin:24px 0;">
      <a href="{interview_url}"
         style="display:inline-block;background:linear-gradient(135deg,#6366f1,#8b5cf6);
                color:#fff;text-decoration:none;border-radius:10px;padding:14px 36px;
                font-weight:700;font-size:15px;letter-spacing:0.3px;
                box-shadow:0 6px 20px rgba(99,102,241,0.4);">
        Start HR Interview →
      </a>
    </div>
    <p style="font-size:12px;color:#475569;text-align:center;line-height:1.6;">
      This link is <strong style="color:#94a3b8;">personal</strong> — do not share it.<br/>
      Your responses will be evaluated and reviewed by the hiring team.
    </p>
    <div style="border-top:1px solid #1e293b;padding-top:20px;text-align:center;
                font-size:12px;color:#475569;">
      HIRA Recruitment Platform · Do not reply to this automated email.</div>
  </div>
</div>""",
        })
        return True
    except Exception:
        return False


# ── Admin: list HR sessions ───────────────────────────────────

@app.route("/hr/sessions", methods=["GET", "OPTIONS"])
def hr_list_sessions() -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err
    job_id = request.args.get("job_id", "").strip()
    q = HRInterviewSession.query
    if job_id:
        q = q.filter_by(job_id=job_id)
    sessions = q.order_by(HRInterviewSession.created_at.desc()).all()
    return jsonify({"sessions": [s.to_dict() for s in sessions]})


# ── Admin: send HR invites ────────────────────────────────────

@app.route("/admin/hr/send-invites/<job_id>", methods=["POST", "OPTIONS"])
def hr_send_invites(job_id: str) -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err

    job = db.session.get(JobOpening, job_id)
    if not job: return jsonify({"error": "Job not found"}), 404
    if not job.hr_enabled:
        return jsonify({"error": "HR interview not enabled for this job"}), 400

    records    = _load_store()
    candidates = [
        r for r in records
        if r.get("job_id") == job_id and r.get("result_status") == "final_shortlisted"
    ]
    if not candidates:
        return jsonify({"error": "No final-shortlisted candidates found for this job"}), 400

    frontend_url = os.environ.get("FRONTEND_URL", "http://localhost:5174")
    now          = _utcnow()
    created = skipped = emails_sent = 0

    for rec in candidates:
        existing = HRInterviewSession.query.filter_by(
            prediction_id=rec["id"], job_id=job_id
        ).first()
        if existing:
            skipped += 1
            continue

        sess = HRInterviewSession(
            prediction_id   = rec["id"],
            job_id          = job_id,
            candidate_email = rec.get("candidate_email", ""),
            candidate_name  = rec.get("candidate_name", ""),
            candidate_role  = job.title,
            status          = "invited",
            email_sent_at   = now,
        )
        db.session.add(sess)
        db.session.flush()

        url  = f"{frontend_url}/hr/{sess.token}"
        sent = _send_hr_invite_email(
            to_email       = rec.get("candidate_email", ""),
            candidate_name = rec.get("candidate_name", ""),
            job_title      = job.title,
            interview_url  = url,
            open_at        = job.hr_open_at,
            close_at       = job.hr_close_at,
        )
        if sent:
            emails_sent += 1
        created += 1

    db.session.commit()
    return jsonify({"ok": True, "created": created, "skipped": skipped, "emails_sent": emails_sent})


# ── Candidate: load session by token ─────────────────────────

@app.route("/hr/<token>", methods=["GET", "OPTIONS"])
def hr_get_session(token: str) -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    sess = HRInterviewSession.query.filter_by(token=token).first()
    if not sess:
        return jsonify({"error": "Invalid or expired HR interview link"}), 404
    job  = db.session.get(JobOpening, sess.job_id)
    data = sess.to_dict()
    data["job_title"]   = job.title if job else ""
    data["hr_open_at"]  = _iso_utc(job.hr_open_at)  if job else None
    data["hr_close_at"] = _iso_utc(job.hr_close_at) if job else None
    data["q_count"]     = job.hr_q_count or 8 if job else 8

    # Window enforcement
    if job and job.hr_close_at:
        now = _utcnow()
        if _naive_utc(job.hr_close_at) < now and sess.status == "invited":
            data["block_reason"] = "The HR interview window has closed."

    return jsonify({"session": data})


# ── Candidate: start — set experience/role, generate questions ─

@app.route("/hr/<token>/start", methods=["POST", "OPTIONS"])
def hr_start(token: str) -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200

    sess = HRInterviewSession.query.filter_by(token=token).first()
    if not sess: return jsonify({"error": "Invalid token"}), 404
    if sess.status == "submitted":
        return jsonify({"error": "You have already completed this interview"}), 400
    if sess.status == "started":
        return jsonify({"session": sess.to_dict()})

    body       = request.get_json(silent=True) or {}
    experience = (body.get("experience") or "").strip()

    job = db.session.get(JobOpening, sess.job_id)
    if not job: return jsonify({"error": "Job not found"}), 404

    # Window check
    now = _utcnow()
    if job.hr_close_at and _naive_utc(job.hr_close_at) < now:
        return jsonify({"error": "The HR interview window has closed."}), 403

    # Generate questions via Qwen
    try:
        from hr_interview import generate_hr_questions
    except ImportError as exc:
        return jsonify({"error": f"HR interview engine not available: {exc}"}), 500

    q_count = max(4, min(15, job.hr_q_count or 8))

    questions = generate_hr_questions(
        candidate_id = sess.id,
        role         = sess.candidate_role or job.title,
        experience   = experience,
        count        = q_count,
    )

    sess.candidate_exp  = experience
    sess.questions_json = json.dumps(questions)
    sess.answers_json   = json.dumps([])
    sess.status         = "started"
    sess.started_at     = now
    db.session.commit()

    return jsonify({"session": sess.to_dict()})


# ── Candidate: submit one answer ─────────────────────────────

@app.route("/hr/<token>/answer", methods=["POST", "OPTIONS"])
def hr_submit_answer(token: str) -> Response:
    """
    Body: { question_id: int, answer: str }
    Evaluates the answer via Qwen and stores it.
    Returns { score, max_score, feedback, competencies } for immediate display.
    """
    if request.method == "OPTIONS": return jsonify({}), 200

    sess = HRInterviewSession.query.filter_by(token=token).first()
    if not sess: return jsonify({"error": "Invalid token"}), 404
    if sess.status != "started":
        return jsonify({"error": "Interview not started or already submitted"}), 400

    body = request.get_json(silent=True) or {}
    qid  = int(body.get("question_id", 0))
    ans  = (body.get("answer") or "").strip()

    questions = json.loads(sess.questions_json or "[]")
    q_obj = next((q for q in questions if q["id"] == qid), None)
    if not q_obj:
        return jsonify({"error": f"Question {qid} not found"}), 404

    try:
        from hr_interview import evaluate_hr_answer
    except ImportError as exc:
        return jsonify({"error": str(exc)}), 500

    result = evaluate_hr_answer(
        question      = q_obj["question"],
        answer        = ans,
        question_type = q_obj.get("type", "behavioral"),
        max_score     = q_obj.get("max_score", 10),
    )

    # Update answers_json
    answers = json.loads(sess.answers_json or "[]")
    answers = [a for a in answers if a.get("id") != qid]
    answers.append({
        "id":           qid,
        "answer":       ans,
        "score":        result["score"],
        "max_score":    result["max_score"],
        "correct":      result["correct"],
        "feedback":     result["feedback"],
        "competencies": result.get("competencies", []),
    })
    sess.answers_json = json.dumps(answers)
    db.session.commit()

    return jsonify({
        "question_id":  qid,
        "score":        result["score"],
        "max_score":    result["max_score"],
        "correct":      result["correct"],
        "feedback":     result["feedback"],
        "competencies": result.get("competencies", []),
    })


# ── Candidate: finish — mark submitted, compute final score ──

@app.route("/hr/<token>/finish", methods=["POST", "OPTIONS"])
def hr_finish(token: str) -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200

    sess = HRInterviewSession.query.filter_by(token=token).first()
    if not sess: return jsonify({"error": "Invalid token"}), 404

    if sess.status == "submitted":
        return jsonify({"session": sess.to_dict()})
    if sess.status != "started":
        return jsonify({"error": "Interview not started"}), 400

    answers   = json.loads(sess.answers_json or "[]")
    questions = json.loads(sess.questions_json or "[]")

    total_scored = sum(a.get("score", 0) for a in answers)
    total_max    = sum(q.get("max_score", 10) for q in questions) or 1
    overall_pct  = round(total_scored / total_max * 100, 2)

    sess.score        = overall_pct
    sess.status       = "submitted"
    sess.submitted_at = _utcnow()
    db.session.commit()

    # Write score back to prediction store
    records = _load_store()
    for rec in records:
        if rec.get("id") == sess.prediction_id:
            rec["hr_score"]  = overall_pct
            rec["hr_status"] = "submitted"
            break
    _save_store(records)

    return jsonify({"session": sess.to_dict(), "score": overall_pct})


# ── Admin: get full HR session detail ────────────────────────

@app.route("/hr/<token>/detail", methods=["GET", "OPTIONS"])
def hr_detail(token: str) -> Response:
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err
    sess = HRInterviewSession.query.filter_by(token=token).first()
    if not sess: return jsonify({"error": "Not found"}), 404
    return jsonify({"session": sess.to_dict()})



# ── Admin: shortlist / disqualify HR candidates ──────────────

@app.route("/admin/hr/announce/<job_id>", methods=["POST", "OPTIONS"])
def hr_announce(job_id: str) -> Response:
    """
    Body: { ids: [session_id, ...], action: "shortlist"|"disqualify", reason: str }
    Marks each session as shortlisted or disqualified, updates predictions store,
    and sends result emails.
    """
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err

    job = db.session.get(JobOpening, job_id)
    if not job: return jsonify({"error": "Job not found"}), 404

    data    = request.get_json(silent=True) or {}
    ids     = data.get("ids", [])
    action  = (data.get("action") or "shortlist").strip().lower()
    reason  = (data.get("reason") or "").strip()

    if not ids:
        return jsonify({"error": "No session IDs provided"}), 400
    if action not in ("shortlist", "disqualify"):
        return jsonify({"error": "action must be 'shortlist' or 'disqualify'"}), 400

    sessions = HRInterviewSession.query.filter(
        HRInterviewSession.id.in_(ids),
        HRInterviewSession.job_id == job_id,
    ).all()

    records     = _load_store()
    pred_by_id  = {r["id"]: r for r in records}
    now_iso     = datetime.now(timezone.utc).isoformat()
    updated = emails_sent = 0

    for sess in sessions:
        pred = pred_by_id.get(sess.prediction_id)

        if action == "shortlist":
            sess.status = "shortlisted"
            if pred:
                pred["result_status"] = "hr_shortlisted"
                pred["announced_at"]  = now_iso
                pred["hr_status"]     = "shortlisted"

            # Congratulations email
            if resend.api_key and sess.candidate_email:
                try:
                    resend.Emails.send({
                        "from": MAIL_FROM,
                        "to":   [sess.candidate_email],
                        "subject": f"🎉 Congratulations! HR Interview — {job.title}",
                        "html": f"""
<div style="font-family:sans-serif;max-width:560px;margin:0 auto;background:#0f172a;
            color:#e2e8f0;border-radius:16px;overflow:hidden;">
  <div style="background:linear-gradient(135deg,#064e3b,#065f46);padding:32px 36px;text-align:center;">
    <div style="display:inline-block;background:linear-gradient(135deg,#10b981,#059669);
                border-radius:14px;padding:12px 20px;font-size:28px;font-weight:900;color:#fff;">HIRA ATS</div>
  </div>
  <div style="padding:36px;text-align:center;">
    <div style="font-size:52px;margin-bottom:16px;">🎉</div>
    <h1 style="font-size:22px;font-weight:800;color:#34d399;margin:0 0 8px;">Congratulations, {sess.candidate_name or 'Candidate'}!</h1>
    <p style="color:#94a3b8;font-size:14px;margin:0 0 20px;line-height:1.7;">
      We are delighted to inform you that you have been
      <strong style="color:#34d399;">shortlisted</strong> following your HR interview for
      <strong style="color:#f8fafc;">{job.title}</strong>.
    </p>
    <div style="background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.25);
                border-radius:12px;padding:18px 22px;margin:0 0 20px;text-align:left;">
      <p style="margin:0;font-size:13.5px;color:#94a3b8;line-height:1.8;">
        Our HR team will reach out to you shortly with details about the next steps.
        Thank you for your time and effort throughout our recruitment process.
      </p>
    </div>
    <p style="font-size:12px;color:#475569;">
      HIRA Recruitment Platform · Do not reply to this automated email.
    </p>
  </div>
</div>""",
                    })
                    emails_sent += 1
                except Exception:
                    pass

        else:  # disqualify
            sess.status = "disqualified"
            if pred:
                pred["result_status"] = RESULT_REJECTED
                pred["announced_at"]  = now_iso
                pred["hr_status"]     = "disqualified"

            _append_disqualified({
                "id":              str(uuid.uuid4()),
                "prediction_id":   sess.prediction_id,
                "job_id":          job_id,
                "job_title":       job.title,
                "candidate_name":  sess.candidate_name,
                "candidate_email": sess.candidate_email,
                "disqualified_at": now_iso,
                "stage":           "hr",
                "reason":          reason or "Did not meet HR interview requirements.",
                "ats_score":       pred.get("score") if pred else None,
                "hr_score":        sess.score,
                "created_at":      now_iso,
            })
            sent = _send_disqualification_email(
                sess.candidate_email, sess.candidate_name, job.title, "HR interview", reason)
            if sent: emails_sent += 1

        updated += 1

    _save_store(list(pred_by_id.values()))
    db.session.commit()
    return jsonify({"ok": True, "updated": updated, "emails_sent": emails_sent})


# ── Admin: export HR sessions as CSV ────────────────────────

@app.route("/admin/hr/export/<job_id>", methods=["GET", "OPTIONS"])
def hr_export_csv(job_id: str) -> Response:
    """Download HR interview results for a job as a CSV file."""
    if request.method == "OPTIONS": return jsonify({}), 200
    err = require_admin()
    if err: return err

    job = db.session.get(JobOpening, job_id)
    if not job: return jsonify({"error": "Job not found"}), 404

    status_filter = request.args.get("status", "")   # e.g. "shortlisted" or "" for all
    q = HRInterviewSession.query.filter_by(job_id=job_id)
    if status_filter:
        q = q.filter_by(status=status_filter)
    sessions = q.order_by(HRInterviewSession.score.desc().nullslast()).all()

    import csv, io
    output = io.StringIO()
    writer = csv.writer(output)

    # Header
    writer.writerow([
        "Name", "Email", "Experience", "Status",
        "Overall Score (%)", "Questions Answered",
        "Logical Score", "Behavioral Score", "Situational Score", "Intro Score",
        "Started At", "Submitted At",
    ])

    for s in sessions:
        try:
            questions = json.loads(s.questions_json or "[]")
            answers   = json.loads(s.answers_json   or "[]")
        except Exception:
            questions = []; answers = []

        # Per-type score breakdown
        type_scores  = {"logical": [], "behavioral": [], "situational": [], "introduction": []}
        type_max     = {"logical": [], "behavioral": [], "situational": [], "introduction": []}
        ans_by_qid   = {a["id"]: a for a in answers}
        for q_item in questions:
            qt  = q_item.get("type", "behavioral")
            ans = ans_by_qid.get(q_item["id"])
            if ans and qt in type_scores:
                type_scores[qt].append(ans.get("score", 0))
                type_max[qt].append(ans.get("max_score", 10))

        def pct_or_dash(scores, maxes):
            if not scores: return ""
            return f"{round(sum(scores)/sum(maxes)*100)}%"

        writer.writerow([
            s.candidate_name   or "",
            s.candidate_email  or "",
            s.candidate_exp    or "",
            s.status           or "",
            f"{round(s.score)}%" if s.score is not None else "",
            len(answers),
            pct_or_dash(type_scores["logical"],      type_max["logical"]),
            pct_or_dash(type_scores["behavioral"],   type_max["behavioral"]),
            pct_or_dash(type_scores["situational"],  type_max["situational"]),
            pct_or_dash(type_scores["introduction"], type_max["introduction"]),
            s.started_at.strftime("%Y-%m-%d %H:%M")  if s.started_at   else "",
            s.submitted_at.strftime("%Y-%m-%d %H:%M") if s.submitted_at else "",
        ])

    csv_bytes = output.getvalue().encode("utf-8-sig")  # BOM for Excel compatibility
    job_slug  = job.title.lower().replace(" ", "_")[:30]
    filename  = f"hr_interview_{job_slug}_{status_filter or 'all'}.csv"
    return Response(
        csv_bytes,
        mimetype="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ─────────────────────────────────────────────────────────────
# Entry point
# ─────────────────────────────────────────────────────────────

if __name__ == "__main__":
    init_db()
    _start_scheduler()
    app.run(debug=False, use_reloader=False, threaded=False,
            host="127.0.0.1", port=5001)
else:
    # When running under a WSGI server (gunicorn / waitress), init + start worker on first import
    try:
        init_db()
        _start_scheduler()
    except Exception:
        pass