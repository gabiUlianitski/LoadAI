import asyncio, csv, json
from pathlib import Path
from typing import Any, Dict, List
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component
from .common import connector_summary, positive_int
from .document_embedder import _extract_file_records, _extract_rdb_records, _resolve_file


def _strip_json_comments_and_trailing_commas(text: str) -> str:
    import re
    out, i, n, in_str, esc = [], 0, len(text), False, False
    while i < n:
        ch = text[i]
        if in_str:
            out.append(ch)
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
            i += 1
        elif ch == '"':
            in_str = True
            out.append(ch)
            i += 1
        elif ch == "/" and i + 1 < n and text[i + 1] == "/":
            i = text.find("\n", i)
            if i == -1:
                break
        elif ch == "/" and i + 1 < n and text[i + 1] == "*":
            end_c = text.find("*/", i + 2)
            i = n if end_c == -1 else end_c + 2
        else:
            out.append(ch)
            i += 1
    return re.sub(r",(\s*[}\]])", r"\1", "".join(out))


def _unwrap_json_payload(payload: Any, root_path: str = "") -> List[Dict[str, Any]]:
    cur = payload
    clean_root = (root_path or "").strip()
    if clean_root == "$":
        clean_root = ""
    elif clean_root.startswith("$."):
        clean_root = clean_root[2:]
    if clean_root:
        for part in [p for p in clean_root.split(".") if p]:
            if isinstance(cur, dict) and part in cur:
                cur = cur[part]
            else:
                return []
    if isinstance(cur, list):
        return [r if isinstance(r, dict) else {"value": r} for r in cur]
    if isinstance(cur, dict):
        if not root_path:
            for k in ("records", "items", "data", "results", "rows"):
                if isinstance(cur.get(k), list):
                    return [r if isinstance(r, dict) else {"value": r} for r in cur[k]]
        return [cur]
    return [{"value": cur}]


def _parse_json_with_engine(raw_text: str, parser_engine: str = "auto", root_path: str = "") -> List[Dict[str, Any]]:
    eng = (parser_engine or "auto").strip().lower()
    if eng == "orjson":
        try:
            import orjson  # type: ignore
            try:
                return _unwrap_json_payload(orjson.loads(raw_text), root_path)
            except Exception:
                lines = [ln.strip() for ln in raw_text.splitlines() if ln.strip()]
                if len(lines) > 1:
                    try:
                        out: List[Dict[str, Any]] = []
                        for ln in lines:
                            out.extend(_unwrap_json_payload(orjson.loads(ln), root_path))
                        return out
                    except Exception:
                        pass
                dec = json.JSONDecoder()
                idx, n, items = 0, len(raw_text), []
                while idx < n:
                    while idx < n and raw_text[idx] in " \t\r\n,":
                        idx += 1
                    if idx >= n:
                        break
                    obj, idx = dec.raw_decode(raw_text, idx)
                    items.extend(_unwrap_json_payload(obj, root_path))
                return items
        except ImportError:
            pass
    elif eng == "json5":
        loader = None
        try:
            import pyjson5  # type: ignore
            loader = pyjson5.loads
        except ImportError:
            try:
                import json5  # type: ignore
                loader = json5.loads
            except ImportError:
                pass
        if loader is not None:
            try:
                return _unwrap_json_payload(loader(raw_text), root_path)
            except Exception:
                cleaned = _strip_json_comments_and_trailing_commas(raw_text)
                dec = json.JSONDecoder()
                idx, n, items = 0, len(cleaned), []
                while idx < n:
                    while idx < n and cleaned[idx] in " \t\r\n,":
                        idx += 1
                    if idx >= n:
                        break
                    obj, idx = dec.raw_decode(cleaned, idx)
                    items.extend(_unwrap_json_payload(obj, root_path))
                return items
    elif eng == "ijson":
        try:
            import io, ijson  # type: ignore
            prefix = f"{root_path}.item" if root_path else "item"
            items = list(ijson.items(io.BytesIO(raw_text.encode("utf-8")), prefix))
            return [r if isinstance(r, dict) else {"value": r} for r in items]
        except Exception:
            pass
    elif eng == "jsonata":
        import jsonata  # type: ignore
        cleaned = _strip_json_comments_and_trailing_commas(raw_text)
        try:
            base_obj = json.loads(cleaned)
        except Exception:
            dec = json.JSONDecoder()
            idx, n, objs = 0, len(cleaned), []
            while idx < n:
                while idx < n and cleaned[idx] in " \t\r\n,":
                    idx += 1
                if idx >= n:
                    break
                obj, idx = dec.raw_decode(cleaned, idx)
                objs.append(obj)
            base_obj = objs if len(objs) != 1 else objs[0]
        res = jsonata.Jsonata(root_path or "$").evaluate(base_obj)
        return _unwrap_json_payload(res, "")
    for candidate in (raw_text, _strip_json_comments_and_trailing_commas(raw_text)):
        try:
            return _unwrap_json_payload(json.loads(candidate), root_path)
        except Exception:
            pass
    cleaned = _strip_json_comments_and_trailing_commas(raw_text)
    dec = json.JSONDecoder()
    idx, n, items = 0, len(cleaned), []
    while idx < n:
        while idx < n and cleaned[idx] in " \t\r\n,":
            idx += 1
        if idx >= n:
            break
        obj, idx = dec.raw_decode(cleaned, idx)
        items.extend(_unwrap_json_payload(obj, root_path))
    return items


def _read_text_with_fallback(f: Path, encoding: str = "utf-8-sig") -> str:
    raw = f.read_bytes()
    if raw.startswith((b"\xff\xfe", b"\xfe\xff")):
        return raw.decode("utf-16")
    tried = []
    for enc in [encoding, "utf-8-sig", "utf-8", "cp1252", "latin-1"]:
        e = (enc or "").strip()
        if not e or e in tried:
            continue
        tried.append(e)
        try:
            return raw.decode(e)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


def _parse_page_range(page_range: str, total_pages: int) -> set[int]:
    spec = (page_range or "").strip().lower()
    if not spec or spec == "all":
        return set(range(1, total_pages + 1))
    pages: set[int] = set()
    for part in spec.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            a, b = part.split("-", 1)
            try:
                start = max(1, int(a.strip()))
                end = min(total_pages, int(b.strip()))
                pages.update(range(start, end + 1))
            except ValueError:
                continue
        else:
            try:
                pno = int(part)
                if 1 <= pno <= total_pages:
                    pages.add(pno)
            except ValueError:
                continue
    return pages or set(range(1, total_pages + 1))


def _normalize_pattern_line(line: str) -> str:
    import re
    s = " ".join(line.split())
    s = re.sub(r"\bPage\s+\d+(?:\s+of\s+\d+)?\b", "Page <N>", s, flags=re.IGNORECASE)
    s = re.sub(r"\b\d+\b", "<N>", s)
    return s.strip()


def _extract_pdf_records(
    f: Path,
    pdf_mode: str = "per_page",
    page_range: str = "all",
    skip_empty_pages: bool = True,
    include_metadata: bool = True,
    strip_headers_footers: bool = True,
    extract_sections: bool = True,
    skip_toc_pages: bool = False,
    max_rec: int | None = None,
) -> List[Dict[str, Any]]:
    import re
    from collections import Counter
    try:
        from pypdf import PdfReader
    except ImportError:
        from PyPDF2 import PdfReader

    reader = PdfReader(str(f))
    total_pages = len(reader.pages)
    allowed_pages = _parse_page_range(page_range, total_pages)
    mode = (pdf_mode or "per_page").strip().lower()

    raw_pages: List[tuple[int, List[str]]] = []
    top_counts: Counter[str] = Counter()
    bot_counts: Counter[str] = Counter()

    for pno, page in enumerate(reader.pages, 1):
        raw_txt = page.extract_text() or ""
        lines = [ln.strip() for ln in raw_txt.splitlines() if ln.strip()]
        raw_pages.append((pno, lines))
        for ln in lines[:4]:
            if len(ln) <= 120:
                top_counts[_normalize_pattern_line(ln)] += 1
        for ln in lines[-4:]:
            if len(ln) <= 120:
                bot_counts[_normalize_pattern_line(ln)] += 1

    min_repeat = max(3, int(total_pages * 0.15)) if total_pages >= 4 else 2
    repeating_headers = {k for k, v in top_counts.items() if v >= min_repeat}
    repeating_footers = {k for k, v in bot_counts.items() if v >= min_repeat}

    rows: List[Dict[str, Any]] = []
    full_parts: List[str] = []
    chunk_idx = 0

    for pno, lines in raw_pages:
        if pno not in allowed_pages:
            continue
        if skip_empty_pages and not lines:
            continue

        detected_headers: List[str] = []
        detected_footers: List[str] = []
        detected_page_label: str = ""
        body_lines: List[str] = []

        for idx, ln in enumerate(lines):
            norm = _normalize_pattern_line(ln)
            m_page = re.search(r"\b(Page\s+\d+(?:\s+of\s+\d+)?)\b", ln, flags=re.IGNORECASE)
            if m_page and not detected_page_label:
                detected_page_label = m_page.group(1)

            is_top = idx < 4 and norm in repeating_headers
            is_bot = idx >= max(0, len(lines) - 4) and norm in repeating_footers
            if strip_headers_footers and is_top:
                detected_headers.append(ln)
                continue
            if strip_headers_footers and is_bot:
                detected_footers.append(ln)
                continue
            body_lines.append(ln)

        if skip_toc_pages and body_lines:
            dot_lines = sum(1 for ln in body_lines if re.search(r"\.{4,}\s*\d+\s*$", ln))
            if dot_lines >= 3 and (dot_lines / len(body_lines)) >= 0.35:
                continue

        section_title = ""
        if extract_sections:
            for ln in body_lines[:5]:
                if re.match(r"^(\d+(?:\.\d+)*\s+[A-Za-z][\w\s().-]{1,70}|[A-Z][A-Za-z0-9\s/-]{2,60})$", ln) and not ln.endswith("."):
                    section_title = ln
                    break

        clean_text = "\n".join(body_lines).strip()
        if skip_empty_pages and not clean_text:
            continue

        if mode == "full_document":
            full_parts.append(clean_text)
            continue

        def _attach_meta(rec: Dict[str, Any], c_idx: int | None = None) -> Dict[str, Any]:
            if include_metadata:
                rec["page"] = pno
                rec["page_label"] = detected_page_label or f"Page {pno}"
                if c_idx is not None:
                    rec["chunk_index"] = c_idx
                rec["header"] = " | ".join(detected_headers)
                rec["footer"] = " | ".join(detected_footers)
                rec["section"] = section_title
                rec["total_pages"] = total_pages
                rec["source_file"] = f.name
            return rec

        if mode == "paragraphs":
            blocks = [b.strip() for b in clean_text.split("\n\n") if b.strip()]
            if len(blocks) <= 1:
                flat = " ".join(clean_text.split())
                blocks = [flat[s:s + 520].strip() for s in range(0, len(flat), 450) if flat[s:s + 520].strip()]
            for blk in blocks:
                rows.append(_attach_meta({"text": blk}, chunk_idx))
                chunk_idx += 1
                if max_rec and len(rows) >= max_rec:
                    return rows
        else:
            rows.append(_attach_meta({"text": clean_text}))
            if max_rec and len(rows) >= max_rec:
                return rows

    if mode == "full_document":
        combined = "\n\n".join(full_parts).strip()
        if combined or not skip_empty_pages:
            rec: Dict[str, Any] = {"text": combined}
            if include_metadata:
                rec["total_pages"] = total_pages
                rec["source_file"] = f.name
            rows.append(rec)
        return rows[:max_rec] if max_rec else rows

    return rows


def _load_structured_file_records(
    fpath: Path,
    max_rec: int | None = None,
    pattern: str = "",
    encoding: str = "utf-8-sig",
    file_format: str = "auto",
    root_path: str = "",
    delimiter: str = ",",
    has_header: bool = True,
    json_parser: str = "auto",
    pdf_mode: str = "per_page",
    page_range: str = "all",
    skip_empty_pages: bool = True,
    include_metadata: bool = True,
    strip_headers_footers: bool = True,
    extract_sections: bool = True,
    skip_toc_pages: bool = False,
) -> List[Dict[str, Any]]:
    import io as _io
    import re as _re
    enc = (encoding or "utf-8-sig").strip()
    fmt = (file_format or "auto").strip().lower()
    if fpath.is_dir():
        scanner = fpath.rglob if pattern.startswith("**/") else fpath.glob
        clean_pat = pattern[3:] if pattern.startswith("**/") else pattern
        if clean_pat.startswith("re:"):
            rx = _re.compile(clean_pat[3:])
            files = sorted([f for f in fpath.glob("*") if f.is_file() and rx.search(f.name)])
        elif clean_pat:
            files = sorted([f for f in scanner(clean_pat) if f.is_file()])
        else:
            allowed_exts = (
                {".json", ".jsonl", ".json5", ".ndjson"} if fmt in ("json", "jsonl")
                else {".csv", ".tsv"} if fmt == "csv"
                else {".pdf"} if fmt == "pdf"
                else {".json", ".jsonl", ".json5", ".ndjson", ".csv", ".tsv", ".pdf", ".txt", ".md", ".log"}
            )
            files = sorted([f for f in fpath.glob("*") if f.is_file() and f.suffix.lower() in allowed_exts])
    else:
        files = [fpath] if fpath.exists() else []
    out: List[Dict[str, Any]] = []
    for f in files:
        suf = f.suffix.lower()
        effective_fmt = fmt if fmt != "auto" else ("pdf" if suf == ".pdf" else "csv" if suf in (".csv", ".tsv") else "jsonl" if suf in (".jsonl", ".ndjson") else "json" if suf in (".json", ".json5") else "txt")
        if effective_fmt == "pdf" or suf == ".pdf":
            rem = (max_rec - len(out)) if max_rec else None
            out.extend(_extract_pdf_records(
                f,
                pdf_mode=pdf_mode,
                page_range=page_range,
                skip_empty_pages=skip_empty_pages,
                include_metadata=include_metadata,
                strip_headers_footers=strip_headers_footers,
                extract_sections=extract_sections,
                skip_toc_pages=skip_toc_pages,
                max_rec=rem,
            ))
            if max_rec and len(out) >= max_rec:
                return out[:max_rec]
            continue
        text_content = _read_text_with_fallback(f, enc)
        if effective_fmt in ("json", "jsonl"):
            raw_text = text_content.strip()
            if not raw_text:
                continue
            out.extend(_parse_json_with_engine(raw_text, json_parser, root_path))
        elif effective_fmt == "csv" or suf in (".csv", ".tsv"):
            fp = _io.StringIO(text_content)
            if has_header:
                for row in csv.DictReader(fp, delimiter=delimiter or ","):
                    out.append(dict(row))
                    if max_rec and len(out) >= max_rec:
                        return out
            else:
                for row in csv.reader(fp, delimiter=delimiter or ","):
                    out.append({f"col_{i}": v for i, v in enumerate(row)})
                    if max_rec and len(out) >= max_rec:
                        return out
        else:
            for line in text_content.splitlines():
                if line.strip():
                    out.append({"text": line.strip()})
                    if max_rec and len(out) >= max_rec:
                        return out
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
            import datetime as _dt
            from decimal import Decimal as _Dec
            from vector_pipeline.io import ConnectorIOError, quote_ident
            from vector_pipeline.pgconn import close_connection, connect as pg_connect
            if connector.get("provider") != "postgresql":
                raise ConnectorIOError(f"Relational provider '{connector.get('provider')}' is not enabled yet")
            base_q = str(config.get("table_or_query") or config.get("sql_query") or config.get("table_name") or connector["config"].get("table") or "").strip().rstrip(";")
            if not base_q:
                raise ConnectorIOError("Specify a Table Name or SELECT query")
            flt = str(config.get("sql_filter") or "").strip()
            if flt:
                eff_q = f"SELECT * FROM ({base_q}) _sub WHERE {flt}" if base_q.lower().startswith("select") else f"SELECT * FROM {quote_ident(base_q)} WHERE {flt}"
            else:
                eff_q = base_q if base_q.lower().startswith("select") else f"SELECT * FROM {quote_ident(base_q)}"
            if max_rec and "limit " not in eff_q.lower():
                eff_q = f"{eff_q} LIMIT {int(max_rec)}"
            keep_cols = [c for c in (config.get("output_fields") or config.get("selected_fields") or []) if isinstance(c, str) and c.strip()]
            conn = await pg_connect(connector)
            try:
                rows = await conn.fetch(eff_q)
            finally:
                await close_connection(conn)
            records = []
            for r in rows:
                row_dict = {}
                for k, v in dict(r).items():
                    if keep_cols and k not in keep_cols:
                        continue
                    if isinstance(v, (bytes, memoryview)):
                        continue
                    if isinstance(v, _Dec):
                        v = float(v)
                    elif isinstance(v, (_dt.datetime, _dt.date, _dt.time)):
                        v = v.isoformat()
                    row_dict[k] = v
                records.append(row_dict)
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
        from vector_pipeline.pgconn import close_connection, connect as pg_connect
        connector = await load_connector(config.get("connector_id"))
        if not connector:
            return ExecutionResult(success=False, error="Relational DB connector not found")
        rows = _extract_upstream_rows(inputs)
        keep_cols = [c for c in (config.get("output_fields") or config.get("selected_fields") or []) if isinstance(c, str) and c.strip()]
        if keep_cols:
            rows = [{k: v for k, v in r.items() if k in keep_cols} if isinstance(r, dict) else r for r in rows]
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
        node_file = str(config.get("source_file") or config.get("filename") or config.get("file_name") or "").strip()
        c_cfg = connector.get("config") or {}
        c_dir = str(c_cfg.get("directory") or c_cfg.get("folder_path") or c_cfg.get("base_path") or "").strip()
        if c_dir and Path(c_dir).is_dir():
            if node_file and not any(ch in node_file for ch in "*?[]") and not node_file.startswith("re:"):
                cand = Path(c_dir) / node_file
                fpath = cand if cand.exists() else None
            else:
                fpath = Path(c_dir)
        else:
            eff_cfg = {**c_cfg, "file_pattern": node_file} if node_file else c_cfg
            fpath = _resolve_file(eff_cfg)
        if not fpath or not fpath.exists():
            return ExecutionResult(success=False, error=f"File '{node_file or connector['name']}' not found")
        verbose = str(config.get("log_level") or "normal").lower() == "verbose"
        max_rec = positive_int(config.get("max_records"), 0) or None
        pat = node_file or str(connector["config"].get("file_pattern") or "").strip()
        c_cfg = connector["config"]
        records = await asyncio.to_thread(
            _load_structured_file_records,
            fpath,
            max_rec,
            pat,
            str(config.get("encoding") or c_cfg.get("encoding") or "utf-8-sig"),
            str(config.get("file_format") or c_cfg.get("file_format") or ("csv" if connector.get("provider") == "csv" else "json" if connector.get("provider") == "json_jsonl" else "auto")),
            str(config.get("root_path") or c_cfg.get("root_path") or ""),
            str(config.get("input_delimiter") or c_cfg.get("delimiter") or ","),
            str(config.get("has_header") if "has_header" in config else c_cfg.get("has_header", "true")).lower() != "false",
            str(config.get("json_parser") or c_cfg.get("json_parser") or "auto"),
            str(config.get("pdf_mode") or c_cfg.get("pdf_mode") or "per_page"),
            str(config.get("page_range") or "all"),
            bool(config.get("skip_empty_pages", True)),
            bool(config.get("include_metadata", True)),
            bool(config.get("strip_headers_footers", True)),
            bool(config.get("extract_sections", True)),
            bool(config.get("skip_toc_pages", False)),
        )
        distinct_files = sorted({r.get("source_file") for r in records if isinstance(r, dict) and r.get("source_file")})
        files_count = len(distinct_files) or (1 if fpath.is_file() else 0)
        logs = [f"Loaded {len(records)} records from {files_count} file(s) ({pat or fpath.name})"]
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
