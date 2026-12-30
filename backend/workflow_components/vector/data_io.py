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
    if "[" in clean_root and "]" in clean_root:
        try:
            import jsonata  # type: ignore
            evaluated = jsonata.Jsonata(clean_root).evaluate(payload)
            return _unwrap_json_payload(evaluated, "")
        except Exception:
            return []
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


def _stream_json_file_with_ijson(fpath: Path, root_path: str = "", max_rec: int | None = None) -> List[Dict[str, Any]]:
    import ijson  # type: ignore

    rp = (root_path or "").strip()
    if rp.startswith("$."):
        rp = rp[2:]
    elif rp == "$":
        rp = ""

    def _read_prefix(prefix: str) -> List[Dict[str, Any]]:
        rows: List[Dict[str, Any]] = []
        with fpath.open("rb") as fp:
            for item in ijson.items(fp, prefix, use_float=True):
                rows.append(item if isinstance(item, dict) else {"value": item})
                if max_rec and len(rows) >= max_rec:
                    break
        return rows

    if rp:
        prefix = rp if (rp == "item" or rp.endswith(".item")) else f"{rp}.item"
        return _read_prefix(prefix)

    # Auto-detect root array ("item") vs wrapped object {"meta": ..., "records": [...]}
    first_array_key: str | None = None
    is_root_array = False
    with fpath.open("rb") as fp:
        parser = ijson.parse(fp)
        depth = 0
        for prefix, event, value in parser:
            if depth == 0 and event == "start_array":
                is_root_array = True
                break
            if event in ("start_map", "start_array"):
                if depth == 1 and event == "start_array" and prefix:
                    first_array_key = prefix
                    break
                depth += 1
            elif event in ("end_map", "end_array"):
                depth -= 1
                if depth <= 0:
                    break

    if is_root_array:
        return _read_prefix("item")
    if first_array_key:
        return _read_prefix(f"{first_array_key}.item")
    return _read_prefix("")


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
            rp = (root_path or "").strip()
            if rp == "$":
                prefix = ""
            elif rp == "item" or rp.endswith(".item"):
                prefix = rp
            elif rp:
                prefix = f"{rp}.item"
            else:
                prefix = "item"
            items = list(ijson.items(io.BytesIO(raw_text.encode("utf-8")), prefix))
            return [r if isinstance(r, dict) else {"value": r} for r in items]
        except Exception:
            pass
    elif eng == "jsonata":
        import jsonata  # type: ignore
        base_obj = None
        try:
            import orjson  # type: ignore
            base_obj = orjson.loads(raw_text)
        except Exception:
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
        expr = (root_path or "").strip()
        if not expr or expr == "$":
            return _unwrap_json_payload(base_obj, "")
        res = jsonata.Jsonata(expr).evaluate(base_obj)
        return _unwrap_json_payload(res, "")
    try:
        import orjson  # type: ignore
        return _unwrap_json_payload(orjson.loads(raw_text), root_path)
    except Exception:
        pass
    for mod_name in ("pyjson5", "json5"):
        try:
            mod = __import__(mod_name)
            return _unwrap_json_payload(mod.loads(raw_text), root_path)
        except Exception:
            pass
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

    scan_budget = (max_rec + 12) if (max_rec and mode != "full_document") else None
    non_empty_seen = 0
    for pno, page in enumerate(reader.pages, 1):
        if pno not in allowed_pages:
            continue
        raw_txt = page.extract_text() or ""
        lines = [ln.strip() for ln in raw_txt.splitlines() if ln.strip()]
        if lines or not skip_empty_pages:
            non_empty_seen += 1
        raw_pages.append((pno, lines))
        for ln in lines[:4]:
            if len(ln) <= 120:
                top_counts[_normalize_pattern_line(ln)] += 1
        for ln in lines[-4:]:
            if len(ln) <= 120:
                bot_counts[_normalize_pattern_line(ln)] += 1
        if scan_budget and non_empty_seen >= scan_budget:
            break

    scanned_n = max(1, len(raw_pages))
    min_repeat = max(2, int(scanned_n * 0.15)) if scanned_n >= 4 else 2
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
    csv_options: Dict[str, Any] = None,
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
        if effective_fmt in ("json", "jsonl") and (json_parser or "").strip().lower() == "ijson":
            rem = (max_rec - len(out)) if max_rec else None
            out.extend(_stream_json_file_with_ijson(f, root_path=root_path, max_rec=rem))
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
            from engine.csv_reader import parse_csv_text
            opts = csv_options or {}
            c_hdrs = [x.strip() for x in str(opts["custom_headers"]).split(",") if x.strip()] if isinstance(opts.get("custom_headers"), str) else opts.get("custom_headers")
            n_toks = [x.strip() for x in str(opts["null_tokens"]).split(",") if x.strip()] if isinstance(opts.get("null_tokens"), str) else opts.get("null_tokens")
            rem = (max_rec - len(out)) if max_rec else None
            parsed_csv, _ = parse_csv_text(
                text_content,
                delimiter=str(opts.get("delimiter") if opts.get("delimiter") is not None else ("\t" if suf == ".tsv" else (delimiter or ","))),
                has_header=bool(opts.get("has_header") if opts.get("has_header") is not None else has_header),
                custom_headers=c_hdrs,
                quotechar=opts.get("quotechar", '"'),
                escapechar=opts.get("escapechar"),
                skip_rows=int(opts.get("skip_rows") or 0),
                skip_empty_lines=bool(opts.get("skip_empty_lines", True)),
                trim_whitespace=bool(opts.get("trim_whitespace", False)),
                comment_char=str(opts.get("comment_char") or ""),
                bad_line_mode=str(opts.get("bad_line_mode") or "lenient"),
                decimal_separator=str(opts.get("decimal_separator") or "."),
                null_tokens=n_toks,
                max_rec=rem,
            )
            f_types = opts.get("field_types") or {}
            if isinstance(f_types, dict) and f_types:
                import json as _j
                for r in parsed_csv:
                    for col, target_t in f_types.items():
                        if col not in r or r[col] is None or r[col] == "":
                            continue
                        val = r[col]
                        try:
                            if target_t == "integer":
                                r[col] = int(float(str(val).replace(",", ".")))
                            elif target_t == "float":
                                r[col] = float(str(val).replace(",", "."))
                            elif target_t == "boolean":
                                r[col] = str(val).strip().lower() in ("true", "1", "yes", "y", "t")
                            elif target_t == "json" and isinstance(val, str):
                                r[col] = _j.loads(val)
                            elif target_t in ("string", "date", "datetime"):
                                r[col] = str(val)
                        except Exception:
                            pass
            out.extend(parsed_csv)
            if max_rec and len(out) >= max_rec:
                return out[:max_rec]
        else:
            from engine.text_reader import extract_text_records
            rem = (max_rec - len(out)) if max_rec else None
            out.extend(extract_text_records(text_content, source_name=f.name, opts=opts, max_rec=rem))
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
    description = "Query rows from PostgreSQL, SQL Server, Oracle, MySQL, MariaDB, or SQLite"
    icon = "???"
    config_tabs = [{"id": "basic", "label": "Source"}]
    config_fields = [
        ConfigField(name="connector_id", label="Relational DB Connector", type=FieldType.CONNECTOR, connector_categories=["rdb"], required=True, tab="basic"),
        ConfigField(name="table_or_query", label="Table Name or SELECT Query", type=FieldType.TEXT, default="", tab="basic"),
        ConfigField(name="max_records", label="Max Rows (0 = all)", type=FieldType.NUMBER, default=0, tab="basic"),
    ]
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        from engine.connectors import load_connector
        from engine.rdb_multi import normalize_provider, read_rdb_records
        connector = await load_connector(config.get("connector_id"))
        if not connector: return ExecutionResult(success=False, error="Relational DB connector not found")
        max_rec = positive_int(config.get("max_records"), 0) or None
        try:
            base_q = str(config.get("table_or_query") or config.get("sql_query") or config.get("table_name") or connector["config"].get("table") or "").strip().rstrip(";")
            flt = str(config.get("sql_filter") or "").strip()
            keep_cols = [c for c in (config.get("output_fields") or config.get("selected_fields") or []) if isinstance(c, str) and c.strip()]
            records = await read_rdb_records(connector, base_q, sql_filter=flt, max_rec=max_rec, keep_cols=keep_cols)
        except Exception as exc:
            return ExecutionResult(success=False, error=f"{exc.__class__.__name__}: {exc}")
        prov = normalize_provider(connector)
        return ExecutionResult(success=True, data={"records": records, "records_read": len(records), **connector_summary(connector), "sample": records[:3]}, logs=[f"Read {len(records)} rows from '{connector['name']}' ({prov})"])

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
        from engine.connectors import load_connector
        from engine.io import quote_ident
        from engine.pgconn import close_connection, connect as pg_connect
        connector = await load_connector(config.get("connector_id"))
        if not connector:
            return ExecutionResult(success=False, error="Relational DB connector not found")
        rows = _extract_upstream_rows(inputs)
        keep_cols = [c for c in (config.get("output_fields") or config.get("selected_fields") or []) if isinstance(c, str) and c.strip()]
        if keep_cols:
            rows = [{k: v for k, v in r.items() if k in keep_cols} if isinstance(r, dict) else r for r in rows]
        if not rows:
            return ExecutionResult(success=False, error="No upstream rows received to write")
        from engine.rdb_multi import normalize_provider, write_non_pg_records
        from engine.schema_types import FieldSchema
        prov = normalize_provider(connector)
        raw_tbl = str(config.get("table_name") or connector["config"].get("table") or "").strip()
        if not raw_tbl: return ExecutionResult(success=False, error="Specify a Target Table Name")
        all_raw_keys: list = []
        seen_keys: set = set()
        for r in rows:
            if not isinstance(r, dict):
                continue
            for k, v in r.items():
                if k not in seen_keys and not isinstance(v, (bytes, memoryview)):
                    seen_keys.add(k)
                    all_raw_keys.append(k)
        if prov != "postgresql":
            eff_tbl = raw_tbl.upper() if prov == "oracle" else raw_tbl.lower()
            cols = [str(k) for k in all_raw_keys]
            w_mode = str(config.get("write_mode") or "append").strip().lower()
            u_key = str(config.get("upsert_key") or "id").strip()
            b_size = max(1, positive_int(config.get("batch_size"), 500))
            eff_b = b_size if str(config.get("batch_mode") or "all").strip().lower() == "batch" else max(len(rows), 1)
            batches = [rows[i:i + eff_b] for i in range(0, len(rows), eff_b)]
            in_map = {str(f.get("name") or "").strip().lower(): FieldSchema.from_dict(f) for f in ((inputs.get("in") or {}).get("schema") or {}).get("fields", []) if isinstance(f, dict) and f.get("name")}
            scols = config.get("create_columns") or [{"name": c, "type": "AUTO"} for c in cols]
            await write_non_pg_records(connector, eff_tbl, rows, cols, list(cols), w_mode, u_key, batches, bool(config.get("auto_create_table") or config.get("table_mode") == "create"), scols, in_map, config.get("_progress_cb"), config.get("_execution_log_id"))
            return ExecutionResult(success=True, data={"rows_written": len(rows), "batches": len(batches), "write_mode": w_mode, "table": eff_tbl, **connector_summary(connector)}, logs=[f"Loaded {len(rows)} rows into '{eff_tbl}' on {prov} (mode={w_mode}, batches={len(batches)})"])
        tbl = raw_tbl.lower()
        if not tbl:
            return ExecutionResult(success=False, error="Specify a Target Table Name")
        cols = [str(k).lower() for k in all_raw_keys]
        raw_keys = list(all_raw_keys)
        write_mode = str(config.get("write_mode") or "append").strip().lower()
        upsert_key = str(config.get("upsert_key") or "id").strip().lower()
        batch_mode = str(config.get("batch_mode") or "all").strip().lower()
        batch_size = max(1, positive_int(config.get("batch_size"), 500))
        conn = await pg_connect(connector)
        try:
            async with conn.transaction():
                if config.get("auto_create_table") or config.get("table_mode") == "create":
                    from engine.schema_types import FieldSchema
                    from engine.dialect_adapters import get_dialect_adapter
                    adapter = get_dialect_adapter(str(connector.get("subtype") or connector.get("driver") or "postgres"))
                    in_schema_map = {
                        str(f.get("name") or "").strip().lower(): FieldSchema.from_dict(f)
                        for f in ((inputs.get("in") or {}).get("schema") or {}).get("fields", [])
                        if isinstance(f, dict) and f.get("name")
                    }
                    schema_cols = config.get("create_columns") or [
                        {"name": c, "type": adapter.map_canonical_to_native(in_schema_map[c]) if c in in_schema_map else "TEXT"}
                        for c in cols
                    ]
                    field_objs: List[FieldSchema] = []
                    for sc in schema_cols:
                        cn = str(sc.get("name") or "").strip().lower()
                        if not cn:
                            continue
                        explicit_ct = str(sc.get("type") or "").strip().upper()
                        if explicit_ct and explicit_ct != "AUTO":
                            fs = FieldSchema(name=cn, type=explicit_ct, nullable=sc.get("nullable") is not False, primary_key=bool(sc.get("primary_key")))
                            native_t = explicit_ct
                        elif cn in in_schema_map:
                            fs = FieldSchema.from_dict({**in_schema_map[cn].to_dict(), "name": cn, "primary_key": bool(sc.get("primary_key")), "nullable": sc.get("nullable") is not False})
                            native_t = adapter.map_canonical_to_native(fs)
                        else:
                            native_t = "TEXT"
                        col_sql = f"{quote_ident(cn)} {native_t}" + (" PRIMARY KEY" if sc.get("primary_key") else (" NOT NULL" if sc.get("nullable") is False else ""))
                        field_objs.append(col_sql)
                    if field_objs:
                        await conn.execute(f"CREATE TABLE IF NOT EXISTS {quote_ident(tbl)} ({', '.join(field_objs)})")
                if write_mode == "replace":
                    await conn.execute(f"TRUNCATE TABLE {quote_ident(tbl)}")
                from datetime import date, datetime
                from decimal import Decimal, InvalidOperation
                import uuid as _uuid

                col_types = {}
                try:
                    meta_rows = await conn.fetch(
                        "SELECT column_name, data_type FROM information_schema.columns WHERE table_name = $1",
                        tbl,
                    )
                    col_types = {str(mr["column_name"]).lower(): str(mr["data_type"]).lower() for mr in meta_rows}
                except Exception:
                    col_types = {}

                col_sql = ", ".join(quote_ident(c) for c in cols)
                val_sql = ", ".join(
                    f"${i+1}::{col_types[c]}" if col_types.get(c) in ("json", "jsonb") else f"${i+1}"
                    for i, c in enumerate(cols)
                )
                if write_mode == "upsert" and upsert_key in cols:
                    upd_cols = [c for c in cols if c != upsert_key]
                    if upd_cols:
                        set_sql = ", ".join(f"{quote_ident(c)} = EXCLUDED.{quote_ident(c)}" for c in upd_cols)
                        sql = f"INSERT INTO {quote_ident(tbl)} ({col_sql}) VALUES ({val_sql}) ON CONFLICT ({quote_ident(upsert_key)}) DO UPDATE SET {set_sql}"
                    else:
                        sql = f"INSERT INTO {quote_ident(tbl)} ({col_sql}) VALUES ({val_sql}) ON CONFLICT ({quote_ident(upsert_key)}) DO NOTHING"
                else:
                    sql = f"INSERT INTO {quote_ident(tbl)} ({col_sql}) VALUES ({val_sql})" 

                def _coerce_pg_val(col_lower: str, val: Any) -> Any:
                    if val is None:
                        return None
                    dt_kind = col_types.get(col_lower, "")
                    if not dt_kind:
                        return val

                    if dt_kind in ("text", "character varying", "character", "varchar", "char", "citext", "name"):
                        if isinstance(val, str):
                            return val
                        if isinstance(val, (dict, list)):
                            return json.dumps(val, default=str)
                        return str(val)

                    if dt_kind in ("smallint", "integer", "bigint"):
                        if isinstance(val, bool):
                            return int(val)
                        if isinstance(val, int):
                            return val
                        s = str(val).strip()
                        if not s:
                            return None
                        try:
                            return int(float(s))
                        except (ValueError, TypeError):
                            return val

                    if dt_kind in ("numeric", "decimal"):
                        if isinstance(val, Decimal):
                            return val
                        s = str(val).strip()
                        if not s:
                            return None
                        try:
                            return Decimal(s)
                        except InvalidOperation:
                            return val

                    if dt_kind in ("real", "double precision"):
                        if isinstance(val, (int, float)) and not isinstance(val, bool):
                            return float(val)
                        s = str(val).strip()
                        if not s:
                            return None
                        try:
                            return float(s)
                        except (ValueError, TypeError):
                            return val

                    if dt_kind == "boolean":
                        if isinstance(val, bool):
                            return val
                        if isinstance(val, (int, float)):
                            return bool(val)
                        s = str(val).strip().lower()
                        if s in ("true", "t", "1", "yes", "y", "on"):
                            return True
                        if s in ("false", "f", "0", "no", "n", "off", ""):
                            return False
                        return val

                    if "timestamp" in dt_kind:
                        if isinstance(val, datetime):
                            return val
                        if isinstance(val, date):
                            return datetime(val.year, val.month, val.day)
                        s = str(val).strip()
                        if not s:
                            return None
                        if s.endswith("Z"):
                            s = s[:-1] + "+00:00"
                        try:
                            return datetime.fromisoformat(s)
                        except ValueError:
                            return val

                    if dt_kind == "date":
                        if isinstance(val, datetime):
                            return val.date()
                        if isinstance(val, date):
                            return val
                        s = str(val).strip()
                        if not s:
                            return None
                        try:
                            return date.fromisoformat(s[:10])
                        except ValueError:
                            return val

                    if dt_kind == "uuid":
                        if isinstance(val, _uuid.UUID):
                            return val
                        s = str(val).strip()
                        if not s:
                            return None
                        try:
                            return _uuid.UUID(s)
                        except ValueError:
                            return val

                    if dt_kind in ("json", "jsonb"):
                        if isinstance(val, str):
                            return val
                        return json.dumps(val, default=str)

                    return val

                import time as _time
                from core.database import get_connection as _get_app_conn

                progress_cb = config.get("_progress_cb")
                exec_log_id = config.get("_execution_log_id")
                eff_batch = batch_size if batch_mode == "batch" else max(len(rows), 1)
                chunks = [rows[i:i + eff_batch] for i in range(0, len(rows), eff_batch)]
                written_so_far = 0
                has_json_col = any(col_types.get(c) in ("json", "jsonb") for c in cols)
                use_copy = (not has_json_col) and not (write_mode == "upsert" and upsert_key in cols)
                print(
                    f"[rdb-target] Starting load into '{tbl}' | rows={len(rows):,} | mode={write_mode} | "
                    f"method={'COPY' if use_copy else 'UPSERT'} | batches={len(chunks)} (batch_size={eff_batch:,})",
                    flush=True,
                )
                for b_idx, chunk in enumerate(chunks, 1):
                    if exec_log_id is not None:
                        try:
                            _chk_conn = await _get_app_conn()
                            try:
                                _cur_st = await _chk_conn.fetchval(
                                    "SELECT status FROM flw_execution_logs WHERE id = $1",
                                    int(exec_log_id),
                                )
                            finally:
                                await _chk_conn.close()
                            if str(_cur_st or "").lower() == "killed":
                                print(f"[rdb-target] Aborting load into '{tbl}' ? Run #{exec_log_id} was killed by user.", flush=True)
                                raise RuntimeError("Execution stopped (Killed) by user")
                        except RuntimeError:
                            raise
                        except Exception:
                            pass

                    from engine.schema_types import compile_pg_column_coercer
                    col_coercers = [(rk, compile_pg_column_coercer(col_types.get(c, ""))) for c, rk in zip(cols, raw_keys)]
                    bt0 = _time.perf_counter()
                    coerced_tuples = await asyncio.to_thread(
                        lambda ch=chunk, cc=col_coercers: [
                            tuple(fn(r.get(rk)) for rk, fn in cc)
                            for r in ch
                        ]
                    )
                    if use_copy:
                        await conn.copy_records_to_table(tbl, records=coerced_tuples, columns=cols)
                    else:
                        await conn.executemany(sql, coerced_tuples)

                    written_so_far += len(chunk)
                    b_ms = (_time.perf_counter() - bt0) * 1000
                    msg = f"Writing to '{tbl}': {written_so_far:,} / {len(rows):,} rows (batch {b_idx}/{len(chunks)}, {b_ms:.0f} ms)"
                    print(f"[rdb-target] {msg}", flush=True)

                    if callable(progress_cb):
                        await progress_cb(
                            msg,
                            recs_out=written_so_far,
                            extra_meta={"batches_done": b_idx, "total_batches": len(chunks)},
                        )
                    elif exec_log_id is not None:
                        try:
                            _prog_conn = await _get_app_conn()
                            try:
                                _pl_raw = await _prog_conn.fetchval(
                                    "SELECT payload FROM flw_execution_logs WHERE id = $1",
                                    int(exec_log_id),
                                )
                                _pl = _pl_raw if isinstance(_pl_raw, dict) else json.loads(_pl_raw or "{}")
                                _steps = _pl.get("steps") if isinstance(_pl.get("steps"), list) else []
                                if _steps and isinstance(_steps[-1], dict):
                                    _steps[-1]["logs"] = [msg]
                                    _steps[-1]["records_out"] = written_so_far
                                    _steps[-1]["batches_done"] = b_idx
                                    _steps[-1]["total_batches"] = len(chunks)
                                    await _prog_conn.execute(
                                        "UPDATE flw_execution_logs SET payload = $1::jsonb WHERE id = $2 AND status = 'running'",
                                        json.dumps(_pl, default=str),
                                        int(exec_log_id),
                                    )
                            finally:
                                await _prog_conn.close()
                        except Exception:
                            pass
        finally:
            await close_connection(conn)
        return ExecutionResult(
            success=True,
            data={"rows_written": len(rows), "batches": len(chunks), "write_mode": write_mode, "table": tbl, **connector_summary(connector)},
            logs=[f"Loaded {len(rows)} rows into '{tbl}' (mode={write_mode}, batches={len(chunks)})"],
        )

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
        from engine.connectors import load_connector
        connector = await load_connector(config.get("connector_id"))
        if not connector:
            return ExecutionResult(success=False, error="File connector not found")
        from services.storage_provider import is_saas_mode, resolve_project_path, ensure_in_project_storage
        node_file = str(config.get("file_pattern") or config.get("source_file") or config.get("filename") or config.get("file_name") or "").strip()
        c_cfg = connector.get("config") or {}
        c_dir = str(c_cfg.get("directory") or c_cfg.get("folder_path") or c_cfg.get("base_path") or "").strip()
        if is_saas_mode():
            if c_dir:
                resolved_dir = resolve_project_path(c_dir)
                if node_file and not any(ch in node_file for ch in "*?[]") and not node_file.startswith("re:"):
                    cand = ensure_in_project_storage(resolved_dir / node_file)
                    fpath = cand if cand.exists() else None
                else:
                    fpath = resolved_dir
            else:
                raw_fp = str(c_cfg.get("file_path") or c_cfg.get("path") or "").strip()
                fpath = resolve_project_path(raw_fp) if raw_fp else None
        elif c_dir and Path(c_dir).is_dir():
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
        import time as _time
        _fs_t0 = _time.perf_counter()
        verbose = str(config.get("log_level") or "normal").lower() == "verbose"
        max_rec = positive_int(config.get("max_records"), 0) or None
        pat = node_file or str(connector["config"].get("file_pattern") or "").strip()
        c_cfg = connector["config"]
        eff_parser = str(config.get("json_parser") or c_cfg.get("json_parser") or "auto")
        print(f"[file-source] Reading '{pat or fpath.name}' | engine={eff_parser} | max_records={max_rec or 'ALL'}...", flush=True)
        use_csv_ov = True
        eff_enc = str((config.get("csv_encoding") if use_csv_ov and config.get("csv_encoding") else (config.get("encoding") or c_cfg.get("encoding"))) or "utf-8-sig")
        eff_csv_opts = {
            "delimiter": config.get("csv_delimiter") if use_csv_ov and config.get("csv_delimiter") is not None else c_cfg.get("delimiter", ","),
            "has_header": config.get("csv_has_header") if use_csv_ov and config.get("csv_has_header") is not None else c_cfg.get("has_header", True),
            "custom_headers": config.get("csv_custom_headers") if use_csv_ov else c_cfg.get("custom_headers"),
            "quotechar": config.get("csv_quotechar") if use_csv_ov else c_cfg.get("quotechar", '"'),
            "escapechar": config.get("csv_escapechar") if use_csv_ov else c_cfg.get("escapechar"),
            "skip_rows": config.get("csv_skip_rows") if use_csv_ov else c_cfg.get("skip_rows", 0),
            "skip_empty_lines": config.get("csv_skip_empty_lines") if use_csv_ov else c_cfg.get("skip_empty_lines", True),
            "trim_whitespace": config.get("csv_trim_whitespace") if use_csv_ov else c_cfg.get("trim_whitespace", False),
            "comment_char": config.get("csv_comment_char") if use_csv_ov else c_cfg.get("comment_char", ""),
            "bad_line_mode": config.get("csv_bad_line_mode") if use_csv_ov else c_cfg.get("bad_line_mode", "lenient"),
            "decimal_separator": config.get("csv_decimal_separator") if use_csv_ov else c_cfg.get("decimal_separator", "."),
            "null_tokens": config.get("csv_null_tokens") if use_csv_ov else c_cfg.get("null_tokens"),
            "field_types": config.get("csv_field_types") or {},
        }
        records = await asyncio.to_thread(
            _load_structured_file_records,
            fpath,
            max_rec,
            pat,
            eff_enc,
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
            csv_options=eff_csv_opts
        )
        j_types = config.get("json_field_types") or {}
        if isinstance(j_types, dict) and j_types:
            for r in records:
                if not isinstance(r, dict):
                    continue
                for col, target_t in j_types.items():
                    if col not in r or r[col] is None or r[col] == "":
                        continue
                    val = r[col]
                    try:
                        if target_t == "integer":
                            r[col] = int(float(str(val).replace(",", ".")))
                        elif target_t in ("float", "number"):
                            r[col] = float(str(val).replace(",", "."))
                        elif target_t == "boolean":
                            r[col] = val if isinstance(val, bool) else str(val).strip().lower() in ("true", "1", "yes", "y", "t")
                        elif target_t in ("object", "array") and isinstance(val, str):
                            r[col] = json.loads(val)
                        elif target_t in ("string", "date", "datetime"):
                            r[col] = json.dumps(val, ensure_ascii=False) if isinstance(val, (dict, list)) else str(val)
                    except Exception:
                        pass
        renames = {**(config.get("csv_field_renames") or {}), **(config.get("json_field_renames") or {})}
        if renames:
            records = [
                {(renames.get(k, k)): v for k, v in r.items()} if isinstance(r, dict) else r
                for r in records
            ]
        _fs_ms = (_time.perf_counter() - _fs_t0) * 1000
        print(f"[file-source] Finished reading '{pat or fpath.name}': {len(records):,} records in {_fs_ms:.1f} ms (engine={eff_parser})", flush=True)
        import re as _re
        matched_names: List[str] = []
        if fpath.is_dir():
            all_dir_files = sorted(f for f in fpath.iterdir() if f.is_file() and not f.name.startswith("."))
            if pat.startswith("re:"):
                _rx = _re.compile(pat[3:], _re.IGNORECASE)
                matched_names = [f.name for f in all_dir_files if _rx.search(f.name)]
            elif any(ch in pat for ch in "*?[]"):
                matched_names = [f.name for f in sorted(fpath.glob(pat)) if f.is_file()]
            else:
                matched_names = [f.name for f in all_dir_files]
        elif fpath.is_file():
            matched_names = [fpath.name]
        distinct_files = sorted({r.get("source_file") for r in records if isinstance(r, dict) and r.get("source_file")}) or matched_names
        files_count = len(distinct_files)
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
        from engine.connectors import load_connector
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
        from services.storage_provider import is_saas_mode, resolve_project_path, ensure_in_project_storage
        if is_saas_mode():
            if cfg.get("directory"):
                base_dir = resolve_project_path(cfg["directory"])
            elif cfg.get("file_path"):
                fixed_path = resolve_project_path(cfg["file_path"])
                base_dir = fixed_path.parent
                if not has_dynamic:
                    raw_filename = fixed_path.name
            else:
                base_dir = resolve_project_path(None)
        elif cfg.get("directory"):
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
                target_path = ensure_in_project_storage(base_dir / fname) if is_saas_mode() else (base_dir / fname)
                _write_rows_to_file(target_path, group_rows, write_mode=write_mode)
                written_files.append(str(target_path))
        else:
            fname = _render_dynamic_filename(filename_tpl, flow_vars, rows[0] if rows and isinstance(rows[0], dict) else None)
            target_path = ensure_in_project_storage(base_dir / fname) if is_saas_mode() else (base_dir / fname)
            _write_rows_to_file(target_path, [r if isinstance(r, dict) else {"value": r} for r in rows], write_mode=write_mode)
            written_files.append(str(target_path))
        return ExecutionResult(success=True, data={"rows_written": len(rows), "files_written": written_files, "file_path": written_files[0] if written_files else "", **connector_summary(connector)}, logs=[f"Wrote {len(rows)} records across {len(written_files)} file(s): {', '.join(written_files[:5])}"])
