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
async def preview_connector_schema(connector_id: str, limit: int = Query(default=5, ge=1, le=20)):
    import csv
    import json
    from vector_pipeline.connectors import load_connector

    connector = await load_connector(connector_id)
    if not connector:
        raise HTTPException(status_code=404, detail="Connector not found")

    cfg = connector.get("config") or {}
    file_path_str = (
        cfg.get("file_path")
        or cfg.get("path")
        or cfg.get("file")
        or cfg.get("location")
        or cfg.get("source_path")
        or cfg.get("uri")
        or (str(Path(cfg["directory"]) / (cfg.get("filename") or cfg.get("file_pattern"))) if cfg.get("directory") and (cfg.get("filename") or cfg.get("file_pattern")) else "")
        or next((str(v) for k, v in cfg.items() if isinstance(v, str) and v.lower().endswith((".csv", ".json", ".jsonl", ".pdf"))), "")
    )
    if not file_path_str:
        raise HTTPException(status_code=400, detail="Connector has no file path configured")

    file_path = Path(file_path_str)
    if not file_path.exists() and not file_path.is_absolute():
        base_root = Path(__file__).resolve().parents[2]
        found = next((p for p in base_root.rglob(file_path.name) if ".venv" not in p.parts and "node_modules" not in p.parts), None)
        if found:
            file_path = found
    if not file_path.exists():
        raise HTTPException(status_code=404, detail=f"File not found: {file_path}")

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
        "file_name": file_path.name,
        "columns": columns,
        "rows": rows,
    }
