"""Embedding model registry (table `embedding_models`)."""
import json, uuid
from typing import Any, Dict, List, Optional
from core.database import get_connection
from .engine import list_calibrations, model_slugs

PROVIDERS = {"huggingface": "Hugging Face", "openai": "OpenAI", "cohere": "Cohere", "custom": "Custom"}
LEGACY_PROVIDER = {"huggingface": "huggingface", "openai": "openai", "cohere": "cohere"}
COLS = "id, name, model_id, provider, dimensions, matrix_status, notes, api_key, base_url, is_verified, validation_error, created_at"

def new_model_id() -> str:
    return f"em_{uuid.uuid4().hex[:12]}"

def mask_secret(secret: Optional[str]) -> Optional[str]:
    if not secret:
        return None
    s = secret.strip()
    return "????????" if len(s) <= 8 else f"{s[:4]}????{s[-4:]}"

def model_calibrations(model_id: str) -> List[Dict[str, Any]]:
    own = set(model_slugs(model_id))
    return [{
        "direction": "to" if i["source_model"] in own else "from",
        "model": i["target_model"] if i["source_model"] in own else i["source_model"],
        "file": i["file"], "shape": i["shape"],
        "trained_from_file": i.get("trained_from_file"), "sample_count": i.get("sample_count"),
    } for i in list_calibrations(model_id)]

def row_to_model(row: Any, include_secret: bool = False) -> Dict[str, Any]:
    cal = model_calibrations(row["model_id"])
    raw_key = row["api_key"] if "api_key" in row else None
    out: Dict[str, Any] = {
        "id": row["id"], "name": row["name"], "model_id": row["model_id"],
        "provider": row["provider"], "provider_label": PROVIDERS.get(row["provider"], row["provider"]),
        "dimensions": row["dimensions"], "matrix_status": "calibrated" if cal else "none",
        "calibrations": cal, "notes": row["notes"],
        "base_url": row["base_url"] if "base_url" in row else None,
        "has_api_key": bool(raw_key and str(raw_key).strip()),
        "api_key_masked": mask_secret(raw_key),
        "is_verified": (
            False
            if (row["provider"] in ("openai", "cohere") and not (raw_key and str(raw_key).strip()))
            else (bool(row["is_verified"]) if "is_verified" in row else False)
        ),
        "validation_error": (
            "API key required"
            if (row["provider"] in ("openai", "cohere") and not (raw_key and str(raw_key).strip()))
            else (row["validation_error"] if "validation_error" in row else None)
        ),
        "created_at": row["created_at"].isoformat() if row["created_at"] else None,
    }
    if include_secret:
        out["api_key"] = raw_key
    return out

async def list_models(dimensions: Optional[int] = None) -> List[Dict[str, Any]]:
    conn = await get_connection()
    try:
        q = f"SELECT {COLS} FROM embedding_models WHERE dimensions = $1 ORDER BY is_verified DESC, name" if dimensions else f"SELECT {COLS} FROM embedding_models ORDER BY is_verified DESC, dimensions, name"
        rows = await conn.fetch(q, dimensions) if dimensions else await conn.fetch(q)
        models = [row_to_model(r) for r in rows]
        changed = [(m["id"], m["matrix_status"]) for m, r in zip(models, rows) if m["matrix_status"] != r["matrix_status"]]
        if changed:
            await conn.executemany("UPDATE embedding_models SET matrix_status = $2 WHERE id = $1", changed)
        return models
    finally:
        await conn.close()

async def load_model(model_ref: Optional[str]) -> Optional[Dict[str, Any]]:
    if not model_ref:
        return None
    conn = await get_connection()
    try:
        row = await conn.fetchrow(f"SELECT {COLS} FROM embedding_models WHERE id = $1", str(model_ref))
        return row_to_model(row, include_secret=True) if row else None
    finally:
        await conn.close()

async def import_legacy_model_connectors() -> int:
    conn = await get_connection()
    try:
        rows = await conn.fetch("SELECT name, provider, config_json FROM connectors WHERE category = 'model'")
        known = {slug for r in await conn.fetch("SELECT model_id FROM embedding_models") for slug in model_slugs(r["model_id"])}
        imported = 0
        for row in rows:
            try:
                cfg = json.loads(row["config_json"] or "{}")
            except json.JSONDecodeError:
                continue
            mid = str(cfg.get("model_id") or "").strip()
            dims = int(cfg.get("dimensions") or 0) if str(cfg.get("dimensions") or "").isdigit() else 0
            if not mid or dims <= 0 or known.intersection(model_slugs(mid)):
                continue
            await conn.execute(
                "INSERT INTO embedding_models (id, name, model_id, provider, dimensions, notes) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (model_id) DO NOTHING",
                new_model_id(), row["name"], mid, LEGACY_PROVIDER.get(row["provider"], "custom"), dims, "Imported from Connectors",
            )
            known.update(model_slugs(mid))
            imported += 1
        return imported
    finally:
        await conn.close()
