"""Embedding model registry (table `embedding_models`)."""
import json, uuid
from typing import Any, Dict, List, Optional
from core.database import get_connection
from core.tenancy import OWN_FIRST, VISIBLE_MODELS, resolve_tenant
from .engine import list_calibrations, model_slugs

PROVIDERS = {"huggingface": "Hugging Face", "openai": "OpenAI", "cohere": "Cohere", "custom": "Custom"}
LEGACY_PROVIDER = {"huggingface": "huggingface", "openai": "openai", "cohere": "cohere"}
COLS = "id, name, model_id, provider, dimensions, matrix_status, notes, api_key, base_url, is_verified, validation_error, created_at, org_id, project_id"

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

def row_to_model(row: Any, include_secret: bool = False, project_id: Any = None) -> Dict[str, Any]:
    """`project_id` is the reader: a standard model is shown without the key and address its owner saved on it."""
    from core.credential_vault import decrypt_text
    row = dict(row)
    shared = project_id is not None and str(row["project_id"]) != str(project_id)
    if shared:
        row["api_key"] = row["base_url"] = None
    cal = model_calibrations(row["model_id"])
    raw_key = decrypt_text(row["api_key"]) if "api_key" in row else None
    out: Dict[str, Any] = {
        "id": row["id"], "name": row["name"], "model_id": row["model_id"],
        "provider": row["provider"], "provider_label": PROVIDERS.get(row["provider"], row["provider"]),
        "dimensions": row["dimensions"], "matrix_status": "calibrated" if cal else "none",
        "calibrations": cal, "notes": row["notes"],
        "base_url": row["base_url"] if "base_url" in row else None,
        "shared": shared,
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

async def list_models(dimensions: Optional[int] = None, org_id: Any = None, project_id: Any = None) -> List[Dict[str, Any]]:
    """Models of the project plus the standard ones it has not replaced with its own entry."""
    org_id, project_id = resolve_tenant(org_id, project_id)
    conn = await get_connection()
    try:
        rows = await conn.fetch(
            f"SELECT {COLS} FROM embedding_models WHERE {VISIBLE_MODELS} AND ($3::int IS NULL OR dimensions = $3) ORDER BY is_verified DESC, dimensions, name",
            org_id, project_id, dimensions,
        )
        own = {r["model_id"] for r in rows if r["project_id"] == project_id}
        rows = [r for r in rows if r["project_id"] == project_id or r["model_id"] not in own]
        models = [row_to_model(r, project_id=project_id) for r in rows]
        changed = [(m["id"], m["matrix_status"]) for m, r in zip(models, rows) if m["matrix_status"] != r["matrix_status"]]
        if changed:
            await conn.executemany("UPDATE embedding_models SET matrix_status = $2 WHERE id = $1", changed)
        return models
    finally:
        await conn.close()

async def load_model(model_ref: Optional[str], org_id: Any = None, project_id: Any = None) -> Optional[Dict[str, Any]]:
    """A model the project may use, by record id or model id."""
    if not model_ref:
        return None
    org_id, project_id = resolve_tenant(org_id, project_id)
    conn = await get_connection()
    try:
        row = await conn.fetchrow(
            f"SELECT {COLS} FROM embedding_models WHERE {VISIBLE_MODELS} AND (id = $3 OR model_id = $3) ORDER BY (id = $3) DESC, {OWN_FIRST} LIMIT 1",
            org_id, project_id, str(model_ref),
        )
        return row_to_model(row, include_secret=True, project_id=project_id) if row else None
    finally:
        await conn.close()

async def import_legacy_model_connectors() -> int:
    conn = await get_connection()
    try:
        rows = await conn.fetch("SELECT org_id, project_id, name, provider, config_json FROM connectors WHERE category = 'model'")
        known = {(r["project_id"], slug) for r in await conn.fetch("SELECT project_id, model_id FROM embedding_models") for slug in model_slugs(r["model_id"])}
        imported = 0
        for row in rows:
            try:
                cfg = json.loads(row["config_json"] or "{}")
            except json.JSONDecodeError:
                continue
            mid = str(cfg.get("model_id") or "").strip()
            dims = int(cfg.get("dimensions") or 0) if str(cfg.get("dimensions") or "").isdigit() else 0
            slugs = {(row["project_id"], slug) for slug in model_slugs(mid)}
            if not mid or dims <= 0 or known & slugs:
                continue
            await conn.execute(
                "INSERT INTO embedding_models (id, name, model_id, provider, dimensions, notes, org_id, project_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING",
                new_model_id(), row["name"], mid, LEGACY_PROVIDER.get(row["provider"], "custom"), dims, "Imported from Connectors", row["org_id"], row["project_id"],
            )
            known |= slugs
            imported += 1
        return imported
    finally:
        await conn.close()
