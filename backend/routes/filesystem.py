import json
import sys
from pathlib import Path as _Path
_BACKEND_DIR = str(_Path(__file__).resolve().parents[1])
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)
from typing import Any
import os
import string
from pathlib import Path
from typing import Optional

from fastapi import Body, APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from auth import ProjectContext, require_permission
from storage_provider import StorageProvider
from pydantic import BaseModel

router = APIRouter()


class MkdirRequest(BaseModel):
    parent_path: str
    folder_name: str


def _list_roots():
    if os.name == "nt":
        roots = []
        for letter in string.ascii_uppercase:
            drive = f"{letter}:\\"
            if os.path.exists(drive):
                roots.append({"name": drive, "path": drive})
        return roots
    return [{"name": "/", "path": "/"}]


@router.get("/browse")
async def browse_folders(
    path: Optional[str] = Query(default=None),
    ctx: ProjectContext = Depends(require_permission("files:read")),
):
    sp = StorageProvider(ctx)
    clean_path = (path or "").strip()

    if sp.mode == "self_hosted":
        if not clean_path:
            return {
                "current_path": "",
                "parent_path": None,
                "folders": _list_roots(),
            }
        target = Path(clean_path).expanduser().resolve()
    else:
        target = sp.resolve_path(clean_path or None)

    if not target.exists() or not target.is_dir():
        raise HTTPException(status_code=404, detail=f"Folder not found: {path}")

    folders = []
    try:
        for entry in sorted(target.iterdir(), key=lambda e: e.name.lower()):
            if entry.is_dir() and not entry.name.startswith("."):
                entry_path = (
                    str(entry)
                    if sp.mode == "self_hosted"
                    else entry.relative_to(sp.root).as_posix()
                )
                folders.append({"name": entry.name, "path": entry_path})
    except PermissionError:
        raise HTTPException(status_code=403, detail="Permission denied for this folder")

    if sp.mode == "self_hosted":
        current_path = str(target)
        parent = str(target.parent) if target.parent != target else ""
    else:
        current_path = "" if target == sp.root else target.relative_to(sp.root).as_posix()
        parent = (
            None
            if target == sp.root
            else ("" if target.parent == sp.root else target.parent.relative_to(sp.root).as_posix())
        )

    files = []
    try:
        for entry in sorted(target.iterdir(), key=lambda e: e.name.lower()):
            if entry.is_file() and not entry.name.startswith("."):
                f_path = (
                    str(entry)
                    if sp.mode == "self_hosted"
                    else entry.relative_to(sp.root).as_posix()
                )
                files.append({"name": entry.name, "path": f_path, "size": entry.stat().st_size})
    except PermissionError:
        pass

    return {
        "current_path": current_path,
        "parent_path": parent,
        "folders": folders,
        "files": files,
    }


MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_BYTES", str(25 * 1024 * 1024)))
ALLOWED_UPLOAD_EXTS = {".pdf", ".csv", ".json", ".jsonl", ".txt", ".md", ".tsv", ".parquet"}


@router.post("/upload")
async def upload_project_file(
    file: UploadFile = File(...),
    folder: str = Form(default=""),
    ctx: ProjectContext = Depends(require_permission("files:write")),
):
    sp = StorageProvider(ctx)
    clean_folder = (folder or "").strip()
    if sp.mode == "self_hosted":
        if not clean_folder:
            raise HTTPException(status_code=400, detail="Target folder is required in self-hosted mode")
        dest_dir = Path(clean_folder).expanduser().resolve()
    else:
        dest_dir = sp.resolve_path(clean_folder or None)

    dest_dir.mkdir(parents=True, exist_ok=True)
    raw_name = Path(file.filename or "upload.txt").name
    safe_name = "".join(c if (c.isalnum() or c in "._- ") else "_" for c in raw_name).strip() or "upload.txt"
    ext = Path(safe_name).suffix.lower()
    if ext not in ALLOWED_UPLOAD_EXTS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported file type '{ext}'. Allowed: {', '.join(sorted(ALLOWED_UPLOAD_EXTS))}",
        )

    dest_file = (dest_dir / safe_name).resolve()
    if sp.mode != "self_hosted" and sp.root not in dest_file.parents:
        raise HTTPException(status_code=403, detail="Invalid upload path")

    total = 0
    try:
        with dest_file.open("wb") as out:
            while True:
                chunk = await file.read(1024 * 256)
                if not chunk:
                    break
                total += len(chunk)
                if total > MAX_UPLOAD_BYTES:
                    out.close()
                    dest_file.unlink(missing_ok=True)
                    raise HTTPException(
                        status_code=413,
                        detail=f"File exceeds maximum upload limit ({MAX_UPLOAD_BYTES // (1024 * 1024)} MB).",
                    )
                out.write(chunk)
    finally:
        await file.close()

    rel_or_abs = str(dest_file) if sp.mode == "self_hosted" else dest_file.relative_to(sp.root).as_posix()
    return {"name": safe_name, "path": rel_or_abs, "size": total}


@router.post("/mkdir")
async def create_folder(
    body: MkdirRequest,
    ctx: ProjectContext = Depends(require_permission("files:write")),
):
    sp = StorageProvider(ctx)
    clean_parent = (body.parent_path or "").strip()

    if sp.mode == "self_hosted":
        parent = Path(clean_parent).expanduser().resolve()
    else:
        parent = sp.resolve_path(clean_parent or None)

    if not parent.exists() or not parent.is_dir():
        raise HTTPException(status_code=404, detail="Parent folder does not exist")
    clean_name = body.folder_name.strip().replace("/", "_").replace(chr(92), "_")
    if not clean_name or clean_name in (".", ".."):
        raise HTTPException(status_code=400, detail="Folder name is required")
    new_dir = parent / clean_name
    new_dir.mkdir(parents=True, exist_ok=True)
    out_path = str(new_dir) if sp.mode == "self_hosted" else new_dir.relative_to(sp.root).as_posix()
    return {"name": new_dir.name, "path": out_path}


@router.get("/connector-preview/{connector_id}")
async def preview_connector_schema(
    connector_id: str,
    limit: int = Query(default=5, ge=1, le=20),
    file_name: Optional[str] = Query(default=None),
    ctx: ProjectContext = Depends(require_permission("files:read")),
):
    import csv
    import json
    from vector_pipeline.connectors import load_connector

    connector = await load_connector(connector_id, org_id=ctx.org_id, project_id=ctx.project_id)
    if not connector:
        raise HTTPException(status_code=404, detail="Connector not found")

    cfg = connector.get("config") or {}
    base_root = Path(__file__).resolve().parents[2]
    supported_exts = {".csv", ".json", ".jsonl", ".pdf"}

    folder_str = (
        cfg.get("folder_path")
        or cfg.get("directory")
        or cfg.get("base_path")
        or cfg.get("dir")
        or cfg.get("folder")
        or ""
    )
    pattern_str = (
        cfg.get("file_pattern")
        or cfg.get("pattern")
        or cfg.get("glob")
        or cfg.get("filename")
        or ""
    )
    direct_file_str = (
        cfg.get("file_path")
        or cfg.get("path")
        or cfg.get("file")
        or cfg.get("location")
        or cfg.get("source_path")
        or cfg.get("uri")
        or next((str(v) for v in cfg.values() if isinstance(v, str) and v.lower().endswith(tuple(supported_exts))), "")
    )

    matched_files: list[Path] = []
    search_folder: Optional[Path] = None

    if folder_str:
        cand_dir = Path(folder_str)
        if not cand_dir.exists() and not cand_dir.is_absolute():
            cand_dir = (base_root / cand_dir).resolve()
        if cand_dir.exists() and cand_dir.is_dir():
            search_folder = cand_dir
            glob_pat = pattern_str.strip() or "*"
            matched_files = sorted(
                f for f in cand_dir.glob(glob_pat)
                if f.is_file() and f.suffix.lower() in supported_exts
            )

    if not matched_files and direct_file_str:
        cand = Path(direct_file_str)
        if not cand.exists() and not cand.is_absolute():
            found = next(
                (f for f in base_root.rglob(cand.name) if ".venv" not in f.parts and "node_modules" not in f.parts),
                None,
            )
            if found:
                cand = found
        if cand.is_dir():
            search_folder = cand
            glob_pat = pattern_str.strip() or "*"
            matched_files = sorted(
                f for f in cand.glob(glob_pat)
                if f.is_file() and f.suffix.lower() in supported_exts
            )
        elif cand.exists() and cand.is_file():
            search_folder = cand.parent
            matched_files = [cand]
        elif cand.parent.exists() and cand.parent.is_dir():
            search_folder = cand.parent
            glob_pat = cand.name if any(ch in cand.name for ch in "*?[]") else (pattern_str.strip() or "*")
            matched_files = sorted(
                f for f in cand.parent.glob(glob_pat)
                if f.is_file() and f.suffix.lower() in supported_exts
            )

    if not matched_files:
        detail_loc = str(search_folder or folder_str or direct_file_str or "connector folder")
        raise HTTPException(status_code=404, detail=f"No matching sample files found in {detail_loc}")

    file_path = matched_files[0]
    if file_name:
        picked = next((f for f in matched_files if f.name == file_name), None)
        if picked:
            file_path = picked

    suffix = file_path.suffix.lower()
    rows = []
    if suffix == ".jsonl":
        with open(file_path, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line:
                    rows.append(json.loads(line))
                if len(rows) >= limit:
                    break
    elif suffix == ".json":
        raw_txt = file_path.read_text(encoding="utf-8").strip()
        try:
            payload = json.loads(raw_txt)
            if isinstance(payload, dict):
                payload = payload.get("data") or payload.get("rows") or payload.get("items") or []
            rows = list(payload)[:limit]
        except json.JSONDecodeError:
            for line in raw_txt.splitlines():
                line = line.strip()
                if line:
                    rows.append(json.loads(line))
                if len(rows) >= limit:
                    break
    elif suffix == ".csv":
        with open(file_path, "r", encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                rows.append(dict(row))
                if len(rows) >= limit:
                    break
    elif suffix == ".pdf":
        from pypdf import PdfReader
        reader = PdfReader(str(file_path))
        for pno, page in enumerate(reader.pages, 1):
            txt = " ".join((page.extract_text() or "").split())
            for s in range(0, len(txt), 450):
                ch = txt[s:s + 520].strip()
                if len(ch) > 25:
                    rows.append({"text": ch, "page": pno})
                if len(rows) >= limit:
                    break
            if len(rows) >= limit:
                break
    else:
        raise HTTPException(status_code=400, detail=f"Unsupported file format: {suffix}")

    columns = []
    seen = set()
    for r in rows:
        if isinstance(r, dict):
            for k in r.keys():
                if k not in seen:
                    seen.add(k)
                    sample_val = str(r.get(k, "")).strip().replace("\n", " ")
                    if len(sample_val) > 65:
                        sample_val = sample_val[:62] + "..."
                    columns.append({"name": k, "sample": sample_val})

    return {
        "connector_name": connector.get("name"),
        "folder_path": str(search_folder) if search_folder else str(file_path.parent),
        "matched_files": [f.name for f in matched_files],
        "file_name": file_path.name,
        "columns": columns,
        "rows": rows,
    }


def _discover_json_candidates(obj: Any, prefix: str = "", out: list | None = None) -> list:
    if out is None:
        out = []
    if isinstance(obj, list):
        label = prefix or "$ (Root Array)"
        sample_keys = list(obj[0].keys())[:4] if obj and isinstance(obj[0], dict) else []
        out.append({"path": prefix, "label": label, "count": len(obj), "kind": "array", "keys": sample_keys})
        if obj and isinstance(obj[0], (dict, list)):
            _discover_json_candidates(obj[0], prefix, out)
    elif isinstance(obj, dict):
        if not prefix:
            out.append({"path": "", "label": "$ (Root Object)", "count": 1, "kind": "object", "keys": list(obj.keys())[:5]})
        for k, v in obj.items():
            child_path = f"{prefix}.{k}" if prefix else str(k)
            if isinstance(v, list):
                sample_keys = list(v[0].keys())[:4] if v and isinstance(v[0], dict) else []
                out.append({"path": child_path, "label": child_path, "count": len(v), "kind": "array", "keys": sample_keys})
                if v and isinstance(v[0], (dict, list)):
                    _discover_json_candidates(v[0], child_path, out)
            elif isinstance(v, dict):
                out.append({"path": child_path, "label": child_path, "count": 1, "kind": "object", "keys": list(v.keys())[:4]})
                _discover_json_candidates(v, child_path, out)
    return out


@router.api_route("/json-structure/{connector_id}", methods=["GET", "POST"])
async def inspect_json_structure(
    connector_id: str,
    file_name: str = "",
    json_parser: str = "auto",
    root_path: str = "",
    limit: int = 10,
    payload: dict | None = Body(default=None),
    ctx: ProjectContext = Depends(require_permission("files:read")),
):
    from vector_pipeline.connectors import load_connector
    from workflow_components.vector.data_io import _parse_json_with_engine, _strip_json_comments_and_trailing_commas

    body = payload or {}
    pasted_text = str(body.get("sample_json") or "").strip()
    if body.get("file_name"):
        file_name = str(body["file_name"]).strip()
    if body.get("json_parser"):
        json_parser = str(body["json_parser"]).strip()
    if "root_path" in body and body["root_path"] is not None:
        root_path = str(body["root_path"])

    available_files: list[str] = []
    conn = await load_connector(connector_id, org_id=ctx.org_id, project_id=ctx.project_id)
    if not conn and not pasted_text:
        raise HTTPException(status_code=404, detail="Connector not found")

    cc = (conn or {}).get("config") or {}
    folder_str = str(cc.get("directory") or "").strip()
    direct_str = str(cc.get("file_path") or "").strip()
    target: Path | None = None

    if direct_str and Path(direct_str).is_file():
        target = Path(direct_str)
        available_files = [target.name]
    elif folder_str and Path(folder_str).is_dir():
        folder = Path(folder_str)
        all_json = sorted(f for f in folder.iterdir() if f.is_file() and f.suffix.lower() in (".json", ".jsonl", ".json5", ".ndjson"))
        available_files = [f.name for f in all_json]
        if not pasted_text:
            if file_name and not any(ch in file_name for ch in "*?[]") and not file_name.startswith("re:"):
                cand = folder / file_name
                if cand.is_file():
                    target = cand
            if target is None:
                glob_pat = file_name if (file_name and any(ch in file_name for ch in "*?[]")) else "*"
                matches = sorted(f for f in folder.glob(glob_pat) if f.is_file() and f.suffix.lower() in (".json", ".jsonl", ".json5", ".ndjson"))
                if matches:
                    target = matches[0]

    if pasted_text:
        raw_txt = pasted_text
        resolved_name = "Pasted Sample JSON"
    else:
        if target is None or not target.is_file():
            raise HTTPException(status_code=404, detail="No matching JSON sample file found in connector folder")
        enc = str(cc.get("encoding") or "utf-8-sig")
        raw_txt = target.read_text(encoding=enc).strip()
        resolved_name = target.name

    cleaned = _strip_json_comments_and_trailing_commas(raw_txt)
    raw_sample: Any = None
    try:
        raw_sample = json.loads(cleaned)
    except Exception:
        dec = json.JSONDecoder()
        idx_pos, n, objs = 0, len(cleaned), []
        while idx_pos < n:
            while idx_pos < n and cleaned[idx_pos] in " \t\r\n,":
                idx_pos += 1
            if idx_pos >= n:
                break
            obj, idx_pos = dec.raw_decode(cleaned, idx_pos)
            objs.append(obj)
            if len(objs) >= 5:
                break
        raw_sample = objs if len(objs) != 1 else objs[0]

    candidates = _discover_json_candidates(raw_sample)
    try:
        records = _parse_json_with_engine(raw_txt, json_parser, root_path)[:limit]
    except Exception as parse_err:
        raise HTTPException(status_code=400, detail=f"Parser / query error: {parse_err}")
    return {
        "file_name": resolved_name,
        "available_files": available_files,
        "raw_sample": raw_sample,
        "candidates": candidates,
        "records": records,
    }



