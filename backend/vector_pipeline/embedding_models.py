"""
Embedding model registry (table `embedding_models`).

Each model has a canonical `model_id` (e.g. sentence-transformers/all-MiniLM-L6-v2)
and its vector size. Projection matrices on disk are matched on `model_id`
(see engine.find_calibration), which also drives `matrix_status`.
"""
import json
import uuid
from typing import Any, Dict, List, Optional

from database import get_connection
from .engine import list_calibrations, model_slugs

PROVIDERS = {
    "huggingface": "Hugging Face",
    "openai": "OpenAI",
    "cohere": "Cohere",
    "custom": "Custom",
}
# Old `model` connectors -> registry provider
LEGACY_PROVIDER = {"huggingface": "huggingface", "openai": "openai", "cohere": "cohere"}

SELECT_COLUMNS = "id, name, model_id, provider, dimensions, matrix_status, notes, created_at"


def new_model_id() -> str:
    return f"em_{uuid.uuid4().hex[:12]}"


def model_calibrations(model_id: str) -> List[Dict[str, Any]]:
    """Projection matrices that use the model, as {direction: 'to' | 'from', model, file, shape}."""
    own = set(model_slugs(model_id))
    found = []
    for item in list_calibrations(model_id):
        outgoing = item["source_model"] in own
        found.append({
            "direction": "to" if outgoing else "from",
            "model": item["target_model"] if outgoing else item["source_model"],
            "file": item["file"],
            "shape": item["shape"],
            "trained_from_file": item.get("trained_from_file"),
            "sample_count": item.get("sample_count"),
        })
    return found


def row_to_model(row: Any) -> Dict[str, Any]:
    calibrations = model_calibrations(row["model_id"])
    return {
        "id": row["id"],
        "name": row["name"],
        "model_id": row["model_id"],
        "provider": row["provider"],
        "provider_label": PROVIDERS.get(row["provider"], row["provider"]),
        "dimensions": row["dimensions"],
        "matrix_status": "calibrated" if calibrations else "none",
        "calibrations": calibrations,
        "notes": row["notes"],
        "created_at": row["created_at"].isoformat() if row["created_at"] else None,
    }


async def list_models(dimensions: Optional[int] = None) -> List[Dict[str, Any]]:
    """All models (optionally of one vector size); persists any changed matrix_status."""
    conn = await get_connection()
    try:
        if dimensions:
            rows = await conn.fetch(f"SELECT {SELECT_COLUMNS} FROM embedding_models WHERE dimensions = $1 ORDER BY name", dimensions)
        else:
            rows = await conn.fetch(f"SELECT {SELECT_COLUMNS} FROM embedding_models ORDER BY dimensions, name")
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
        row = await conn.fetchrow(f"SELECT {SELECT_COLUMNS} FROM embedding_models WHERE id = $1", str(model_ref))
        return row_to_model(row) if row else None
    finally:
        await conn.close()


async def import_legacy_model_connectors() -> int:
    """Copy old `model` connectors into the registry (once per model_id); the connectors stay untouched."""
    conn = await get_connection()
    try:
        rows = await conn.fetch(
            "SELECT name, provider, config_json, detected_dimensions FROM connectors WHERE category = 'model'"
        )
        # all-MiniLM-L6-v2 and sentence-transformers/all-MiniLM-L6-v2 are the same model (as in find_calibration)
        known = {slug for r in await conn.fetch("SELECT model_id FROM embedding_models") for slug in model_slugs(r["model_id"])}
        imported = 0
        for row in rows:
            try:
                config = json.loads(row["config_json"] or "{}")
            except json.JSONDecodeError:
                continue
            model_id = str(config.get("model_id") or "").strip()
            try:
                dimensions = int(row["detected_dimensions"] or config.get("dimensions") or 0)
            except (TypeError, ValueError):
                dimensions = 0
            if not model_id or dimensions <= 0 or known.intersection(model_slugs(model_id)):
                continue
            await conn.execute(
                "INSERT INTO embedding_models (id, name, model_id, provider, dimensions, notes) "
                "VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (model_id) DO NOTHING",
                new_model_id(), row["name"], model_id, LEGACY_PROVIDER.get(row["provider"], "custom"),
                dimensions, "Imported from the Connectors page",
            )
            known.update(model_slugs(model_id))
            imported += 1
        return imported
    finally:
        await conn.close()
