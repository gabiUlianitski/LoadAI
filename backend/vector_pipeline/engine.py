"""
VectorVault projection engine (in-memory).

Maps embeddings from a source model space into a target model space with a
pre-calibrated linear projection:

    Y_hat = X @ W        X: (n, d_source)   W: (d_source, d_target)

Calibrations are read from VECTORVAULT_PROJECTIONS_DIR:

    <source_model>__to__<target_model>.npz   arrays: W [, X_val, Y_val]
    <source_model>__to__<target_model>.npy   W only

(`scripts/calibrate_projection.py` creates them from paired embeddings.)
Projection never writes vectors to disk.
"""
import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np

PROJECTIONS_DIR = Path(
    os.getenv("VECTORVAULT_PROJECTIONS_DIR")
    or Path(__file__).resolve().parent.parent / "vectorvault_projections"
)
RECALL_K = 10


def model_slug(model_id: str) -> str:
    return re.sub(r"[^A-Za-z0-9._-]+", "_", (model_id or "").strip()).strip("_")


def calibration_stem(source_model: str, target_model: str) -> str:
    return f"{model_slug(source_model)}__to__{model_slug(target_model)}"


def model_slugs(model_id: str) -> List[str]:
    """Full id first, then the short name ('sentence-transformers/all-mpnet-base-v2' -> 'all-mpnet-base-v2')."""
    slugs = [model_slug(model_id)]
    short = model_slug((model_id or "").strip().split("/")[-1])
    if short and short not in slugs:
        slugs.append(short)
    return slugs


def find_calibration(source_model: str, target_model: str) -> Optional[Path]:
    for source in model_slugs(source_model):
        for target in model_slugs(target_model):
            for ext in (".npz", ".npy"):
                path = PROJECTIONS_DIR / f"{source}__to__{target}{ext}"
                if path.is_file():
                    return path
    return None


def _matrix_shape(path: Path) -> Optional[List[int]]:
    try:
        if path.suffix == ".npy":
            return list(np.load(path, mmap_mode="r").shape)
        with np.load(path) as data:
            return list(data["W"].shape) if "W" in data.files else None
    except Exception:
        return None


def calibration_source_dim(source_model: str, target_model: str) -> Optional[int]:
    """Input size of the source -> target matrix, or None when there is no usable calibration."""
    path = find_calibration(source_model, target_model)
    shape = _matrix_shape(path) if path else None
    return int(shape[0]) if shape else None


def _matrix_metadata(path: Path) -> Dict[str, Any]:
    """trained_from_file / sample_count stored by the Trainer (empty for auto-calibrated or hand-made matrices)."""
    if path.suffix != ".npz":
        return {}
    try:
        with np.load(path) as data:
            return {
                "trained_from_file": str(data["trained_from_file"]) if "trained_from_file" in data.files else None,
                "sample_count": int(data["sample_count"]) if "sample_count" in data.files else None,
            }
    except Exception:
        return {}


def list_calibrations(model_id: Optional[str] = None) -> List[Dict[str, Any]]:
    """Calibrations on disk, optionally only those where `model_id` is source or target."""
    if not PROJECTIONS_DIR.is_dir():
        return []
    slugs = set(model_slugs(model_id)) if model_id else None
    found = []
    for path in sorted(PROJECTIONS_DIR.glob("*__to__*.np[yz]")):
        source, _, target = path.stem.partition("__to__")
        if slugs and not slugs.intersection((source, target)):
            continue
        found.append({
            "file": path.name,
            "source_model": source,
            "target_model": target,
            "shape": _matrix_shape(path),
            **_matrix_metadata(path),
        })
    return found


def l2_normalize(matrix: np.ndarray) -> np.ndarray:
    norms = np.linalg.norm(matrix, axis=1, keepdims=True)
    norms[norms == 0] = 1.0
    return matrix / norms


def neighbour_recall(original: np.ndarray, projected: np.ndarray, k: int = RECALL_K) -> Optional[float]:
    """Share of each vector's k nearest neighbours (cosine) that survive the projection."""
    n = original.shape[0]
    if n < 2:
        return None
    k = min(k, n - 1)

    def top_k(matrix: np.ndarray) -> np.ndarray:
        unit = l2_normalize(matrix.astype(np.float32))
        sims = unit @ unit.T
        np.fill_diagonal(sims, -np.inf)
        return np.argpartition(-sims, k - 1, axis=1)[:, :k]

    before, after = top_k(original), top_k(projected)
    hits = sum(len(set(a).intersection(b)) for a, b in zip(before, after))
    return hits / float(n * k)


def pairwise_cosine_correlation(original: np.ndarray, projected: np.ndarray) -> Optional[float]:
    """Pearson correlation of pairwise cosine similarities before vs after projection."""
    n = original.shape[0]
    if n < 3:
        return None
    a = l2_normalize(original.astype(np.float32))
    b = l2_normalize(projected.astype(np.float32))
    upper = np.triu_indices(n, 1)
    x, y = (a @ a.T)[upper], (b @ b.T)[upper]
    if x.std() == 0 or y.std() == 0:
        return None
    return float(np.corrcoef(x, y)[0, 1])


class VectorProjectionEngine:
    def __init__(
        self,
        W: np.ndarray,
        source_model: str = "",
        target_model: str = "",
        X_val: Optional[np.ndarray] = None,
        Y_val: Optional[np.ndarray] = None,
        calibration_path: Optional[Path] = None,
    ):
        W = np.asarray(W, dtype=np.float32)
        if W.ndim != 2:
            raise ValueError(f"Projection matrix must be 2-D, got shape {W.shape}")
        self.W = W
        self.source_model = source_model
        self.target_model = target_model
        self.X_val = None if X_val is None else np.asarray(X_val, dtype=np.float32)
        self.Y_val = None if Y_val is None else np.asarray(Y_val, dtype=np.float32)
        self.calibration_path = calibration_path

    @property
    def source_dim(self) -> int:
        return int(self.W.shape[0])

    @property
    def target_dim(self) -> int:
        return int(self.W.shape[1])

    @classmethod
    def from_calibration(cls, source_model: str, target_model: str) -> "VectorProjectionEngine":
        path = find_calibration(source_model, target_model)
        if path is None:
            expected = PROJECTIONS_DIR / f"{calibration_stem(source_model, target_model)}.npz"
            raise FileNotFoundError(
                f"No VectorVault calibration for '{source_model}' -> '{target_model}'. "
                f"Expected {expected} (create it with scripts/calibrate_projection.py)."
            )
        if path.suffix == ".npy":
            return cls(np.load(path), source_model, target_model, calibration_path=path)
        with np.load(path) as data:
            if "W" not in data.files:
                raise ValueError(f"{path.name} has no 'W' array")
            return cls(
                data["W"],
                source_model,
                target_model,
                X_val=data["X_val"] if "X_val" in data.files else None,
                Y_val=data["Y_val"] if "Y_val" in data.files else None,
                calibration_path=path,
            )

    def project(self, X: np.ndarray, normalize: bool = True) -> np.ndarray:
        X = np.asarray(X, dtype=np.float32)
        if X.ndim != 2 or X.shape[1] != self.source_dim:
            raise ValueError(f"Expected vectors of dimension {self.source_dim}, got shape {X.shape}")
        Y = X @ self.W
        return l2_normalize(Y) if normalize else Y

    def evaluate(self, X_sample: np.ndarray, max_sample: int = 1000) -> Dict[str, Any]:
        """Quality metrics: Recall@10 neighbourhood preservation + cosine fidelity."""
        sample = np.asarray(X_sample, dtype=np.float32)[: max(2, max_sample)]
        projected = self.project(sample, normalize=True)
        recall = neighbour_recall(sample, projected, RECALL_K)

        if self.X_val is not None and self.Y_val is not None and len(self.X_val):
            # True fidelity: projected source vectors vs real target-model vectors.
            predicted = self.project(self.X_val, normalize=True)
            fidelity = float(np.mean(np.sum(predicted * l2_normalize(self.Y_val), axis=1)))
            method = "validation_pairs"
        else:
            structure = sample[:500]
            fidelity = pairwise_cosine_correlation(structure, projected[: len(structure)])
            method = "pairwise_structure"

        return {
            "cosine_fidelity": None if fidelity is None else round(fidelity, 4),
            "cosine_fidelity_method": method,
            "recall_at_10": None if recall is None else round(recall, 4),
            "sample_size": int(sample.shape[0]),
        }
