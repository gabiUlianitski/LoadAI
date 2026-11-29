"""
Connectors hub routes (mounted at /api/connectors)

Vector databases, embedding models and files / storage used by the `vector`
workflow components. Credentials are stored server side and always masked in
responses.
"""
import json
import uuid
from typing import Any, Dict, Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from database import get_connection
from vector_pipeline.connectors import (
    CATEGORIES,
    PROVIDERS,
    SELECT_COLUMNS,
    merge_config,
    merge_credentials,
    normalize_config,
    row_to_internal,
    row_to_public,
)
from vector_pipeline import pgconn, supabase_rest
from vector_pipeline.io import ConnectorIOError
from vector_pipeline.probe import probe_connector

router = APIRouter()

DISCOVER_PROVIDERS = ("pgvector", "postgresql")


class ConnectorCreate(BaseModel):
    name: str
    category: str
    provider: str
    config: Dict[str, Any] = {}
    credentials: Optional[Dict[str, Any]] = None


class ConnectorUpdate(BaseModel):
    name: Optional[str] = None
    provider: Optional[str] = None
    config: Optional[Dict[str, Any]] = None
    credentials: Optional[Dict[str, Any]] = None


def _check_supabase_https(provider: str, config: Dict[str, Any], credentials: Dict[str, Any]) -> Dict[str, Any]:
    """
    Supabase HTTPS API (port 443) connectors need a project URL and a key instead of a PostgreSQL host.
    Returns the config with the project URL normalised to https://<ref>.supabase.co.
    """
    mode = config.get("connection_mode")
    if mode and mode not in supabase_rest.MODES:
        raise HTTPException(status_code=400, detail=f"connection_mode must be one of {', '.join(supabase_rest.MODES)}")
    if not supabase_rest.uses_https({"provider": provider, "config": config}):
        return config
    try:
        project_url = supabase_rest.normalize_project_url(str(config.get("project_url", "")))
    except ConnectorIOError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not credentials.get("api_key"):
        raise HTTPException(status_code=400, detail="A Service Role / Anon key is required for the Supabase HTTPS API")
    return {**config, "project_url": project_url}


class DiscoverRequest(BaseModel):
    provider: str = "pgvector"
    connector_id: Optional[str] = None
    config: Dict[str, Any] = {}
    credentials: Optional[Dict[str, Any]] = None


def _validate_provider(category: str, provider: str) -> None:
    if category not in CATEGORIES:
        raise HTTPException(status_code=400, detail=f"category must be one of {', '.join(CATEGORIES)}")
    info = PROVIDERS.get(provider)
    if not info or info["category"] != category:
        valid = [p for p, i in PROVIDERS.items() if i["category"] == category]
        raise HTTPException(status_code=400, detail=f"provider for '{category}' must be one of {', '.join(valid)}")


def _clean_config(config: Dict[str, Any]) -> Dict[str, Any]:
    try:
        return normalize_config(config)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/providers")
async def list_providers():
    """Provider catalog grouped by category"""
    return {
        category: [{"id": p, "label": i["label"]} for p, i in PROVIDERS.items() if i["category"] == category]
        for category in CATEGORIES
    }


@router.get("")
async def get_connectors(category: Optional[str] = Query(None, description="db | model | file | rdb | storage (comma separated)")):
    """List connectors (credentials masked)"""
    categories = [c.strip() for c in category.split(",") if c.strip()] if category else list(CATEGORIES)
    invalid = [c for c in categories if c not in CATEGORIES]
    if invalid:
        raise HTTPException(status_code=400, detail=f"Unknown category: {', '.join(invalid)}")
    conn = await get_connection()
    try:
        rows = await conn.fetch(
            f"SELECT {SELECT_COLUMNS} FROM connectors WHERE category = ANY($1::text[]) ORDER BY category, name",
            categories,
        )
        return [row_to_public(r) for r in rows]
    finally:
        await conn.close()


@router.post("/discover")
async def discover_tables(request: DiscoverRequest):
    """
    List tables / columns of a PostgreSQL (pgvector) database using the connection details currently
    entered in the form - nothing is saved. With `connector_id`, masked or omitted secrets fall back
    to the stored ones. Connects with keyword arguments only, so any password is safe.
    """
    if request.provider not in DISCOVER_PROVIDERS:
        raise HTTPException(status_code=400, detail=f"Table discovery supports: {', '.join(DISCOVER_PROVIDERS)}")
    config = _clean_config(request.config)
    credentials = merge_credentials({}, request.credentials or {})
    if request.connector_id:
        conn = await get_connection()
        try:
            row = await conn.fetchrow(f"SELECT {SELECT_COLUMNS} FROM connectors WHERE id = $1", request.connector_id)
        finally:
            await conn.close()
        if not row:
            raise HTTPException(status_code=404, detail="Connector not found")
        stored = row_to_internal(row)
        config = merge_config(stored["config"], config)
        credentials = merge_credentials(stored["credentials"], request.credentials)
    target = {"name": "discover", "provider": request.provider, "config": config, "credentials": credentials}
    try:
        if supabase_rest.uses_https(target):  # Supabase over HTTPS (port 443): list tables through PostgREST
            return await supabase_rest.discover(target)
        return await pgconn.discover_schema(target)
    except ConnectorIOError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:  # unexpected driver / catalog errors: report, never 500 with a traceback
        raise HTTPException(status_code=400, detail=f"Could not read the database catalog: {exc}")


@router.get("/{connector_id}")
async def get_connector(connector_id: str):
    """Get a single connector (credentials masked)"""
    conn = await get_connection()
    try:
        row = await conn.fetchrow(f"SELECT {SELECT_COLUMNS} FROM connectors WHERE id = $1", connector_id)
        if not row:
            raise HTTPException(status_code=404, detail="Connector not found")
        return row_to_public(row)
    finally:
        await conn.close()


@router.post("")
async def create_connector(connector: ConnectorCreate):
    """Create a connector"""
    name = connector.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="name is required")
    _validate_provider(connector.category, connector.provider)
    config = _clean_config(connector.config)
    credentials = merge_credentials({}, connector.credentials or {})
    config = _check_supabase_https(connector.provider, config, credentials)

    conn = await get_connection()
    try:
        row = await conn.fetchrow(
            f"""
            INSERT INTO connectors (id, name, category, provider, config_json, credentials_json)
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING {SELECT_COLUMNS}
            """,
            f"conn_{uuid.uuid4().hex[:12]}",
            name,
            connector.category,
            connector.provider,
            json.dumps(config),
            json.dumps(credentials) if credentials else None,
        )
        return row_to_public(row)
    finally:
        await conn.close()


@router.put("/{connector_id}")
async def update_connector(connector_id: str, update: ConnectorUpdate):
    """Update a connector. Masked credential values keep the stored secret."""
    conn = await get_connection()
    try:
        row = await conn.fetchrow(f"SELECT {SELECT_COLUMNS} FROM connectors WHERE id = $1", connector_id)
        if not row:
            raise HTTPException(status_code=404, detail="Connector not found")
        current = row_to_internal(row)

        provider = update.provider or current["provider"]
        _validate_provider(current["category"], provider)
        config = (
            merge_config(current["config"], _clean_config(update.config))
            if update.config is not None
            else current["config"]
        )
        credentials = merge_credentials(current["credentials"], update.credentials)
        config = _check_supabase_https(provider, config, credentials)
        name = update.name.strip() if update.name is not None else current["name"]
        if not name:
            raise HTTPException(status_code=400, detail="name is required")

        connection_changed = (
            provider != current["provider"]
            or config != current["config"]
            or credentials != current["credentials"]
        )
        row = await conn.fetchrow(
            f"""
            UPDATE connectors SET
                name = $2, provider = $3, config_json = $4, credentials_json = $5,
                status = CASE WHEN $6 THEN 'untested' ELSE status END,
                status_message = CASE WHEN $6 THEN NULL ELSE status_message END,
                detected_dimensions = CASE WHEN $6 THEN NULL ELSE detected_dimensions END,
                updated_at = NOW()
            WHERE id = $1
            RETURNING {SELECT_COLUMNS}
            """,
            connector_id,
            name,
            provider,
            json.dumps(config),
            json.dumps(credentials) if credentials else None,
            connection_changed,
        )
        return row_to_public(row)
    finally:
        await conn.close()


@router.delete("/{connector_id}")
async def delete_connector(connector_id: str):
    """Delete a connector"""
    conn = await get_connection()
    try:
        result = await conn.execute("DELETE FROM connectors WHERE id = $1", connector_id)
        if result == "DELETE 0":
            raise HTTPException(status_code=404, detail="Connector not found")
        return {"message": "Connector deleted successfully", "id": connector_id}
    finally:
        await conn.close()


@router.post("/{connector_id}/duplicate")
async def duplicate_connector(connector_id: str):
    """
    Copy a connector (config and stored credentials, copied server side so secrets never leave it).
    The copy is named "<name>_copy" ("_copy2", "_copy3", ... when that name is taken) and starts untested.
    """
    conn = await get_connection()
    try:
        source = await conn.fetchrow("SELECT name FROM connectors WHERE id = $1", connector_id)
        if not source:
            raise HTTPException(status_code=404, detail="Connector not found")
        taken = {r["name"] for r in await conn.fetch("SELECT name FROM connectors WHERE name LIKE $1", f"{source['name']}\\_copy%")}
        name = f"{source['name']}_copy"
        number = 2
        while name in taken:
            name = f"{source['name']}_copy{number}"
            number += 1
        row = await conn.fetchrow(
            f"""
            INSERT INTO connectors (id, name, category, provider, config_json, credentials_json)
            SELECT $2, $3, category, provider, config_json, credentials_json FROM connectors WHERE id = $1
            RETURNING {SELECT_COLUMNS}
            """,
            connector_id,
            f"conn_{uuid.uuid4().hex[:12]}",
            name,
        )
        return row_to_public(row)
    finally:
        await conn.close()


@router.post("/{connector_id}/test")
async def test_connector(connector_id: str):
    """Health check: connectivity / metadata validation + dimension detection"""
    conn = await get_connection()
    try:
        row = await conn.fetchrow(f"SELECT {SELECT_COLUMNS} FROM connectors WHERE id = $1", connector_id)
        if not row:
            raise HTTPException(status_code=404, detail="Connector not found")
        result = await probe_connector(row_to_internal(row))
        updated = await conn.fetchrow(
            f"""
            UPDATE connectors SET
                status = $2, status_message = $3, detected_dimensions = $4,
                last_tested_at = NOW(), updated_at = NOW()
            WHERE id = $1
            RETURNING {SELECT_COLUMNS}
            """,
            connector_id,
            result["status"],
            result["message"],
            result.get("dimensions"),
        )
        return {**result, "connector": row_to_public(updated)}
    finally:
        await conn.close()
