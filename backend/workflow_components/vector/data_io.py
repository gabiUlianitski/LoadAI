import asyncio, csv, json
from pathlib import Path
from typing import Any, Dict, List
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component
from .common import connector_summary, positive_int
from .document_embedder import _extract_file_records, _extract_rdb_records, _resolve_file


def _load_structured_file_records(fpath: Path, max_rec: int | None = None) -> List[Dict[str, Any]]:
    files = sorted([f for f in fpath.rglob("*") if f.is_file()]) if fpath.is_dir() else ([fpath] if fpath.exists() else [])
    out: List[Dict[str, Any]] = []
    for f in files:
        ext = f.suffix.lower()
        if ext == ".json":
            text = f.read_text(encoding="utf-8").strip()
            try:
                raw = json.loads(text)
                if isinstance(raw, list):
                    out.extend([r if isinstance(r, dict) else {"value": r} for r in raw])
                elif isinstance(raw, dict):
                    items = raw.get("records") or raw.get("items") or raw.get("data")
                    if isinstance(items, list):
                        out.extend([r if isinstance(r, dict) else {"value": r} for r in items])
                    else:
                        out.append(raw)
            except json.JSONDecodeError:
                for line in text.splitlines():
                    line = line.strip()
                    if not line:
                        continue
                    obj = json.loads(line)
                    out.append(obj if isinstance(obj, dict) else {"value": obj})
        elif ext == ".jsonl":
            for line in f.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if not line:
                    continue
                obj = json.loads(line)
                out.append(obj if isinstance(obj, dict) else {"value": obj})
        elif ext == ".csv":
            with f.open("r", encoding="utf-8-sig", newline="") as cf:
                for row in csv.DictReader(cf):
                    out.append(dict(row))
        else:
            out.extend(_extract_file_records(f, "", max_rec))
        if max_rec and len(out) >= max_rec:
            return out[:max_rec]
    return out

def _extract_upstream_rows(inputs: Dict[str, Any]) -> List[Dict[str, Any]]:
    raw = inputs or {}
    if isinstance(raw, dict):
        items = raw.get("records") or raw.get("rows") or raw.get("items") or raw.get("data")
        if isinstance(items, dict):
            items = items.get("records") or items.get("rows") or items.get("items") or items.get("data")
        if isinstance(items, list):
            return [r if isinstance(r, dict) else {"value": r} for r in items]
    return []

@register_component
class RelationalDBSourceComponent(BaseComponent):
    component_type = "rdb-source"
    category = "vector"
    name = "Relational DB Source"
    description = "Query rows from a PostgreSQL or relational DB connector"
    icon = "🗄️"
    config_tabs = [{"id": "basic", "label": "Source"}]
    config_fields = [
        ConfigField(name="connector_id", label="Relational DB Connector", type=FieldType.CONNECTOR, connector_categories=["rdb"], required=True, tab="basic"),
        ConfigField(name="table_or_query", label="Table Name or SELECT Query", type=FieldType.TEXT, default="", tab="basic"),
        ConfigField(name="max_records", label="Max Rows (0 = all)", type=FieldType.NUMBER, default=0, tab="basic"),
    ]
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        from vector_pipeline.connectors import load_connector
        connector = await load_connector(config.get("connector_id"))
        if not connector:
            return ExecutionResult(success=False, error="Relational DB connector not found")
        max_rec = positive_int(config.get("max_records"), 0) or None
        try:
            records = await _extract_rdb_records(connector, str(config.get("table_or_query") or ""), "", max_rec)
        except Exception as exc:
            return ExecutionResult(success=False, error=f"{exc.__class__.__name__}: {exc}")
        return ExecutionResult(success=True, data={"records": records, "records_read": len(records), **connector_summary(connector), "sample": records[:3]}, logs=[f"Read {len(records)} rows from '{connector['name']}'"])

@register_component
class RelationalDBTargetComponent(BaseComponent):
    component_type = "rdb-target"
    category = "vector"
    name = "Relational DB Target"
    description = "Insert upstream rows into a PostgreSQL / relational DB table"
    icon = "💾"
    config_tabs = [{"id": "basic", "label": "Target"}]
    config_fields = [
        ConfigField(name="connector_id", label="Relational DB Connector", type=FieldType.CONNECTOR, connector_categories=["rdb"], required=True, tab="basic"),
        ConfigField(name="table_name", label="Target Table Name", type=FieldType.TEXT, required=True, default="", tab="basic"),
    ]
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        from vector_pipeline.connectors import load_connector
        from vector_pipeline.io import quote_ident
        from vector_pipeline.pgconn import close_connection, pg_connect
        connector = await load_connector(config.get("connector_id"))
        if not connector:
            return ExecutionResult(success=False, error="Relational DB connector not found")
        rows = _extract_upstream_rows(inputs)
        if not rows:
            return ExecutionResult(success=False, error="No upstream rows received to write")
        tbl = str(config.get("table_name") or connector["config"].get("table") or "").strip()
        if not tbl:
            return ExecutionResult(success=False, error="Specify a Target Table Name")
        cols = [k for k in rows[0].keys() if not isinstance(rows[0][k], (list, dict, bytes, memoryview))]
        col_sql = ", ".join(quote_ident(c) for c in cols)
        val_sql = ", ".join(f"${i+1}" for i in range(len(cols)))
        sql = f"INSERT INTO {quote_ident(tbl)} ({col_sql}) VALUES ({val_sql})"
        conn = await pg_connect(connector)
        try:
            await conn.executemany(sql, [[r.get(c) for c in cols] for r in rows])
        finally:
            await close_connection(conn)
        return ExecutionResult(success=True, data={"rows_written": len(rows), "table": tbl, **connector_summary(connector)}, logs=[f"Inserted {len(rows)} rows into '{tbl}'"])

@register_component
class FileSourceComponent(BaseComponent):
    component_type = "file-source"
    category = "vector"
    name = "File / Storage Source"
    description = "Read records from a PDF, CSV, JSON, or TXT file/storage connector"
    icon = "📂"
    config_tabs = [{"id": "basic", "label": "Source"}]
    config_fields = [
        ConfigField(name="connector_id", label="File / Storage Connector", type=FieldType.CONNECTOR, connector_categories=["file", "storage"], required=True, tab="basic"),
        ConfigField(name="max_records", label="Max Records (0 = all)", type=FieldType.NUMBER, default=0, tab="basic"),
    ]
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        from vector_pipeline.connectors import load_connector
        connector = await load_connector(config.get("connector_id"))
        if not connector:
            return ExecutionResult(success=False, error="File connector not found")
        fpath = _resolve_file(connector["config"])
        if not fpath or not fpath.exists():
            return ExecutionResult(success=False, error=f"File for '{connector['name']}' not found")
        verbose = str(config.get("log_level") or "normal").lower() == "verbose"
        max_rec = positive_int(config.get("max_records"), 0) or None
        records = await asyncio.to_thread(_load_structured_file_records, fpath, max_rec)
        logs = [f"Loaded {len(records)} records from '{fpath.name}'"]
        if verbose:
            logs.insert(0, f"[DEBUG] Connector '{connector['name']}' resolved path: {fpath}")
            if records and isinstance(records[0], dict):
                logs.append(f"[DEBUG] First record keys: {list(records[0].keys())}")
                logs.append(f"[DEBUG] Sample record: {records[0]}")
        return ExecutionResult(success=True, data={"records": records, "records_read": len(records), **connector_summary(connector), "sample": records[:3]}, logs=logs)

def _sanitize_filename_part(val: Any) -> str:
    s = str(val if val is not None else "unknown").strip()
    for ch in '<>:"/\\|?*':
        s = s.replace(ch, "_")
    return s or "unknown"


def _lookup_template_token(token: str, flow_vars: Dict[str, Any], row: Dict[str, Any] | None) -> Any:
    parts = [p for p in token.strip().split(".") if p]
    if not parts:
        return None
    if parts[0] in flow_vars:
        cur = flow_vars[parts[0]]
        if isinstance(cur, str):
            try:
                cur = json.loads(cur)
            except Exception:
                pass
        for p in parts[1:]:
            if isinstance(cur, dict) and p in cur:
                cur = cur[p]
            else:
                return None
        return cur
    if isinstance(row, dict):
        cur = row
        for p in parts:
            if isinstance(cur, dict) and p in cur:
                cur = cur[p]
            else:
                cur = None
                break
        if cur is not None:
            return cur
    return None


def _render_dynamic_filename(template: str, flow_vars: Dict[str, Any], row: Dict[str, Any] | None) -> str:
    import re
    def repl(match: re.Match) -> str:
        val = _lookup_template_token(match.group(1), flow_vars, row)
        return _sanitize_filename_part(val) if val is not None else match.group(0)
    return re.sub(r"\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}", repl, template.strip()) or "output.jsonl"


def _write_rows_to_file(out_path: Path, rows: List[Dict[str, Any]], write_mode: str = "overwrite") -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    suffix = out_path.suffix.lower()
    append = write_mode == "append" and out_path.exists()
    if suffix == ".csv":
        keys = list(rows[0].keys())
        with open(out_path, "a" if append else "w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=keys, extrasaction="ignore")
            if not append:
                w.writeheader()
            w.writerows(rows)
    elif suffix == ".json":
        existing = json.loads(out_path.read_text(encoding="utf-8")) if append else []
        if not isinstance(existing, list):
            existing = []
        out_path.write_text(json.dumps(existing + rows, ensure_ascii=False, indent=2), encoding="utf-8")
    else:
        with open(out_path, "a" if append else "w", encoding="utf-8") as f:
            f.write("\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n")


@register_component
class FileTargetComponent(BaseComponent):
    component_type = "file-target"
    category = "vector"
    name = "File / Storage Target"
    description = "Write upstream records to JSON, JSONL, or CSV files (supports dynamic {{variable}} filenames)"
    icon = "??"
    config_tabs = [{"id": "basic", "label": "Target"}]
    config_fields = [
        ConfigField(name="connector_id", label="File / Storage Connector", type=FieldType.CONNECTOR, connector_categories=["file", "storage"], required=True, tab="basic"),
        ConfigField(name="filename", label="Output Filename (supports {{var}} / {{item.id}})", type=FieldType.TEXT, default="output.jsonl", placeholder="e.g. user_{{item.id}}.json", tab="basic"),
        ConfigField(name="split_by", label="Split Into Separate Files By Field / Variable (optional)", type=FieldType.TEXT, default="", placeholder="e.g. id or category", tab="basic"),
        ConfigField(name="write_mode", label="Write Mode", type=FieldType.SELECT, options=["overwrite", "append"], default="overwrite", tab="basic"),
    ]
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        from vector_pipeline.connectors import load_connector
        connector = await load_connector(config.get("connector_id"))
        if not connector:
            return ExecutionResult(success=False, error="Target file connector not found")
        rows = _extract_upstream_rows(inputs)
        if not rows:
            in_keys = list(inputs.keys()) if isinstance(inputs, dict) else [type(inputs).__name__]
            return ExecutionResult(success=False, error=f"No upstream records received to write (input keys: {in_keys})")
        cfg = connector["config"]
        raw_filename = str(config.get("filename") or "").strip()
        split_by = str(config.get("split_by") or "").strip().strip("{}")
        write_mode = str(config.get("write_mode") or "overwrite").lower()
        flow_vars = inputs.get("_flow_variables") if isinstance(inputs, dict) and isinstance(inputs.get("_flow_variables"), dict) else {}
        has_dynamic = ("{{" in raw_filename and "}}" in raw_filename) or bool(split_by) or (raw_filename and raw_filename != "output.jsonl")
        if cfg.get("directory"):
            base_dir = Path(cfg["directory"])
        elif cfg.get("file_path"):
            fixed_path = Path(cfg["file_path"])
            base_dir = fixed_path.parent
            if not has_dynamic:
                raw_filename = fixed_path.name
        else:
            base_dir = Path(".")
        filename_tpl = raw_filename or "output.jsonl"
        written_files: List[str] = []
        if split_by:
            groups: Dict[str, List[Dict[str, Any]]] = {}
            for r in rows:
                gk = _sanitize_filename_part(_lookup_template_token(split_by, flow_vars, r if isinstance(r, dict) else None))
                groups.setdefault(gk, []).append(r if isinstance(r, dict) else {"value": r})
            for gk, group_rows in groups.items():
                row_vars = {**flow_vars, split_by: gk}
                if "{{" in filename_tpl and "}}" in filename_tpl:
                    fname = _render_dynamic_filename(filename_tpl, row_vars, group_rows[0])
                elif Path(gk).suffix.lower() in {".json", ".jsonl", ".csv", ".txt", ".parquet"}:
                    fname = gk
                elif raw_filename and raw_filename != "output.jsonl":
                    fname = f"{Path(filename_tpl).stem}_{gk}{Path(filename_tpl).suffix or '.jsonl'}"
                else:
                    fname = f"{gk}{Path(filename_tpl).suffix or '.jsonl'}" 
                target_path = base_dir / fname
                _write_rows_to_file(target_path, group_rows, write_mode=write_mode)
                written_files.append(str(target_path))
        else:
            fname = _render_dynamic_filename(filename_tpl, flow_vars, rows[0] if rows and isinstance(rows[0], dict) else None)
            target_path = base_dir / fname
            _write_rows_to_file(target_path, [r if isinstance(r, dict) else {"value": r} for r in rows], write_mode=write_mode)
            written_files.append(str(target_path))
        return ExecutionResult(success=True, data={"rows_written": len(rows), "files_written": written_files, "file_path": written_files[0] if written_files else "", **connector_summary(connector)}, logs=[f"Wrote {len(rows)} records across {len(written_files)} file(s): {', '.join(written_files[:5])}"])
