"""Embedding model registry endpoints (`/api/models`)."""
import asyncio
import time
from typing import Optional
from asyncpg import UniqueViolationError
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from core.auth import ProjectContext, require_permission
from core.database import get_connection
from core.tenancy import VISIBLE_MODELS
from engine.embedding_models import (
    PROVIDERS, COLS, import_legacy_model_connectors, list_models, new_model_id, row_to_model
)
from engine.embeddings import embed_texts_sync

router = APIRouter()


async def _not_editable(conn, ctx: ProjectContext, model_id: str) -> HTTPException:
    """403 for a standard model, 404 for one that does not exist or belongs to someone else."""
    if await conn.fetchval(f"SELECT 1 FROM embedding_models WHERE {VISIBLE_MODELS} AND id = $3", ctx.org_id, ctx.project_id, model_id):
        return HTTPException(status_code=403, detail="This is a standard model shared by all projects. Add it as a new model to use your own API key or settings.")
    return HTTPException(status_code=404, detail="Embedding model not found")


class ModelPayload(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    model_id: str = Field(..., min_length=1, max_length=256)
    provider: str = "huggingface"
    dimensions: int = Field(..., ge=1, le=65536)
    notes: Optional[str] = None
    api_key: Optional[str] = None
    base_url: Optional[str] = None
    is_verified: Optional[bool] = None


class ModelUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=120)
    model_id: Optional[str] = Field(None, min_length=1, max_length=256)
    provider: Optional[str] = None
    dimensions: Optional[int] = Field(None, ge=1, le=65536)
    notes: Optional[str] = None
    api_key: Optional[str] = None
    base_url: Optional[str] = None
    is_verified: Optional[bool] = None


class ModelValidatePayload(BaseModel):
    model_id: str = Field(..., min_length=1, max_length=256)
    provider: str = "huggingface"
    dimensions: Optional[int] = Field(None, ge=1, le=65536)
    api_key: Optional[str] = None
    base_url: Optional[str] = None
    existing_model_record_id: Optional[str] = None
    existing_id: Optional[str] = None


async def _run_validation(model_id: str, provider: str, dimensions: Optional[int], api_key: Optional[str], base_url: Optional[str]) -> dict:
    t0 = time.perf_counter()
    vecs = await asyncio.to_thread(
        embed_texts_sync,
        model_id.strip(),
        ["LoadAI connection test"],
        dimensions,
        1,
        api_key,
        base_url,
        provider,
    )
    ms = round((time.perf_counter() - t0) * 1000)
    actual_dim = int(vecs.shape[1]) if vecs.ndim == 2 else 0
    if dimensions and actual_dim != dimensions:
        raise ValueError(f"Dimension mismatch: model returned {actual_dim}D vectors, expected {dimensions}D.")
    return {"ok": True, "dimensions": actual_dim, "latency_ms": ms, "message": f"Connected ({actual_dim}D in {ms} ms)"}


@router.get("")
async def get_models(dimensions: Optional[int] = Query(None, ge=1, le=65536), ctx: ProjectContext = Depends(require_permission("models:read"))):
    await import_legacy_model_connectors()
    return {"models": await list_models(dimensions, ctx.org_id, ctx.project_id), "providers": PROVIDERS}


class ModelDiscoverPayload(BaseModel):
    provider: str = "custom"
    api_key: Optional[str] = None
    base_url: Optional[str] = None


class ModelEnvCheckPayload(BaseModel):
    model_id: str = ""
    provider: str = "huggingface"
    dimensions: Optional[int] = None
    api_key: Optional[str] = None
    base_url: Optional[str] = None
    existing_id: Optional[str] = None
    scale_mode: str = "mb"          # "mb" | "chunks" | "path"
    data_mb: float = 50.0           # raw data size in MB (PDF/JSON/CSV/TXT)
    chunk_count: int = 25000        # direct chunk or JSON record count
    source_path: Optional[str] = None


@router.post("/check-env")
async def check_model_environment(body: ModelEnvCheckPayload, ctx: ProjectContext = Depends(require_permission("models:write"))):
    import os, shutil, importlib.util
    prov = (body.provider or "huggingface").strip().lower()
    mid = (body.model_id or "").strip()
    low = mid.lower()
    checks = []
    status = "ok"

    # 1. System RAM & Disk
    avail_gb = None
    try:
        import psutil
        vm = psutil.virtual_memory()
        avail_gb = round(vm.available / (1024 ** 3), 2)
        total_gb = round(vm.total / (1024 ** 3), 2)
        checks.append({"label": "System Memory", "detail": f"{avail_gb} GB available / {total_gb} GB total", "ok": True})
    except Exception:
        checks.append({"label": "System Memory", "detail": "psutil not installed (assuming >= 2 GB)", "ok": True})

    free_disk_gb = round(shutil.disk_usage(".").free / (1024 ** 3), 1)
    checks.append({"label": "Free Disk Space", "detail": f"{free_disk_gb} GB free", "ok": free_disk_gb >= 2.0})
    if free_disk_gb < 2.0:
        status = "warn"

    # 2. Estimate model footprint & runtime fit
    if prov in ("openai", "cohere") or (prov == "custom" and (body.base_url or "").strip().startswith("http")):
        est_ram_gb = 0.05
        checks.append({"label": "Execution Mode", "detail": "Remote API inference (~50 MB local RAM footprint)", "ok": True})
        has_httpx = importlib.util.find_spec("httpx") is not None
        checks.append({"label": "HTTP Client (httpx)", "detail": "Installed" if has_httpx else "Missing httpx", "ok": has_httpx})
        if not has_httpx:
            status = "error"
    else:
        est_ram_gb = 2.4 if "large" in low or "e5-large" in low or "bge-m3" in low else (1.1 if "base" in low or "mpnet" in low else 0.35)
        has_fe = importlib.util.find_spec("fastembed") is not None
        has_st = importlib.util.find_spec("sentence_transformers") is not None
        checks.append({"label": "FastEmbed (ONNX Runtime)", "detail": "Installed (lightweight, zero PyTorch)" if has_fe else "Not installed", "ok": has_fe})
        checks.append({"label": "SentenceTransformers", "detail": "Installed" if has_st else "Not installed (optional if FastEmbed active)", "ok": has_fe or has_st})
        if not has_fe and not has_st:
            status = "error"
        if mid and (os.path.isabs(mid) or mid.startswith(("trained_models", "storage/models", "storage\\models"))):
            exists = os.path.exists(mid)
            checks.append({"label": "Local Model Path", "detail": f"Found on disk: {mid}" if exists else f"Path not found: {mid}", "ok": exists})
            if not exists:
                status = "error"
        checks.append({"label": "Estimated Model Footprint", "detail": f"~{est_ram_gb} GB RAM needed for {mid or 'selected model'}", "ok": True})
        if avail_gb is not None and avail_gb < est_ram_gb:
            status = "error" if avail_gb < (est_ram_gb * 0.6) else "warn"
            checks.append({"label": "Memory Fit Warning", "detail": f"Only {avail_gb} GB free RAM; model may need ~{est_ram_gb} GB.", "ok": False})

    # 3. Format-Agnostic Workload Capacity (MB, Chunks/Records, or Real Folder Scan)
    mode = (body.scale_mode or "mb").strip().lower()
    dims = int(body.dimensions or 384)
    if mode == "path":
        sp = (body.source_path or "").strip()
        if not sp or not os.path.exists(sp):
            status = "error"
            scanned_detail = f"Path not found on backend server: {sp or '(empty)'}"
            est_chunks = 0
        else:
            total_bytes = 0
            file_counts = {}
            if os.path.isfile(sp):
                total_bytes = os.path.getsize(sp)
                ext = os.path.splitext(sp)[1].lower() or "file"
                file_counts[ext] = 1
            else:
                for root, _, files in os.walk(sp):
                    for fn in files:
                        fp = os.path.join(root, fn)
                        try:
                            total_bytes += os.path.getsize(fp)
                            ext = os.path.splitext(fn)[1].lower() or "other"
                            file_counts[ext] = file_counts.get(ext, 0) + 1
                        except OSError:
                            pass
            actual_mb = round(max(0.01, total_bytes / (1024 ** 2)), 2)
            est_chunks = max(1, int(actual_mb * 450))
            breakdown = ", ".join(f"{cnt} {ext}" for ext, cnt in sorted(file_counts.items())[:5]) or "0 files"
            scanned_detail = f"Scanned {actual_mb} MB ({breakdown}) -> ~{est_chunks:,} chunks"
    elif mode == "chunks":
        est_chunks = max(1, int(body.chunk_count or 25000))
        scanned_detail = f"Target: {est_chunks:,} chunks / JSON records"
    else:
        mb = max(0.1, float(body.data_mb or 50.0))
        est_chunks = max(1, int(mb * 450))
        scanned_detail = f"Target: {mb:,.1f} MB raw data (PDF/JSON/CSV/TXT) -> ~{est_chunks:,} chunks"

    vec_storage_mb = round((est_chunks * dims * 4 * 1.5) / (1024 ** 2), 1)
    peak_ram_gb = round(est_ram_gb + 0.35, 2)
    is_cloud = prov in ("openai", "cohere") or (prov == "custom" and (body.base_url or "").strip().startswith("http"))
    chunks_per_sec = 800 if is_cloud else (220 if est_ram_gb <= 0.5 else 45)
    est_minutes = round(max(0.1, est_chunks / chunks_per_sec / 60.0), 1)
    est_tokens_m = round((est_chunks * 450) / 1_000_000, 2)
    est_cost = "$0.00 (local)" if not is_cloud else (f"~${round(est_tokens_m * 0.02, 2):.2f}" if "small" in low else f"~${round(est_tokens_m * 0.13, 2):.2f}")

    ram_fit_ok = True if avail_gb is None else (avail_gb >= peak_ram_gb)
    disk_fit_ok = (free_disk_gb * 1024) >= (vec_storage_mb + est_ram_gb * 1024 + 500)
    if not ram_fit_ok or not disk_fit_ok:
        status = "error" if status == "ok" else status

    checks.append({"label": "Data Volume & Format", "detail": scanned_detail, "ok": est_chunks > 0})
    if est_chunks > 0:
        checks.append({
            "label": "Projected Resource & Throughput Fit",
            "detail": f"Peak RAM ~{peak_ram_gb} GB | Vector Index ({dims}D) ~{vec_storage_mb} MB | Est. Time ~{est_minutes} min | Est. Cost: {est_cost}",
            "ok": ram_fit_ok and disk_fit_ok,
        })

    summary = (
        "Environment & storage fit verified for this workload." if status == "ok"
        else "Compatible with minor warnings - review details below." if status == "warn"
        else "Capacity or runtime issue detected - see failed check(s) below."
    )
    return {"ok": status != "error", "status": status, "summary": summary, "checks": checks}


@router.post("/discover")
async def discover_provider_models(body: ModelDiscoverPayload, ctx: ProjectContext = Depends(require_permission("models:write"))):
    import urllib.request, urllib.error, json
    prov = (body.provider or "custom").strip().lower()
    base = (body.base_url or "").strip().rstrip("/")
    if not base:
        if prov == "openai":
            base = "https://api.openai.com/v1"
        elif prov == "cohere":
            base = "https://api.cohere.com/v1"
        else:
            base = "http://localhost:11434/v1"
    url = f"{base}/models"
    if prov in ("openai", "cohere") and not (body.api_key and body.api_key.strip()):
        return {"ok": False, "models": [], "message": f"Enter your {prov.title()} API key first to fetch available models.", "endpoint": url}
    headers = {"Accept": "application/json", "User-Agent": "LoadAI/1.0"}
    if body.api_key and body.api_key.strip():
        headers["Authorization"] = f"Bearer {body.api_key.strip()}"
    try:
        req = urllib.request.Request(url, headers=headers, method="GET")
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        raw_items = data.get("data") or data.get("models") or []
        ids = []
        for item in raw_items:
            mid = item.get("id") or item.get("name") if isinstance(item, dict) else str(item)
            if mid:
                ids.append(mid)
        unique_ids = sorted(set(ids))
        embed_only = [m for m in unique_ids if "embed" in m.lower()]
        return {"ok": True, "models": embed_only or unique_ids, "endpoint": url}
    except urllib.error.HTTPError as he:
        body_txt = ""
        try:
            body_txt = he.read().decode("utf-8", errors="ignore")[:300]
        except Exception:
            pass
        return {"ok": False, "models": [], "message": f"Upstream HTTP {he.code} at {url}: {body_txt or he.reason}", "endpoint": url}
    except Exception as exc:
        return {"ok": False, "models": [], "message": f"{exc} ({url})", "endpoint": url}


@router.post("/validate")
async def validate_model_config(body: ModelValidatePayload, ctx: ProjectContext = Depends(require_permission("models:write"))):
    effective_key = (body.api_key or "").strip() or None
    effective_url = (body.base_url or "").strip() or None
    rec_id = body.existing_model_record_id or body.existing_id
    if not effective_key and rec_id:
        conn = await get_connection()
        try:
            row = await conn.fetchrow("SELECT api_key, base_url FROM embedding_models WHERE id = $1 AND org_id = $2 AND project_id = $3", rec_id, ctx.org_id, ctx.project_id)
            if row:
                from core.credential_vault import decrypt_text
                effective_key = decrypt_text(row["api_key"])
                if not effective_url:
                    effective_url = row["base_url"]
        finally:
            await conn.close()
    try:
        return await _run_validation(body.model_id, body.provider, body.dimensions, effective_key, effective_url)
    except Exception as exc:
        detail = str(exc)
        resp = getattr(exc, "response", None)
        if resp is not None:
            try:
                err_obj = resp.json().get("error", {})
                if isinstance(err_obj, dict) and err_obj.get("message"):
                    detail = f"HTTP {resp.status_code}: {err_obj['message']}"
            except Exception:
                detail = f"HTTP {resp.status_code}: {resp.text[:250]}"
        raise HTTPException(status_code=400, detail=detail) from exc


@router.post("/{model_id}/validate")
async def validate_saved_model(model_id: str, ctx: ProjectContext = Depends(require_permission("models:write"))):
    conn = await get_connection()
    try:
        row = await conn.fetchrow(f"SELECT {COLS} FROM embedding_models WHERE {VISIBLE_MODELS} AND id = $3", ctx.org_id, ctx.project_id, model_id)
        if not row:
            raise HTTPException(status_code=404, detail="Embedding model not found")
        if row["project_id"] != ctx.project_id:  # a standard model: check it, but do not change the shared entry
            try:
                res = await _run_validation(row["model_id"], row["provider"], row["dimensions"], None, None)
            except Exception as exc:
                res = {"ok": False, "message": str(exc)}
            return {**res, "model": row_to_model(row, project_id=ctx.project_id)}
        try:
            res = await _run_validation(row["model_id"], row["provider"], row["dimensions"], row["api_key"], row["base_url"])
            updated = await conn.fetchrow(
                f"UPDATE embedding_models SET is_verified = TRUE, validation_error = NULL WHERE id = $1 RETURNING {COLS}",
                model_id,
            )
            return {**res, "model": row_to_model(updated)}
        except Exception as exc:
            err = str(exc)
            updated = await conn.fetchrow(
                f"UPDATE embedding_models SET is_verified = FALSE, validation_error = $2 WHERE id = $1 RETURNING {COLS}",
                model_id, err,
            )
            return {"ok": False, "message": err, "model": row_to_model(updated)}
    finally:
        await conn.close()


@router.post("", status_code=201)
async def create_model(body: ModelPayload, ctx: ProjectContext = Depends(require_permission("models:write"))):
    from core.credential_vault import encrypt_text
    provider = body.provider if body.provider in PROVIDERS else "custom"
    clean_key = encrypt_text((body.api_key or "").strip() or None)
    clean_url = (body.base_url or "").strip() or None
    verified = bool(body.is_verified)
    val_err = None if verified else "Not yet verified ? run Test Connection"
    conn = await get_connection()
    try:
        row = await conn.fetchrow(
            f"""INSERT INTO embedding_models (id, name, model_id, provider, dimensions, notes, api_key, base_url, is_verified, validation_error, org_id, project_id)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING {COLS}""",
            new_model_id(), body.name.strip(), body.model_id.strip(), provider, body.dimensions,
            (body.notes or "").strip() or None, clean_key, clean_url, verified, val_err, ctx.org_id, ctx.project_id,
        )
        return {"model": row_to_model(row)}
    except UniqueViolationError as exc:
        raise HTTPException(status_code=409, detail="A model with this model ID is already registered in this project") from exc
    finally:
        await conn.close()


@router.put("/{model_id}")
@router.patch("/{model_id}")
async def update_model(model_id: str, body: ModelUpdate, ctx: ProjectContext = Depends(require_permission("models:write"))):
    conn = await get_connection()
    try:
        existing = await conn.fetchrow(f"SELECT {COLS} FROM embedding_models WHERE id = $1 AND org_id = $2 AND project_id = $3", model_id, ctx.org_id, ctx.project_id)
        if not existing:
            raise await _not_editable(conn, ctx, model_id)
        name = body.name.strip() if body.name is not None else existing["name"]
        mid = body.model_id.strip() if body.model_id is not None else existing["model_id"]
        provider = (body.provider if body.provider in PROVIDERS else "custom") if body.provider is not None else existing["provider"]
        dims = body.dimensions if body.dimensions is not None else existing["dimensions"]
        notes = ((body.notes or "").strip() or None) if body.notes is not None else existing["notes"]
        from core.credential_vault import encrypt_text
        api_key = encrypt_text(body.api_key.strip()) if (body.api_key and body.api_key.strip()) else existing["api_key"]
        base_url = ((body.base_url or "").strip() or None) if body.base_url is not None else existing["base_url"]
        verified = bool(body.is_verified) if body.is_verified is not None else bool(existing["is_verified"])
        val_err = None if verified else (existing["validation_error"] or "Not yet verified")
        row = await conn.fetchrow(
            f"""UPDATE embedding_models SET name=$2, model_id=$3, provider=$4, dimensions=$5, notes=$6,
               api_key=$7, base_url=$8, is_verified=$9, validation_error=$10 WHERE id=$1 RETURNING {COLS}""",
            model_id, name, mid, provider, dims, notes, api_key, base_url, verified, val_err,
        )
        return {"model": row_to_model(row)}
    except UniqueViolationError as exc:
        raise HTTPException(status_code=409, detail="Another model entry already uses this Model ID.") from exc
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to update model: {exc}") from exc
    finally:
        await conn.close()


@router.delete("/{model_id}")
async def delete_model(model_id: str, ctx: ProjectContext = Depends(require_permission("models:write"))):
    conn = await get_connection()
    try:
        deleted = await conn.fetchval("DELETE FROM embedding_models WHERE id = $1 AND org_id = $2 AND project_id = $3 RETURNING id", model_id, ctx.org_id, ctx.project_id)
        if not deleted:
            raise await _not_editable(conn, ctx, model_id)
        return {"deleted": deleted}
    finally:
        await conn.close()