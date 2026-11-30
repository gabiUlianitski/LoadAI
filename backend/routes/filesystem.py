import os
import string
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, HTTPException, Query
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
async def browse_folders(path: Optional[str] = Query(default=None)):
    if not path or not path.strip():
        return {
            "current_path": "",
            "parent_path": None,
            "folders": _list_roots(),
        }

    target = Path(path).expanduser().resolve()
    if not target.exists() or not target.is_dir():
        raise HTTPException(status_code=404, detail=f"Folder not found: {path}")

    folders = []
    try:
        for entry in sorted(target.iterdir(), key=lambda e: e.name.lower()):
            if entry.is_dir() and not entry.name.startswith("."):
                folders.append({"name": entry.name, "path": str(entry)})
    except PermissionError:
        raise HTTPException(status_code=403, detail="Permission denied for this folder")

    parent = str(target.parent) if target.parent != target else ""
    return {
        "current_path": str(target),
        "parent_path": parent,
        "folders": folders,
    }


@router.post("/mkdir")
async def create_folder(body: MkdirRequest):
    parent = Path(body.parent_path).expanduser().resolve()
    if not parent.exists() or not parent.is_dir():
        raise HTTPException(status_code=404, detail="Parent folder does not exist")
    clean_name = body.folder_name.strip().replace("/", "_").replace("\\", "_")
    if not clean_name:
        raise HTTPException(status_code=400, detail="Folder name is required")
    new_dir = parent / clean_name
    new_dir.mkdir(parents=True, exist_ok=True)
    return {"name": new_dir.name, "path": str(new_dir)}


@router.get("/connector-preview/{connector_id}")
async def preview_connector_schema(
    connector_id: str,
    limit: int = Query(default=5, ge=1, le=20),
    file_name: Optional[str] = Query(default=None),
):
    import csv
    import json
    from vector_pipeline.connectors import load_connector

    connector = await load_connector(connector_id)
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
