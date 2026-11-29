"""
Embedding model registry routes (mounted at /api/models)

Model schemas (model ID + vector size) used by the VectorVault Projector and the
vector Source / Target nodes. Projection matrices are listed per model.
"""
from typing import Optional

import asyncpg
from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

from database import get_connection
from vector_pipeline.embedding_models import PROVIDERS, SELECT_COLUMNS, list_models, new_model_id, row_to_model

router = APIRouter()

MAX_DIMENSIONS = 65536


class ModelCreate(BaseModel):
    name: str
    model_id: str
    provider: str = "custom"
    dimensions: int
    notes: Optional[str] = None


class ModelUpdate(BaseModel):
    name: Optional[str] = None
    model_id: Optional[str] = None
    provider: Optional[str] = None
    dimensions: Optional[int] = None
    notes: Optional[str] = None


def _clean(name: Optional[str], model_id: Optional[str], provider: Optional[str], dimensions: Optional[int]) -> None:
    if name is not None and not name.strip():
        raise HTTPException(status_code=400, detail="Display name is required")
    if model_id is not None and not model_id.strip():
        raise HTTPException(status_code=400, detail="Model ID is required")
    if provider is not None and provider not in PROVIDERS:
        raise HTTPException(status_code=400, detail=f"provider must be one of {', '.join(PROVIDERS)}")
    if dimensions is not None and not 0 < dimensions <= MAX_DIMENSIONS:
        raise HTTPException(status_code=400, detail=f"dimensions must be between 1 and {MAX_DIMENSIONS}")


def _duplicate(model_id: str) -> HTTPException:
    return HTTPException(status_code=409, detail=f"A model with ID '{model_id}' is already registered")


@router.get("/providers")
async def list_providers():
    return [{"id": p, "label": label} for p, label in PROVIDERS.items()]


@router.get("")
async def get_models(dimensions: Optional[int] = Query(None, description="Only models with this vector size")):
    """List registered embedding models with their projection matrices"""
    return await list_models(dimensions)


@router.get("/{model_ref}")
async def get_model(model_ref: str):
    conn = await get_connection()
    try:
        row = await conn.fetchrow(f"SELECT {SELECT_COLUMNS} FROM embedding_models WHERE id = $1", model_ref)
    finally:
        await conn.close()
    if not row:
        raise HTTPException(status_code=404, detail="Model not found")
    return row_to_model(row)


@router.post("")
async def create_model(model: ModelCreate):
    _clean(model.name, model.model_id, model.provider, model.dimensions)
    conn = await get_connection()
    try:
        row = await conn.fetchrow(
            f"INSERT INTO embedding_models (id, name, model_id, provider, dimensions, notes) "
            f"VALUES ($1, $2, $3, $4, $5, $6) RETURNING {SELECT_COLUMNS}",
            new_model_id(), model.name.strip(), model.model_id.strip(), model.provider,
            model.dimensions, (model.notes or "").strip() or None,
        )
    except asyncpg.UniqueViolationError:
        raise _duplicate(model.model_id.strip())
    finally:
        await conn.close()
    return row_to_model(row)


@router.put("/{model_ref}")
async def update_model(model_ref: str, model: ModelUpdate):
    _clean(model.name, model.model_id, model.provider, model.dimensions)
    changes = {k: v for k, v in model.model_dump(exclude_unset=True).items() if v is not None or k == "notes"}
    for key in ("name", "model_id", "notes"):
        if isinstance(changes.get(key), str):
            changes[key] = changes[key].strip() or None
    conn = await get_connection()
    try:
        if not await conn.fetchval("SELECT 1 FROM embedding_models WHERE id = $1", model_ref):
            raise HTTPException(status_code=404, detail="Model not found")
        if changes:
            columns = list(changes)
            assignments = ", ".join(f"{column} = ${i + 2}" for i, column in enumerate(columns))
            try:
                await conn.execute(
                    f"UPDATE embedding_models SET {assignments} WHERE id = $1",
                    model_ref, *[changes[c] for c in columns],
                )
            except asyncpg.UniqueViolationError:
                raise _duplicate(changes.get("model_id", ""))
        row = await conn.fetchrow(f"SELECT {SELECT_COLUMNS} FROM embedding_models WHERE id = $1", model_ref)
    finally:
        await conn.close()
    return row_to_model(row)


@router.delete("/{model_ref}")
async def delete_model(model_ref: str):
    conn = await get_connection()
    try:
        name = await conn.fetchval("DELETE FROM embedding_models WHERE id = $1 RETURNING name", model_ref)
    finally:
        await conn.close()
    if name is None:
        raise HTTPException(status_code=404, detail="Model not found")
    return {"message": f"Model '{name}' deleted"}
