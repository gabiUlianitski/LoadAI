"""
On-the-fly projection calibration for VectorVault.

When a projection matrix W (source model -> target model) is missing, it is fitted from
DEFAULT_ANCHORS - a built-in set of anchor texts embedded with BOTH models - and saved to
PROJECTIONS_DIR as <source>__to__<target>.npz, so every later run just loads it.

    X = embed(source_model, anchors)      Y = embed(target_model, anchors)
    W = argmin ||X W - Y||^2 + ridge ||W||^2      (rows L2-normalised, like the cosine pipeline)

Embedding needs the models themselves:
  huggingface -> `pip install sentence-transformers` (downloads the model on first use)
  openai      -> OPENAI_API_KEY in the backend environment
Other providers (or a missing dependency / key) raise CalibrationError; create those matrices with
scripts/calibrate_projection.py from your own paired embeddings.

Set VECTORVAULT_AUTO_CALIBRATE=0 to disable the automatic path.
"""
import asyncio
import os
import random
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np

try:  # trust the OS certificate store (corporate proxies), like supabase_rest
    import truststore

    truststore.inject_into_ssl()
except Exception:  # pragma: no cover - optional
    pass

from . import engine as engine_module
from .engine import VectorProjectionEngine, calibration_stem, find_calibration, l2_normalize

ANCHOR_COUNT = 2048
DEFAULT_RIDGE = 1e-3
DEFAULT_VAL_FRACTION = 0.1
OPENAI_URL = "https://api.openai.com/v1/embeddings"
EMBED_BATCH = 64
OPENAI_BATCH = 256


class CalibrationError(Exception):
    """Automatic calibration is not possible (unsupported provider, missing dependency or key, bad output size)."""


# --------------------------------------------------------------------------- anchors

_SUBJECTS = [
    "The city council", "A young family", "Our research team", "The new software update", "A local bakery",
    "The senior engineer", "An experienced broker", "The regional hospital", "Several students", "The art museum",
    "A small startup", "The national airline", "The neighbourhood association", "A freelance photographer",
    "The tax authority", "Our customer support agent", "The football club", "A retired teacher",
    "The shipping company", "The university library", "A group of hikers", "The head chef", "The housing committee",
    "An independent journalist", "The cybersecurity team", "A family-owned vineyard", "The mayor", "Two architects",
    "The weather service", "A visiting professor",
]
_PREDICATES = [
    "announced a plan to improve", "is reviewing the proposal for", "has finished work on", "struggled to explain",
    "was delighted by", "published a detailed report about", "is negotiating the price of", "warned residents about",
    "celebrated the opening of", "asked for feedback on", "decided to postpone", "compared several options for",
    "wrote a short summary of", "was surprised by", "recommended a review of", "has been waiting for news about",
    "raised concerns regarding", "completed an inspection of", "described the benefits of", "is searching for",
    "agreed to fund", "presented an overview of", "noticed a problem with", "is looking forward to",
    "organised a meeting about", "tested a prototype of", "approved the budget for", "criticised the delay of",
    "studied the history of", "shared photos of",
]
_OBJECTS = [
    "a renovated three-bedroom apartment near the park", "the quarterly energy consumption figures",
    "a vegetarian menu for the summer season", "the migration of customer data to the cloud",
    "a new bicycle lane along the river", "the latest mortgage interest rate changes",
    "an open-source machine learning library", "the old harbour district", "a two-day conference on climate adaptation",
    "the delayed delivery of kitchen appliances", "a spacious office with a view of the sea",
    "the school's new science laboratory", "a lightweight tent for mountain trips", "the neighbourhood farmers market",
    "an electric bus service across the city", "a long-term rental contract for a small shop",
    "the annual financial statements", "a recipe for sourdough bread", "the security of online payments",
    "a quiet street with old oak trees", "the performance of the database cluster", "a vintage car collection",
    "the hospital's emergency department", "a seasonal discount on winter jackets", "the final chapter of the novel",
    "an underground parking garage", "the cost of insulating an old house", "a documentary about deep-sea life",
    "the rules for noise in residential buildings", "a software tool for tracking customer questions",
    "the football match last weekend", "a renewable energy project in the north", "a playground for young children",
    "the airline's baggage policy", "a penthouse with a rooftop terrace", "the migration of birds in autumn",
    "an online course about personal finance", "the repair of the main bridge", "a map of the ancient trade routes",
    "the company's remote work policy",
]
_TAILS = ["", "", "", " this week", " after long discussions", " before the end of the year", " according to the latest news",
          " despite the bad weather", " for the third time", " in a recent interview"]


def _build_anchors(count: int = ANCHOR_COUNT, seed: int = 7) -> List[str]:
    """Deterministic, diverse sentences: subject + predicate + object (+ tail), sampled without repeats."""
    rng = random.Random(seed)
    seen: set = set()
    anchors: List[str] = []
    limit = len(_SUBJECTS) * len(_PREDICATES) * len(_OBJECTS)
    while len(anchors) < min(count, limit):
        key = (rng.randrange(len(_SUBJECTS)), rng.randrange(len(_PREDICATES)), rng.randrange(len(_OBJECTS)))
        if key in seen:
            continue
        seen.add(key)
        s, p, o = key
        anchors.append(f"{_SUBJECTS[s]} {_PREDICATES[p]} {_OBJECTS[o]}{rng.choice(_TAILS)}.")
    return anchors


DEFAULT_ANCHORS: List[str] = _build_anchors()


# --------------------------------------------------------------------------- embedding

_st_models: Dict[str, Any] = {}


def infer_provider(model_id: str) -> str:
    return "openai" if (model_id or "").startswith("text-embedding") else "huggingface"


def _embed_sentence_transformers(model_id: str, texts: List[str]) -> np.ndarray:
    try:
        from sentence_transformers import SentenceTransformer
    except ImportError:
        raise CalibrationError(
            "sentence-transformers is not installed. Run `pip install sentence-transformers` in the backend "
            "environment (it downloads each model on first use), or create the matrix with scripts/calibrate_projection.py."
        )
    try:
        model = _st_models.get(model_id) or _st_models.setdefault(model_id, SentenceTransformer(model_id))
        return np.asarray(model.encode(texts, batch_size=EMBED_BATCH, convert_to_numpy=True, show_progress_bar=False), dtype=np.float32)
    except Exception as exc:
        raise CalibrationError(f"Could not embed with '{model_id}': {exc.__class__.__name__}: {exc}")


def _embed_openai(model_id: str, texts: List[str]) -> np.ndarray:
    import httpx

    key = os.getenv("OPENAI_API_KEY", "").strip()
    if not key:
        raise CalibrationError(f"OPENAI_API_KEY is not set in the backend environment, so '{model_id}' cannot be embedded.")
    vectors: List[List[float]] = []
    try:
        with httpx.Client(timeout=60) as client:
            for start in range(0, len(texts), OPENAI_BATCH):
                response = client.post(
                    OPENAI_URL,
                    headers={"Authorization": f"Bearer {key}"},
                    json={"model": model_id, "input": texts[start:start + OPENAI_BATCH]},
                )
                if response.status_code != 200:
                    detail = response.json().get("error", {}).get("message", response.text[:200]) if response.content else response.reason_phrase
                    raise CalibrationError(f"OpenAI embeddings for '{model_id}' failed ({response.status_code}): {detail}")
                data = sorted(response.json()["data"], key=lambda item: item["index"])
                vectors.extend(item["embedding"] for item in data)
    except httpx.HTTPError as exc:
        raise CalibrationError(f"Could not reach the OpenAI API: {exc.__class__.__name__}: {exc}")
    return np.asarray(vectors, dtype=np.float32)


def embed_texts(model: Dict[str, Any], texts: List[str]) -> np.ndarray:
    """(n, dims) embeddings of `texts` with a registered model (blocking)."""
    provider = model.get("provider") or infer_provider(model["model_id"])
    if provider == "huggingface":
        return _embed_sentence_transformers(model["model_id"], texts)
    if provider == "openai":
        return _embed_openai(model["model_id"], texts)
    raise CalibrationError(
        f"Automatic calibration supports Hugging Face and OpenAI models, but '{model['name']}' is a {provider} model. "
        "Create the matrix with scripts/calibrate_projection.py from your own paired embeddings."
    )


# --------------------------------------------------------------------------- fit / save

def fit_projection(
    X: np.ndarray,
    Y: np.ndarray,
    ridge: float = DEFAULT_RIDGE,
    val_fraction: float = DEFAULT_VAL_FRACTION,
    seed: int = 42,
) -> Dict[str, Any]:
    """Ridge fit of W on a shuffled train split; the rest is kept as validation pairs for Cosine Fidelity."""
    X = np.asarray(X, dtype=np.float32)
    Y = np.asarray(Y, dtype=np.float32)
    if X.ndim != 2 or Y.ndim != 2 or X.shape[0] != Y.shape[0]:
        raise ValueError(f"Need paired 2-D arrays with the same row count, got {X.shape} and {Y.shape}")
    order = np.random.default_rng(seed).permutation(X.shape[0])
    n_val = int(round(X.shape[0] * val_fraction))
    val, train = order[:n_val], order[n_val:]
    Xt, Yt = X[train].astype(np.float64), Y[train].astype(np.float64)
    W = np.linalg.solve(Xt.T @ Xt + ridge * np.eye(X.shape[1]), Xt.T @ Yt).astype(np.float32)
    return {"W": W, "X_val": X[val], "Y_val": Y[val], "n_train": int(len(train)), "n_val": int(n_val)}


def save_calibration(source_model: str, target_model: str, fit: Dict[str, Any], metadata: Optional[Dict[str, Any]] = None) -> Path:
    """
    Write <source>__to__<target>.npz atomically (a half-written file is never visible to readers).
    `metadata` (e.g. trained_from_file, sample_count) is stored next to W as small scalar arrays.
    """
    directory = engine_module.PROJECTIONS_DIR
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / f"{calibration_stem(source_model, target_model)}.npz"
    tmp = path.with_name(path.name + ".tmp")
    extra = {key: np.asarray(value) for key, value in (metadata or {}).items() if value is not None}
    with open(tmp, "wb") as handle:
        np.savez(handle, W=fit["W"], X_val=fit["X_val"], Y_val=fit["Y_val"], **extra)
    os.replace(tmp, path)
    return path


def build_calibration(source: Dict[str, Any], target: Dict[str, Any], anchors: Optional[List[str]] = None) -> Tuple[Path, Dict[str, Any]]:
    """Embed the anchors with both models, fit W, save it. Blocking - call through asyncio.to_thread."""
    texts = anchors or DEFAULT_ANCHORS
    X = l2_normalize(embed_texts(source, texts))
    Y = l2_normalize(embed_texts(target, texts))
    for role, model, vectors in (("source", source, X), ("target", target, Y)):
        if model.get("dimensions") and int(model["dimensions"]) != vectors.shape[1]:
            raise CalibrationError(
                f"'{model['name']}' is registered as {model['dimensions']}D but the {role} model produced {vectors.shape[1]}D vectors. "
                "Fix its dimensions on the Embedding Models page."
            )
    fit = fit_projection(X, Y)
    path = save_calibration(source["model_id"], target["model_id"], fit)
    metrics = VectorProjectionEngine.from_calibration(source["model_id"], target["model_id"]).evaluate(fit["X_val"])
    return path, {**metrics, "anchors": len(texts), "n_train": fit["n_train"], "source_dim": int(X.shape[1])}


# --------------------------------------------------------------------------- training on your own data

MIN_TRAINING_SAMPLES = 20


def train_projection(
    source: Dict[str, Any],
    target: Dict[str, Any],
    *,
    texts: Optional[List[str]] = None,
    source_vectors: Optional[np.ndarray] = None,
    target_vectors: Optional[np.ndarray] = None,
    validation_split: float = 0.2,
    trained_from_file: str = "",
    progress: Optional[Any] = None,
) -> Tuple[Path, Dict[str, Any]]:
    """
    Fit and save W from domain data (blocking - call through asyncio.to_thread).
    Give `texts` (embedded here with both models) or pre-embedded `source_vectors` + `target_vectors`.
    Replaces any existing matrix for the pair. `progress(message)` receives status lines.
    """
    log = progress or (lambda message: None)
    if source_vectors is not None and target_vectors is not None:
        X, Y = np.asarray(source_vectors, dtype=np.float32), np.asarray(target_vectors, dtype=np.float32)
        log(f"Using {len(X)} pre-embedded vector pairs")
    elif texts:
        log(f"Embedding {len(texts)} texts with {source['name']}...")
        X = embed_texts(source, texts)
        log(f"Embedding {len(texts)} texts with {target['name']}...")
        Y = embed_texts(target, texts)
    else:
        raise CalibrationError("Nothing to train on: no texts and no vector pairs")
    if len(X) < MIN_TRAINING_SAMPLES:
        raise CalibrationError(f"Only {len(X)} usable samples - at least {MIN_TRAINING_SAMPLES} are needed to fit a projection matrix")

    X, Y = l2_normalize(X), l2_normalize(Y)
    for role, model, vectors in (("source", source, X), ("target", target, Y)):
        if model.get("dimensions") and int(model["dimensions"]) != vectors.shape[1]:
            raise CalibrationError(
                f"'{model['name']}' is registered as {model['dimensions']}D but the {role} vectors are {vectors.shape[1]}D. "
                "Check the model on the Embedding Models page (and the vector columns, if you gave them)."
            )

    split = min(max(float(validation_split), 0.05), 0.5)
    log(f"Fitting the projection matrix on {int(len(X) * (1 - split))} pairs, validating on {len(X) - int(len(X) * (1 - split))}...")
    fit = fit_projection(X, Y, val_fraction=split)
    replaced = find_calibration(source["model_id"], target["model_id"]) is not None
    path = save_calibration(
        source["model_id"],
        target["model_id"],
        fit,
        {"trained_from_file": trained_from_file or "unknown", "sample_count": len(X), "validation_split": split},
    )
    metrics = VectorProjectionEngine.from_calibration(source["model_id"], target["model_id"]).evaluate(fit["X_val"], max_sample=len(fit["X_val"]))
    return path, {
        **metrics,
        "sample_count": int(len(X)),
        "n_train": fit["n_train"],
        "n_val": fit["n_val"],
        "validation_split": split,
        "source_dim": int(X.shape[1]),
        "target_dim": int(Y.shape[1]),
        "replaced": replaced,
        "warning": (
            f"Only {fit['n_train']} training pairs for {X.shape[1]} source dimensions - expect lower accuracy; add more samples"
            if fit["n_train"] < 2 * X.shape[1] else None
        ),
    }


# --------------------------------------------------------------------------- async entry point

_locks: Dict[str, asyncio.Lock] = {}


async def train_projection_async(source: Dict[str, Any], target: Dict[str, Any], **kwargs: Any) -> Tuple[Path, Dict[str, Any]]:
    """train_projection off the event loop, serialised per model pair (shared with ensure_calibration)."""
    lock = _locks.setdefault(calibration_stem(source["model_id"], target["model_id"]), asyncio.Lock())
    async with lock:
        try:
            return await asyncio.to_thread(train_projection, source, target, **kwargs)
        except CalibrationError:
            raise
        except Exception as exc:
            raise CalibrationError(f"{exc.__class__.__name__}: {exc}")


def auto_calibration_enabled() -> bool:
    return os.getenv("VECTORVAULT_AUTO_CALIBRATE", "1").strip().lower() not in ("0", "false", "no", "off")


async def ensure_calibration(source: Dict[str, Any], target: Dict[str, Any]) -> Tuple[Path, Optional[Dict[str, Any]]]:
    """
    The matrix file for source -> target, calibrating and saving it first if it does not exist yet.
    Returns (path, calibration info or None when the file was already there). Runs one calibration
    per pair at a time; concurrent runs wait and then reuse the saved file.
    """
    existing = find_calibration(source["model_id"], target["model_id"])
    if existing:
        return existing, None
    if not auto_calibration_enabled():
        raise CalibrationError("automatic calibration is disabled (VECTORVAULT_AUTO_CALIBRATE=0)")

    lock = _locks.setdefault(calibration_stem(source["model_id"], target["model_id"]), asyncio.Lock())
    async with lock:
        existing = find_calibration(source["model_id"], target["model_id"])
        if existing:  # another run finished while this one waited
            return existing, None
        try:
            return await asyncio.to_thread(build_calibration, source, target)
        except CalibrationError:
            raise
        except Exception as exc:
            raise CalibrationError(f"{exc.__class__.__name__}: {exc}")
