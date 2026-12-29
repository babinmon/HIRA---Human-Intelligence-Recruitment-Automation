"""Semantic embedding generation for the ATS scoring model."""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Optional, Sequence, Tuple

import numpy as np
import pandas as pd
from sentence_transformers import SentenceTransformer
from tqdm import tqdm

from preprocessing import TextPreprocessor
from utils import create_feature_matrix, ensure_dir, logger

# ---------------------------------------------------------------------------
# NOTE: There is NO hardcoded EXPECTED_FEATURE_DIM constant here.
# The feature dimension depends on the embedding model's output size:
#   total_features = embedding_dim * 4 + 8
# For 0xnbk/nbk-ats-semantic-v1-en (512-dim): 512*4 + 8 = 2056
# For BAAI/bge-base-en-v1.5       (768-dim): 768*4 + 8 = 3080
# BGEEmbeddingGenerator.feature_dim is set at init time from the loaded model.
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class EmbeddingConfig:
    """Configuration for embedding generation.

    The default model is the ATS-domain fine-tuned sentence transformer
    0xnbk/nbk-ats-semantic-v1-en, trained specifically on the resume-JD ATS
    scoring dataset this project uses. Its cosine similarities correlate
    strongly with the dataset's ATS score labels.
    """

    model_name: str = "0xnbk/nbk-ats-semantic-v1-en"
    batch_size: int = 32
    max_length: int = 512


class BGEEmbeddingGenerator:
    """Generate sentence embeddings and construct ATS feature vectors."""

    def __init__(self, config: EmbeddingConfig | None = None) -> None:
        self.config = config or EmbeddingConfig()
        self.preprocessor = TextPreprocessor()
        self.device = self._resolve_device()
        logger.info(
            "Loading SentenceTransformer model '%s' on %s",
            self.config.model_name,
            self.device,
        )
        self.model = self._load_model(self.config.model_name, self.device)
        self.model.max_seq_length = self.config.max_length

        # Compute expected feature dim dynamically from the loaded model.
        self._emb_dim: int = self.model.get_embedding_dimension()
        self.feature_dim: int = self._emb_dim * 4 + 8
        logger.info(
            "Embedding dim: %d  →  feature_dim: %d",
            self._emb_dim,
            self.feature_dim,
        )

    @staticmethod
    def _load_model(model_name: str, device: str) -> SentenceTransformer:
        """Load a SentenceTransformer with a fallback for older model configs.

        Some models saved with older sentence-transformers versions omit the
        required ``embedding_dimension`` field in their Pooling config, causing
        a ``TypeError`` on load with newer library versions.  When that happens
        we reconstruct the model from its Transformer backbone + a freshly-
        created Pooling module so the fine-tuned weights are still used.
        """
        try:
            return SentenceTransformer(model_name, device=device)
        except TypeError as exc:
            if "embedding_dimension" not in str(exc):
                raise
            logger.warning(
                "Model '%s' pooling config is missing 'embedding_dimension' "
                "(saved with an older sentence-transformers version). "
                "Loading via Transformer+Pooling fallback.",
                model_name,
            )
            from sentence_transformers import models as st_models

            transformer = st_models.Transformer(model_name)
            pooling = st_models.Pooling(transformer.get_embedding_dimension())
            model = SentenceTransformer(modules=[transformer, pooling])
            model = model.to(device)
            return model

    @staticmethod
    def _resolve_device() -> str:
        try:
            import torch

            if torch.cuda.is_available():
                return "cuda"
            if torch.backends.mps.is_available():
                return "mps"
        except Exception:
            pass
        return "cpu"

    def encode_texts(
        self,
        texts: Sequence[str],
        batch_size: Optional[int] = None,
    ) -> np.ndarray:
        """Encode a list of texts into dense embeddings."""

        actual_batch_size = batch_size or self.config.batch_size
        cleaned_texts = [self.preprocessor.clean_text(text) for text in texts]
        vectors: list[np.ndarray] = []

        for start in tqdm(
            range(0, len(cleaned_texts), actual_batch_size),
            desc="Generating embeddings",
            unit="batch",
        ):
            batch = cleaned_texts[start : start + actual_batch_size]
            batch_embeddings = self.model.encode(
                batch,
                batch_size=actual_batch_size,
                show_progress_bar=False,
                convert_to_numpy=True,
                normalize_embeddings=False,
            )
            vectors.append(np.asarray(batch_embeddings, dtype=np.float32))

        if not vectors:
            return np.empty((0, self._emb_dim), dtype=np.float32)

        return np.vstack(vectors)

    def encode_pairs(
        self,
        resumes: Sequence[str],
        jobs: Sequence[str],
        batch_size: Optional[int] = None,
    ) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
        """Encode resume and job description pairs and build the feature matrix."""

        resume_embeddings = self.encode_texts(resumes, batch_size=batch_size)
        job_embeddings = self.encode_texts(jobs, batch_size=batch_size)

        resume_char_lengths = np.array([len(t) for t in resumes], dtype=np.float32).reshape(-1, 1)
        job_char_lengths = np.array([len(t) for t in jobs], dtype=np.float32).reshape(-1, 1)
        resume_word_counts = np.array([len(t.split()) for t in resumes], dtype=np.float32).reshape(-1, 1)
        job_word_counts = np.array([len(t.split()) for t in jobs], dtype=np.float32).reshape(-1, 1)

        features = create_feature_matrix(
            resume_embeddings,
            job_embeddings,
            resume_char_lengths,
            job_char_lengths,
            resume_word_counts,
            job_word_counts,
        )

        # Validate against the dynamically computed expected dimension.
        if features.shape[1] != self.feature_dim:
            raise RuntimeError(
                f"Feature dimension mismatch: expected {self.feature_dim} "
                f"({self._emb_dim}*4+8) but got {features.shape[1]}. "
                "This is a bug — check create_feature_matrix in utils.py."
            )

        return resume_embeddings, job_embeddings, features

    def build_split_embeddings(
        self,
        dataframe: pd.DataFrame,
        cache_path: Path | str,
        batch_size: Optional[int] = None,
    ) -> np.ndarray:
        """Create or load cached ATS feature vectors for one dataset split."""

        output_path = Path(cache_path)
        ensure_dir(output_path.parent)

        if output_path.exists():
            cached = np.load(output_path)
            if cached.shape[0] == len(dataframe) and cached.shape[1] == self.feature_dim:
                logger.info("Using cached embeddings from %s", output_path)
                return cached
            logger.info(
                "Cached embeddings at %s are stale (shape %s, expected (*,%d)); regenerating.",
                output_path,
                cached.shape,
                self.feature_dim,
            )

        _, _, features = self.encode_pairs(
            dataframe["resume_text"].astype(str).tolist(),
            dataframe["job_description"].astype(str).tolist(),
            batch_size=batch_size,
        )
        np.save(output_path, features)
        return features
