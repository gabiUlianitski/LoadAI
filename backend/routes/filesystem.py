import json
import re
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
from core.auth import ProjectContext, require_permission
from services.storage_provider import StorageProvider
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


@router.api_route("/connector-preview/{connector_id}", methods=["GET", "POST"])
async def preview_connector_schema(
    connector_id: str,
    limit: int = Query(default=5, ge=1, le=20),
    file_name: Optional[str] = Query(default=None),
    payload: dict | None = Body(default=None),
    ctx: ProjectContext = Depends(require_permission("files:read")),
):
    import csv
    import json
    from engine.connectors import load_connector

    connector = await load_connector(connector_id, org_id=ctx.org_id, project_id=ctx.project_id)
    if not connector:
        raise HTTPException(status_code=404, detail="Connector not found")

    cfg = connector.get("config") or {}
    base_root = Path(__file__).resolve().parents[2]
    supported_exts = {".csv", ".tsv", ".json", ".jsonl", ".json5", ".ndjson", ".pdf", ".txt", ".md", ".log"}

    folder_str = (
        cfg.get("folder_path")
        or cfg.get("directory")
        or cfg.get("base_path")
        or cfg.get("dir")
        or cfg.get("folder")
        or ""
    )
    req_payload = payload or {}
    if isinstance(req_payload.get("limit"), int) and 1 <= req_payload["limit"] <= 100:
        limit = req_payload["limit"]
    offset = max(0, int(req_payload.get("offset") or 0))
    req_file = str(req_payload.get("file_name") or file_name or "").strip()
    pattern_str = (
        req_file
        or cfg.get("file_pattern")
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

    sp = StorageProvider(ctx)
    matched_files: list[Path] = []
    search_folder: Optional[Path] = None

    if folder_str:
        if sp.mode == "saas":
            cand_dir = sp.resolve_path(folder_str)
        else:
            cand_dir = Path(folder_str)
            if not cand_dir.exists() and not cand_dir.is_absolute():
                cand_dir = (base_root / cand_dir).resolve()
        if cand_dir.exists() and cand_dir.is_dir():
            search_folder = cand_dir
            glob_pat = pattern_str.strip() or "*"
            matched_files = sorted(
                f for f in cand_dir.glob(glob_pat)
                if f.is_file() and f.suffix.lower() in supported_exts
                and (sp.mode != "saas" or f.resolve().is_relative_to(sp.root))
            )

    if not matched_files and direct_file_str:
        if sp.mode == "saas":
            cand = sp.resolve_path(direct_file_str)
        else:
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
                and (sp.mode != "saas" or f.resolve().is_relative_to(sp.root))
            )
        elif cand.exists() and cand.is_file():
            sp.ensure_within_root(cand)
            search_folder = cand.parent
            matched_files = [cand]
        elif cand.parent.exists() and cand.parent.is_dir() and (sp.mode != "saas" or cand.parent.resolve().is_relative_to(sp.root)):
            search_folder = cand.parent
            glob_pat = cand.name if any(ch in cand.name for ch in "*?[]") else (pattern_str.strip() or "*")
            matched_files = sorted(
                f for f in cand.parent.glob(glob_pat)
                if f.is_file() and f.suffix.lower() in supported_exts
                and (sp.mode != "saas" or f.resolve().is_relative_to(sp.root))
            )

    if not matched_files:
        detail_loc = str(search_folder or folder_str or direct_file_str or "connector folder")
        raise HTTPException(status_code=404, detail=f"No matching sample files found in {detail_loc}")

    file_path = matched_files[0]
    if file_name:
        picked = next((f for f in matched_files if f.name == file_name), None)
        if picked:
            file_path = picked
    sp.ensure_within_root(file_path)

    suffix = file_path.suffix.lower()
    rows = []
    csv_stats = None
    if suffix in (".json", ".jsonl", ".json5", ".ndjson"):
        from workflow_components.vector.data_io import _load_structured_file_records
        eng = "ijson" if file_path.stat().st_size > 2 * 1024 * 1024 else "auto"
        rows = _load_structured_file_records(file_path, max_rec=limit, json_parser=eng)
    elif suffix in (".csv", ".tsv"):
        from engine.csv_reader import load_csv_file_records
        body = payload or {}
        if body.get("file_name"):
            file_name = str(body["file_name"]).strip()
        if body.get("limit"):
            limit = max(1, min(100, int(body["limit"])))
        ov = body.get("csv_options") if isinstance(body.get("csv_options"), dict) else {}
        use_ov = bool(ov.get("override_connector"))
        merged_csv = {
            "delimiter": ov.get("delimiter") if use_ov and ov.get("delimiter") is not None else ("	" if suffix == ".tsv" else cfg.get("delimiter", ",")),
            "has_header": ov.get("has_header") if use_ov and ov.get("has_header") is not None else cfg.get("has_header", True),
            "custom_headers": ov.get("custom_headers") if use_ov else cfg.get("custom_headers"),
            "quotechar": ov.get("quotechar") if use_ov else cfg.get("quotechar", '"'),
            "escapechar": ov.get("escapechar") if use_ov else cfg.get("escapechar"),
            "skip_rows": ov.get("skip_rows") if use_ov else cfg.get("skip_rows", 0),
            "skip_empty_lines": ov.get("skip_empty_lines") if use_ov else cfg.get("skip_empty_lines", True),
            "trim_whitespace": ov.get("trim_whitespace") if use_ov else cfg.get("trim_whitespace", False),
            "comment_char": ov.get("comment_char") if use_ov else cfg.get("comment_char", ""),
            "bad_line_mode": ov.get("bad_line_mode") if use_ov else cfg.get("bad_line_mode", "lenient"),
            "decimal_separator": ov.get("decimal_separator") if use_ov else cfg.get("decimal_separator", "."),
            "null_tokens": ov.get("null_tokens") if use_ov else cfg.get("null_tokens"),
        }
        eff_enc = str((ov.get("encoding") if use_ov and ov.get("encoding") else cfg.get("encoding")) or "utf-8-sig")
        rows, csv_stats = load_csv_file_records(file_path, encoding=eff_enc, max_rec=limit, csv_opts=merged_csv, collect_stats=True)
    elif suffix == ".pdf":
        from workflow_components.vector.data_io import _extract_pdf_records
        popts = req_payload.get("pdf_options") if isinstance(req_payload.get("pdf_options"), dict) else {}
        import asyncio
        all_pdf_rows = await asyncio.to_thread(
            _extract_pdf_records,
            file_path,
            pdf_mode=str(popts.get("pdf_mode") or cfg.get("pdf_mode") or "per_page"),
            page_range=str(popts.get("page_range") or "all"),
            skip_empty_pages=bool(popts.get("skip_empty_pages", True)),
            include_metadata=bool(popts.get("include_metadata", True)),
            strip_headers_footers=bool(popts.get("strip_headers_footers", True)),
            extract_sections=bool(popts.get("extract_sections", True)),
            skip_toc_pages=bool(popts.get("skip_toc_pages", False)),
            max_rec=offset + limit + 1,
        )
        has_more_pdf = len(all_pdf_rows) > (offset + limit)
        rows = all_pdf_rows[offset:offset + limit]
    elif suffix in (".txt", ".md", ".log"):
        from workflow_components.vector.data_io import _read_text_with_fallback
        from engine.text_reader import extract_text_records
        topts = req_payload.get("text_options") if isinstance(req_payload.get("text_options"), dict) else {}
        eff_enc = str(topts.get("encoding") or cfg.get("encoding") or "utf-8-sig")
        txt_content = _read_text_with_fallback(file_path, eff_enc)
        all_txt_rows = extract_text_records(txt_content, source_name=file_path.name, opts={**cfg, **topts}, max_rec=offset + limit + 1)
        has_more_pdf = len(all_txt_rows) > (offset + limit)
        rows = all_txt_rows[offset:offset + limit]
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
        "sample_rows": rows[:limit],
        "has_more": locals().get("has_more_pdf", False),
        "csv_stats": csv_stats,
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
    preview_mode: str = "sample",
    sample_rows: int = 50,
    payload: dict | None = Body(default=None),
    ctx: ProjectContext = Depends(require_permission("files:read")),
):
    from engine.connectors import load_connector
    from workflow_components.vector.data_io import _parse_json_with_engine, _strip_json_comments_and_trailing_commas

    body = payload or {}
    pasted_text = str(body.get("sample_json") or "").strip()
    if body.get("file_name"):
        file_name = str(body["file_name"]).strip()
    if body.get("json_parser"):
        json_parser = str(body["json_parser"]).strip()
    if "root_path" in body and body["root_path"] is not None:
        root_path = str(body["root_path"])
    if body.get("preview_mode"):
        preview_mode = str(body["preview_mode"]).strip().lower()
    if body.get("sample_rows"):
        sample_rows = max(5, min(5000, int(body["sample_rows"])))

    available_files: list[str] = []
    conn = await load_connector(connector_id, org_id=ctx.org_id, project_id=ctx.project_id)
    if not conn and not pasted_text:
        raise HTTPException(status_code=404, detail="Connector not found")

    sp = StorageProvider(ctx)
    cc = (conn or {}).get("config") or {}
    folder_str = str(cc.get("directory") or "").strip()
    direct_str = str(cc.get("file_path") or "").strip()
    target: Path | None = None

    resolved_direct = sp.resolve_path(direct_str) if (direct_str and sp.mode == "saas") else (Path(direct_str) if direct_str else None)
    resolved_folder = sp.resolve_path(folder_str) if (folder_str and sp.mode == "saas") else (Path(folder_str) if folder_str else None)

    if resolved_direct and resolved_direct.is_file():
        target = resolved_direct
        available_files = [target.name]
    elif resolved_folder and resolved_folder.is_dir():
        folder = resolved_folder
        all_json = sorted(f for f in folder.iterdir() if f.is_file() and f.suffix.lower() in (".json", ".jsonl", ".json5", ".ndjson"))
        available_files = [f.name for f in all_json]
        if not pasted_text:
            if not file_name:
                raise HTTPException(status_code=400, detail="Enter a File Name, Glob Mask (e.g. *.json), or Regex (re:...) first.")
            if file_name and not any(ch in file_name for ch in "*?[]") and not file_name.startswith("re:"):
                cand = (folder / file_name).resolve()
                if sp.mode == "saas" and not cand.is_relative_to(sp.root):
                    raise HTTPException(status_code=403, detail="Cross-tenant path traversal blocked")
                if cand.is_file():
                    target = cand
            if target is None:
                if file_name.startswith("re:"):
                    rx = re.compile(file_name[3:], re.IGNORECASE)
                    matches = [f for f in all_json if rx.search(f.name)]
                else:
                    glob_pat = file_name if (file_name and any(ch in file_name for ch in "*?[]")) else "*"
                    matches = sorted(
                        f for f in folder.glob(glob_pat)
                        if f.is_file() and f.suffix.lower() in (".json", ".jsonl", ".json5", ".ndjson")
                        and (sp.mode != "saas" or f.resolve().is_relative_to(sp.root))
                    )
                if matches:
                    target = matches[0]
                    available_files = [f.name for f in matches]

    sampled_preview = False
    file_size_bytes = 0
    if pasted_text:
        raw_txt = pasted_text
        resolved_name = "Pasted Sample JSON"
        file_size_bytes = len(pasted_text.encode("utf-8"))
    else:
        if target is None or not target.is_file():
            raise HTTPException(status_code=404, detail="No matching JSON sample file found in connector folder")
        enc = str(cc.get("encoding") or "utf-8-sig")
        resolved_name = target.name
        file_size_bytes = target.stat().st_size
        if preview_mode != "full" and file_size_bytes > 512 * 1024:
            sampled_preview = True
            streamed_items = []
            try:
                from workflow_components.vector.data_io import _stream_json_file_with_ijson
                streamed_items = _stream_json_file_with_ijson(target, root_path=root_path, max_rec=sample_rows)
            except Exception:
                streamed_items = []
            if streamed_items:
                raw_txt = json.dumps(streamed_items, default=str)
            else:
                with target.open("r", encoding=enc, errors="replace") as ft:
                    raw_txt = ft.read(512 * 1024)
        else:
            raw_txt = target.read_text(encoding=enc).strip()

    cleaned = _strip_json_comments_and_trailing_commas(raw_txt)
    raw_sample: Any = None
    try:
        raw_sample = json.loads(cleaned)
    except Exception:
        try:
            import pyjson5  # type: ignore
            raw_sample = pyjson5.loads(raw_txt)
        except Exception:
            try:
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
            except Exception as e2:
                raise HTTPException(status_code=400, detail=f"Invalid JSON / JSON5 sample: {e2}")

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
        "sampled": sampled_preview,
        "file_size_mb": round(file_size_bytes / (1024 * 1024), 2),
    }





@router.get("/connector-files/{connector_id}")
async def list_connector_directory_files(
    connector_id: str,
    ctx: ProjectContext = Depends(require_permission("files:read")),
):
    from engine.connectors import load_connector
    conn = await load_connector(connector_id, org_id=ctx.org_id, project_id=ctx.project_id)
    if not conn:
        raise HTTPException(status_code=404, detail="Connector not found")
    sp = StorageProvider(ctx)
    cc = conn.get("config") or {}
    folder_str = str(cc.get("directory") or cc.get("folder_path") or cc.get("base_path") or cc.get("dir") or "").strip()
    direct_str = str(cc.get("file_path") or cc.get("path") or "").strip()
    target_dir = None
    if folder_str:
        cand_dir = sp.resolve_path(folder_str) if sp.mode == "saas" else Path(folder_str)
        if cand_dir.is_dir():
            target_dir = cand_dir
    elif direct_str:
        p_direct = sp.resolve_path(direct_str) if sp.mode == "saas" else Path(direct_str)
        if p_direct.is_dir():
            target_dir = p_direct
        elif p_direct.parent.is_dir() and (sp.mode != "saas" or p_direct.parent.resolve().is_relative_to(sp.root)):
            target_dir = p_direct.parent
    if not target_dir or not target_dir.is_dir():
        return {"files": []}
    files = sorted(f.name for f in target_dir.iterdir() if f.is_file() and not f.name.startswith("."))
    return {"files": files}


@router.get("/locate-sample")
async def locate_sample_directory(
    file_name: str,
    file_size: int = -1,
    ctx: ProjectContext = Depends(require_permission("files:read")),
):
    sp = StorageProvider(ctx)
    target_name = Path(file_name).name
    if not target_name:
        return {"directory": ""}
    if sp.mode == "saas":
        roots: list[Path] = [sp.root]
    else:
        roots = []
        for base in [Path.cwd(), Path.cwd().parent, Path(r"C:\python\LoadAI")]:
            for sub in ("Samples", "samples", "data", "uploads"):
                cand = (base / sub).resolve()
                if cand.is_dir() and cand not in roots:
                    roots.append(cand)
    matches: list[Path] = []
    for r in roots:
        try:
            for p in r.rglob(target_name):
                if p.is_file() and (file_size < 0 or p.stat().st_size == file_size):
                    matches.append(p.parent)
                    if len(matches) >= 5:
                        break
        except Exception:
            continue
        if matches:
            break
    if sp.mode == "saas":
        rel_matches = ["" if m == sp.root else m.relative_to(sp.root).as_posix() for m in matches]
        return {"directory": rel_matches[0] if rel_matches else "", "candidates": rel_matches}
    return {"directory": str(matches[0]) if matches else "", "candidates": [str(m) for m in matches]}
