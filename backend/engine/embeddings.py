"""
Lightweight, zero-PyTorch embedding runtime for LoadAI cloud deployments (1-2GB RAM).

Resolution order for embedding requests:
1. OpenAI Embeddings API (`OPENAI_API_KEY` set or `text-embedding-*` model ID) via `httpx`
2. Hugging Face Inference API (`HF_API_TOKEN` / `HUGGINGFACEHUB_API_TOKEN` set) via `httpx`
3. FastEmbed (`fastembed` ONNX Runtime, ~80MB RAM, zero PyTorch) with bounded 2-model cache
4. Optional `sentence_transformers` if already installed in a local workstation environment
5. Deterministic NumPy feature-hash projection fallback (`EMBEDDING_ALLOW_HASH_FALLBACK=true`)
"""
from __future__ import annotations

import hashlib
import os
import re
from collections import OrderedDict
from typing import Any, List, Optional

import httpx
import numpy as np

OPENAI_EMBED_URL = "https://api.openai.com/v1/embeddings"
HF_INFERENCE_URL = "https://huggingface.co{model_id}/pipeline/feature-extraction"
COHERE_EMBED_URL = "https://api.cohere.com/v1/embed"
_MAX_CACHED_MODELS = int(os.getenv("EMBEDDING_CACHE_MAX_MODELS", "2"))
_model_cache: "OrderedDict[str, Any]" = OrderedDict()

_FASTEMBED_ALIASES = {
    "all-minilm-l6-v2": "sentence-transformers/all-MiniLM-L6-v2",
    "sentence-transformers/all-minilm-l6-v2": "sentence-transformers/all-MiniLM-L6-v2",
}


def l2_norm(mat: np.ndarray) -> np.ndarray:
    arr = np.asarray(mat, dtype=np.float32)
    if arr.ndim == 1:
        norm = float(np.linalg.norm(arr))
        return arr / norm if norm > 0 else arr
    norms = np.linalg.norm(arr, axis=1, keepdims=True)
    norms = np.where(norms == 0, 1.0, norms)
    return arr / norms


def cosine_sim_scores(query_vec: np.ndarray, corpus_vecs: np.ndarray) -> List[float]:
    q = l2_norm(np.asarray(query_vec, dtype=np.float32).reshape(-1))
    c = l2_norm(np.asarray(corpus_vecs, dtype=np.float32))
    if c.ndim == 1:
        c = c.reshape(1, -1)
    if c.shape[1] != q.shape[0]:
        dim = min(c.shape[1], q.shape[0])
        q = l2_norm(q[:dim])
        c = l2_norm(c[:, :dim])
    scores = c @ q
    return [float(x) for x in scores.tolist()]


def _cache_get(key: str) -> Any:
    if key in _model_cache:
        _model_cache.move_to_end(key)
        return _model_cache[key]
    return None


def _cache_put(key: str, model: Any) -> Any:
    _model_cache[key] = model
    _model_cache.move_to_end(key)
    while len(_model_cache) > max(1, _MAX_CACHED_MODELS):
        _model_cache.popitem(last=False)
    return model


def _embed_openai_sync(model_id: str, texts: List[str], api_key: str, base_url: Optional[str] = None) -> np.ndarray:
    clean_model = model_id.split("/", 1)[-1] if model_id.startswith("openai/") else model_id
    endpoint = f"{base_url.rstrip('/')}/embeddings" if base_url and base_url.strip() else OPENAI_EMBED_URL
    headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
    vectors: List[List[float]] = []
    with httpx.Client(timeout=60.0) as client:
        for start in range(0, len(texts), 128):
            batch = texts[start : start + 128]
            resp = client.post(
                endpoint,
                headers={"Authorization": f"Bearer {api_key}"},
                json={"model": clean_model, "input": batch},
            )
            resp.raise_for_status()
            data = sorted(resp.json()["data"], key=lambda item: item["index"])
            vectors.extend(item["embedding"] for item in data)
    return l2_norm(np.asarray(vectors, dtype=np.float32))


def _embed_hf_api_sync(model_id: str, texts: List[str], token: str) -> np.ndarray:
    url = HF_INFERENCE_URL.format(model_id=model_id)
    vectors: List[List[float]] = []
    with httpx.Client(timeout=60.0) as client:
        for start in range(0, len(texts), 64):
            batch = texts[start : start + 64]
            resp = client.post(
                url,
                headers={"Authorization": f"Bearer {token}"},
                json={"inputs": batch, "options": {"wait_for_model": True}},
            )
            resp.raise_for_status()
            payload = resp.json()
            for row in payload:
                arr = np.asarray(row, dtype=np.float32)
                if arr.ndim == 2:
                    arr = arr.mean(axis=0)
                vectors.append(arr.tolist())
    return l2_norm(np.asarray(vectors, dtype=np.float32))


def _embed_cohere_sync(model_id: str, texts: List[str], api_key: str) -> np.ndarray:
    clean_model = model_id.split("/", 1)[-1] if model_id.lower().startswith("cohere/") else model_id
    vectors: List[List[float]] = []
    with httpx.Client(timeout=60.0) as client:
        for start in range(0, len(texts), 96):
            batch = texts[start : start + 96]
            resp = client.post(
                COHERE_EMBED_URL,
                headers={"Authorization": f"Bearer {api_key}"},
                json={
                    "model": clean_model,
                    "texts": batch,
                    "input_type": "search_document",
                    "embedding_types": ["float"],
                },
            )
            resp.raise_for_status()
            vectors.extend(resp.json()["embeddings"]["float"])
    return l2_norm(np.asarray(vectors, dtype=np.float32))


_LAST_FASTEMBED_ERROR: Optional[str] = None


def _embed_fastembed_sync(model_id: str, texts: List[str]) -> Optional[np.ndarray]:
    global _LAST_FASTEMBED_ERROR
    _LAST_FASTEMBED_ERROR = None
    try:
        from fastembed import TextEmbedding  # type: ignore
    except ImportError as exc:
        _LAST_FASTEMBED_ERROR = f"ImportError: {exc}"
        return None
    target_model = _FASTEMBED_ALIASES.get(model_id.lower(), model_id)
    cache_key = f"fe:{target_model}"
    embedder = _cache_get(cache_key)
    if embedder is None:
        try:
            embedder = _cache_put(cache_key, TextEmbedding(model_name=target_model))
        except Exception as exc:
            _LAST_FASTEMBED_ERROR = f"{type(exc).__name__}: {exc}"
            return None
    vecs = list(embedder.embed(texts, batch_size=32))
    return l2_norm(np.asarray(vecs, dtype=np.float32))


def _embed_hash_fallback(texts: List[str], dimensions: int = 384) -> np.ndarray:
    dim = max(64, int(dimensions or 384))
    out = np.zeros((len(texts), dim), dtype=np.float32)
    token_re = re.compile(r"[a-zA-Z0-9_]+")
    for row_idx, text in enumerate(texts):
        tokens = token_re.findall((text or "").lower())
        if not tokens:
            tokens = ["__empty__"]
        for tok in tokens:
            digest = hashlib.blake2b(tok.encode("utf-8"), digest_size=8).digest()
            val = int.from_bytes(digest, "little", signed=False)
            bucket = val % dim
            sign = 1.0 if ((val >> 63) & 1) == 0 else -1.0
            out[row_idx, bucket] += sign
    return l2_norm(out)


def embed_texts_sync(
    model_id: str,
    texts: List[str],
    dimensions: Optional[int] = None,
    batch_size: int = 64,
    api_key: Optional[str] = None,
    base_url: Optional[str] = None,
    provider: Optional[str] = None,
) -> np.ndarray:
    if not texts:
        return np.zeros((0, int(dimensions or 384)), dtype=np.float32)

    mid = (model_id or "").strip()
    low_mid = mid.lower()
    prov = (provider or "").strip().lower()
    eff_key = (api_key or "").strip()
    eff_url = (base_url or "").strip() or None
    openai_key = eff_key if prov == "openai" else (eff_key or os.getenv("OPENAI_API_KEY", "").strip())
    cohere_key = eff_key if prov == "cohere" else (eff_key or os.getenv("COHERE_API_KEY", "").strip())
    hf_token = (os.getenv("HF_API_TOKEN") or os.getenv("HUGGINGFACEHUB_API_TOKEN") or "").strip()

    # 0. Explicit Custom OpenAI-compatible endpoint
    if prov == "custom" or eff_url:
        if not eff_url:
            raise ValueError("Base URL is required for Custom OpenAI-compatible endpoints.")
        return _embed_openai_sync(mid, texts, eff_key, base_url=eff_url)

    # 1. Explicit OpenAI provider or model
    if prov == "openai" or low_mid.startswith("text-embedding-") or low_mid.startswith("openai/"):
        if not openai_key:
            raise ValueError("OpenAI API key is required.")
        return _embed_openai_sync(mid, texts, openai_key, base_url=eff_url)

    # 1b. Explicit Cohere provider or model
    if prov == "cohere" or low_mid.startswith("embed-") or low_mid.startswith("cohere/"):
        if not cohere_key:
            raise ValueError("Cohere API key is required.")
        return _embed_cohere_sync(mid, texts, cohere_key)

    # 2. Remote Hugging Face Inference API (zero local model RAM)
    if hf_token and mid and not mid.startswith("text-embedding-"):
        try:
            return _embed_hf_api_sync(mid, texts, hf_token)
        except Exception:
            pass

    # 3. Lightweight ONNX FastEmbed runtime (~80MB RAM, zero PyTorch)
    fe_vecs = _embed_fastembed_sync(mid, texts)
    if fe_vecs is not None:
        return fe_vecs

    # 5. Optional SentenceTransformers only if installed locally on a dev machine
    try:
        from sentence_transformers import SentenceTransformer  # type: ignore

        cache_key = f"st:{mid}"
        st = _cache_get(cache_key) or _cache_put(cache_key, SentenceTransformer(mid))
        vecs = st.encode(texts, batch_size=batch_size, convert_to_numpy=True, normalize_embeddings=True, show_progress_bar=False)
        return l2_norm(np.asarray(vecs, dtype=np.float32))
    except ImportError:
        pass

    # 6. Zero-dependency deterministic NumPy projection fallback for 1-2GB cloud instances
    _allow_hash = os.getenv("EMBEDDING_ALLOW_HASH_FALLBACK")
    if _allow_hash is None:
        _env_file = os.path.join(os.path.dirname(__file__), "..", ".env")
        if os.path.exists(_env_file):
            with open(_env_file, encoding="utf-8") as _ef:
                for _line in _ef:
                    if _line.strip().startswith("EMBEDDING_ALLOW_HASH_FALLBACK="):
                        _allow_hash = _line.split("=", 1)[1].strip()
                        break
    if (_allow_hash or "false").lower() == "true":
        return _embed_hash_fallback(texts, dimensions=int(dimensions or 384))

    raise RuntimeError(
        f"No lightweight embedding runtime available for '{mid}' (fastembed={_LAST_FASTEMBED_ERROR}). "
        "Install `fastembed` / `sentence-transformers` or set the provider key (`OPENAI_API_KEY`, `COHERE_API_KEY`, `HF_API_TOKEN`)."
    )
