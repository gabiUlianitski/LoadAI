import json
import re
import uuid
from typing import Any, Dict, Optional

from core.credential_vault import decrypt_secrets, split_and_encrypt_config
from core.database import get_connection
from core.tenancy import resolve_tenant

CATEGORIES = ("db", "model", "file", "rdb", "storage", "integrations", "llm", "scrape")

PROVIDERS: Dict[str, Dict[str, str]] = {
    "pgvector": {"category": "db", "label": "PostgreSQL / Supabase (TCP & HTTPS)"},
    "oracle": {"category": "rdb", "label": "Oracle"},
    "mssql": {"category": "rdb", "label": "Microsoft SQL Server"},
    "mysql": {"category": "rdb", "label": "MySQL"},
    "mariadb": {"category": "rdb", "label": "MariaDB"},
    "sqlite": {"category": "rdb", "label": "SQLite"},
    "qdrant": {"category": "db", "label": "Qdrant"},
    "pinecone": {"category": "db", "label": "Pinecone"},
    "weaviate": {"category": "db", "label": "Weaviate"},
    "sqlite_vec": {"category": "db", "label": "SQLite-vec"},
    "huggingface": {"category": "model", "label": "Hugging Face"},
    "openai": {"category": "model", "label": "OpenAI"},
    "cohere": {"category": "model", "label": "Cohere"},
    "voyage": {"category": "model", "label": "Voyage AI"},
    "custom_model": {"category": "model", "label": "Custom / Legacy Model"},
    "json_jsonl": {"category": "file", "label": "JSON / JSONL"},
    "csv": {"category": "file", "label": "CSV"},
    "npy": {"category": "file", "label": "NumPy (.npy)"},
    "pdf": {"category": "file", "label": "PDF Document (.pdf)"},
    "s3": {"category": "file", "label": "AWS S3 Bucket"},
    "postgresql": {"category": "rdb", "label": "PostgreSQL"},
    "local_files": {"category": "storage", "label": "Local files"},
    "slack": {"category": "integrations", "label": "Slack"},
    "airtable": {"category": "integrations", "label": "Airtable"},
    "google_sheets": {"category": "integrations", "label": "Google Sheets"},
    "gmail": {"category": "integrations", "label": "Gmail"},
    "mcp_server": {"category": "integrations", "label": "MCP Server (HTTP / SSE / Stdio)"},
    "openai_llm": {"category": "llm", "label": "OpenAI (GPT)"},
    "anthropic_llm": {"category": "llm", "label": "Anthropic (Claude)"},
    "gemini_llm": {"category": "llm", "label": "Google (Gemini)"},
    "firecrawl": {"category": "scrape", "label": "Firecrawl"},
    "searchapi": {"category": "scrape", "label": "SearchAPI"},
}

MASK_PREFIX = "****"
_URI_PASSWORD = re.compile(r"(://[^:/@\s]+:)([^@\s]+)(@)")


def provider_label(provider: str) -> str:
    return PROVIDERS.get(provider, {}).get("label", provider)


def mask_secret(value: Any) -> str:
    text = str(value or "")
    if not text:
        return ""
    return MASK_PREFIX + (text[-4:] if len(text) >= 12 else "")


def is_masked(value: Any) -> bool:
    return isinstance(value, str) and value.startswith(MASK_PREFIX)


def mask_uri(uri: str) -> str:
    return _URI_PASSWORD.sub(lambda m: f"{m.group(1)}{MASK_PREFIX}{m.group(3)}", uri)


def merge_credentials(existing: Dict[str, Any], incoming: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    if incoming is None:
        return dict(existing)
    merged: Dict[str, Any] = {}
    for key, value in incoming.items():
        if is_masked(value):
            if key in existing:
                merged[key] = existing[key]
        elif value not in (None, ""):
            merged[key] = value
    return merged


def merge_config(existing: Dict[str, Any], incoming: Dict[str, Any]) -> Dict[str, Any]:
    merged = dict(incoming)
    uri = merged.get("connection_uri")
    old_uri = existing.get("connection_uri")
    if isinstance(uri, str) and MASK_PREFIX in uri and old_uri and mask_uri(old_uri) == uri:
        merged["connection_uri"] = old_uri
    return merged


def normalize_config(config: Dict[str, Any]) -> Dict[str, Any]:
    clean: Dict[str, Any] = {}
    for key, value in (config or {}).items():
        if isinstance(value, str):
            value = value.strip()
        if value in (None, ""):
            continue
        if key == "dimensions":
            continue
        if key == "port":
            try:
                value = int(value)
            except (TypeError, ValueError):
                raise ValueError(f"'{key}' must be an integer")
            if value <= 0:
                raise ValueError(f"'{key}' must be positive")
        clean[key] = value
    return clean


def encrypt_credentials_blob(credentials: Dict[str, Any]) -> Optional[bytes]:
    if not credentials:
        return None
    _, blob = split_and_encrypt_config(credentials)
    return blob


def _loads(text: Any) -> Dict[str, Any]:
    if isinstance(text, dict):
        return text
    if not text:
        return {}
    try:
        data = json.loads(text)
        return data if isinstance(data, dict) else {}
    except json.JSONDecodeError:
        return {}


def _iso(value: Any) -> Optional[str]:
    return value.isoformat() if value is not None else None


def row_to_internal(row: Any) -> Dict[str, Any]:
    from core.credential_vault import restore_uri_passwords
    config = _loads(row["config_json"])
    enc_blob = row["encrypted_secrets"] if "encrypted_secrets" in row else None
    creds = decrypt_secrets(enc_blob) if enc_blob else _loads(row["credentials_json"])
    return {
        "id": row["id"],
        "org_id": str(row["org_id"]) if "org_id" in row and row["org_id"] else None,
        "project_id": str(row["project_id"]) if "project_id" in row and row["project_id"] else None,
        "name": row["name"],
        "category": row["category"],
        "provider": row["provider"],
        "config": restore_uri_passwords(_redact_config_secrets(config), creds),
        "credentials": creds,
        "dimensions": None,
        "status": row["status"] or "untested",
        "status_message": row["status_message"],
        "last_tested_at": _iso(row["last_tested_at"]),
        "created_at": _iso(row["created_at"]),
        "updated_at": _iso(row["updated_at"]),
    }



_SENSITIVE_CONFIG_KEYS = ("api_key", "token", "secret", "password", "connection_string")

def _redact_config_secrets(cfg: dict) -> dict:
    out = {}
    for k, v in (cfg or {}).items():
        if isinstance(v, dict):
            out[k] = _redact_config_secrets(v)
        elif isinstance(v, str) and v and any(s in k.lower() for s in _SENSITIVE_CONFIG_KEYS):
            out[k] = f"****-{v[-4:]}" if len(v) > 4 else "****"
        else:
            out[k] = v
    return out

def row_to_public(row: Any) -> Dict[str, Any]:
    data = row_to_internal(row)
    if isinstance(data["config"].get("connection_uri"), str):
        data["config"]["connection_uri"] = mask_uri(data["config"]["connection_uri"])
    data["credentials"] = {k: mask_secret(v) for k, v in data["credentials"].items()}
    data["has_credentials"] = bool(data["credentials"])
    data["provider_label"] = provider_label(data["provider"])
    return data


SELECT_COLUMNS = """
    id, org_id, project_id, name, category, provider, config_json, credentials_json, encrypted_secrets,
    status, status_message, last_tested_at, created_at, updated_at
"""



async def ensure_integrations_category_allowed() -> None:
    try:
        conn = await get_connection()
        try:
            await conn.execute("ALTER TABLE connectors DROP CONSTRAINT IF EXISTS connectors_category_check")
            await conn.execute(
                "ALTER TABLE connectors ADD CONSTRAINT connectors_category_check "
                "CHECK (category IN ('db', 'model', 'file', 'rdb', 'storage', 'integrations', 'llm', 'scrape'))"
            )
        finally:
            await conn.close()
    except Exception:
        pass


async def load_connector(
    connector_id: str,
    org_id: Optional[uuid.UUID] = None,
    project_id: Optional[uuid.UUID] = None,
) -> Optional[Dict[str, Any]]:
    """A connector of the given project, or of the project the running workflow belongs to."""
    if not connector_id:
        return None
    org_id, project_id = resolve_tenant(org_id, project_id)
    conn = await get_connection()
    try:
        row = await conn.fetchrow(
            f"SELECT {SELECT_COLUMNS} FROM connectors WHERE id = $1 AND org_id = $2 AND project_id = $3",
            str(connector_id), org_id, project_id,
        )
        return row_to_internal(row) if row else None
    finally:
        await conn.close()
