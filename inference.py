"""Inference pipeline for the ATS resume screening system."""
from __future__ import annotations

import argparse
from pathlib import Path
from typing import Optional

import joblib
import numpy as np
from pypdf import PdfReader

from utils import shortlist, logger

BASE_DIR = Path(__file__).resolve().parent
MODEL_PATH = BASE_DIR / "models" / "ats_predictor.pkl"
DEFAULT_THRESHOLD = 75.0


def extract_pdf_text(pdf_path: Path) -> str:
    """Extract text from a PDF file."""
    reader = PdfReader(str(pdf_path))
    pages: list[str] = []
    for page in reader.pages:
        text = page.extract_text() or ""
        pages.append(text)
    return "\n".join(pages).strip()


def load_resume_text(resume_input: str) -> str:
    """Load resume text from a PDF path or plain text input."""
    path = Path(resume_input)
    if path.exists() and path.suffix.lower() == ".pdf":
        return extract_pdf_text(path)
    if path.exists() and path.is_file():
        return path.read_text(encoding="utf-8", errors="ignore")
    return resume_input


def predict_ats_score(
    resume_input: str,
    job_description: str,
    threshold: float = DEFAULT_THRESHOLD,
) -> tuple[float, str]:
    """Predict ATS compatibility and return the score and shortlist status.

    The feature dimension is determined dynamically by the embedding model —
    no hardcoded constant. The saved model's n_features_in_ is checked against
    the generator's feature_dim and a clear error is raised on any mismatch.
    """

    if not MODEL_PATH.exists():
        raise FileNotFoundError(f"Model not found at {MODEL_PATH}. Run train.py first.")

    # Load model BEFORE importing torch/MPS to avoid segfaults on Apple Silicon.
    model = joblib.load(MODEL_PATH)

    resume_text = load_resume_text(resume_input)

    from embedding import BGEEmbeddingGenerator, EmbeddingConfig

    generator = BGEEmbeddingGenerator(EmbeddingConfig(batch_size=16))

    # Verify saved model matches the current pipeline's feature dimension.
    if model.n_features_in_ != generator.feature_dim:
        raise RuntimeError(
            f"Saved model expects {model.n_features_in_} features but the "
            f"current embedding pipeline produces {generator.feature_dim} "
            f"(embedding_dim={generator._emb_dim}). "
            "Delete the cached embeddings and retrain:\n"
            "  rm -f embeddings/train_embeddings.npy embeddings/val_embeddings.npy\n"
            "  python train.py"
        )

    _, _, features = generator.encode_pairs([resume_text], [job_description], batch_size=1)

    score = float(model.predict(features)[0])
    score = float(np.clip(score, 0.0, 100.0))
    status = shortlist(score, threshold=threshold)
    return score, status


def build_argument_parser() -> argparse.ArgumentParser:
    """Create the CLI parser for inference."""
    parser = argparse.ArgumentParser(
        description="Predict ATS compatibility for a resume and job description."
    )
    parser.add_argument("--resume", required=True, help="Path to resume PDF or plain text")
    parser.add_argument("--job-description", required=True, help="Job description text")
    parser.add_argument("--threshold", type=float, default=DEFAULT_THRESHOLD, help="Shortlisting threshold")
    return parser


def main() -> None:
    """Run the inference pipeline and display the prediction."""
    parser = build_argument_parser()
    args = parser.parse_args()

    score, status = predict_ats_score(
        resume_input=args.resume,
        job_description=args.job_description,
        threshold=args.threshold,
    )

    print(f"Predicted ATS Score : {score:.2f} %")
    print(f"Status              : {status}")


if __name__ == "__main__":
    main()
