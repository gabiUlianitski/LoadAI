import re
from pathlib import Path
from typing import Any, Dict, List, Optional

_LOG_RE = re.compile(
    r"^(?P<timestamp>\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\s*"
    r"(?:\[(?P<level>[A-Za-z]+)\]|(?P<level2>TRACE|DEBUG|INFO|WARN|WARNING|ERROR|FATAL|CRITICAL))\s*"
    r"(?:\[(?P<component>[^\]]+)\]\s*)?"
    r"(?P<message>.*)$"
)

def extract_text_records(raw_text: str, source_name: str = "", opts: Optional[Dict[str, Any]] = None, max_rec: Optional[int] = None) -> List[Dict[str, Any]]:
    cfg = opts or {}
    ext = Path(source_name).suffix.lower() if source_name else ""
    default_mode = "by_heading" if ext == ".md" else ("log_entries" if ext == ".log" else "line")
    mode = str(cfg.get("text_mode") or default_mode).strip().lower()
    skip_leading = max(0, int(cfg.get("skip_leading_lines") or 0))
    skip_empty = bool(cfg.get("skip_empty_lines", True))
    trim_ws = bool(cfg.get("trim_whitespace", True))
    strip_fm = bool(cfg.get("strip_frontmatter", True))
    include_meta = bool(cfg.get("include_metadata", True))
    chunk_size = max(100, int(cfg.get("chunk_size") or 1000))
    chunk_overlap = max(0, min(chunk_size - 20, int(cfg.get("chunk_overlap") or 150)))
    regex_pat = str(cfg.get("regex_filter") or "").strip()
    regex_mode = str(cfg.get("regex_mode") or "include").strip().lower()
    rx = re.compile(regex_pat) if regex_pat else None
    lvl_raw = str(cfg.get("log_levels") or "ALL").strip().upper()
    allowed_lvls = None if lvl_raw in ("", "ALL") else {x.strip() for x in lvl_raw.replace("+", ",").split(",") if x.strip()}
    if allowed_lvls and "WARN" in allowed_lvls:
        allowed_lvls.add("WARNING")

    text = raw_text or ""
    if strip_fm and text.startswith("---"):
        parts = text.split("---", 2)
        if len(parts) == 3 and parts[0].strip() == "":
            text = parts[2].lstrip("\r\n")

    lines = text.splitlines()[skip_leading:]
    pass_rx = lambda s: True if not rx else (bool(rx.search(s)) if regex_mode != "exclude" else not bool(rx.search(s)))
    out: List[Dict[str, Any]] = []

    if mode == "full_document":
        body = "\n".join(ln.strip() if trim_ws else ln for ln in lines if (ln.strip() or not skip_empty)).strip()
        if body and pass_rx(body):
            rec: Dict[str, Any] = {"text": body}
            if include_meta:
                rec.update({"line_count": len(lines), "source_file": source_name})
            out.append(rec)
        return out[:max_rec] if max_rec else out

    if mode == "fixed_window":
        body = "\n".join(ln.strip() if trim_ws else ln for ln in lines if (ln.strip() or not skip_empty)).strip()
        step = max(1, chunk_size - chunk_overlap)
        for idx, start in enumerate(range(0, len(body), step)):
            ch = body[start:start + chunk_size]
            if ch.strip() and pass_rx(ch):
                rec = {"text": ch}
                if include_meta:
                    rec.update({"chunk_index": idx, "char_start": start, "char_end": start + len(ch), "source_file": source_name})
                out.append(rec)
                if max_rec and len(out) >= max_rec:
                    return out
            if start + chunk_size >= len(body):
                break
        return out

    if mode == "paragraph":
        paras, buf = [], []
        for ln in lines:
            s = ln.strip() if trim_ws else ln
            if not s.strip():
                if buf:
                    paras.append("\n".join(buf)); buf = []
            else:
                buf.append(s)
        if buf:
            paras.append("\n".join(buf))
        for idx, pt in enumerate(paras, 1):
            if pass_rx(pt):
                rec = {"text": pt}
                if include_meta:
                    rec.update({"paragraph_index": idx, "source_file": source_name})
                out.append(rec)
                if max_rec and len(out) >= max_rec:
                    return out
        return out

    if mode == "by_heading":
        sections, stack, cur_h, cur_lvl, cur_lines = [], [], "", 0, []
        def _flush():
            body = "\n".join(cur_lines).strip()
            if (body or cur_h) and (body or not skip_empty):
                sections.append({"heading": cur_h, "heading_level": cur_lvl, "section_path": " > ".join(stack) if stack else cur_h, "body": body})
        for ln in lines:
            m = re.match(r"^(#{1,6})\s+(.+)$", ln.strip())
            if m:
                _flush()
                cur_lvl, cur_h, cur_lines = len(m.group(1)), m.group(2).strip(), []
                stack = stack[:cur_lvl - 1] + [cur_h]
            else:
                cur_lines.append(ln.strip() if trim_ws else ln)
        _flush()
        for sec in sections:
            full_s = f"{'#' * sec['heading_level']} {sec['heading']}\n{sec['body']}".strip() if sec["heading"] else sec["body"]
            if pass_rx(full_s):
                rec = {"text": sec["body"] or sec["heading"]}
                if include_meta:
                    rec.update({"heading": sec["heading"], "heading_level": sec["heading_level"], "section_path": sec["section_path"], "source_file": source_name})
                out.append(rec)
                if max_rec and len(out) >= max_rec:
                    return out
        return out

    if mode == "log_entries":
        entries, cur = [], None
        for idx, raw_ln in enumerate(lines, skip_leading + 1):
            s = raw_ln.strip() if trim_ws else raw_ln
            if skip_empty and not s.strip():
                continue
            m = _LOG_RE.match(s)
            if m:
                if cur: entries.append(cur)
                lvl = (m.group("level") or m.group("level2") or "INFO").upper()
                cur = {"timestamp": m.group("timestamp"), "level": lvl, "component": (m.group("component") or "").strip(), "message": m.group("message").strip(), "line_number": idx, "extra": []}
            elif cur is not None:
                cur["extra"].append(s)
            else:
                entries.append({"timestamp": "", "level": "INFO", "component": "", "message": s, "line_number": idx, "extra": []})
        if cur: entries.append(cur)
        for ent in entries:
            if allowed_lvls and ent["level"] not in allowed_lvls:
                continue
            msg = "\n".join([ent["message"]] + ent["extra"]).strip()
            if pass_rx(msg):
                rec = {"timestamp": ent["timestamp"], "level": ent["level"], "component": ent["component"], "message": msg}
                if include_meta:
                    rec.update({"line_number": ent["line_number"], "source_file": source_name})
                out.append(rec)
                if max_rec and len(out) >= max_rec:
                    return out
        return out

    for idx, raw_ln in enumerate(lines, skip_leading + 1):
        s = raw_ln.strip() if trim_ws else raw_ln
        if (s.strip() or not skip_empty) and pass_rx(s):
            rec = {"text": s}
            if include_meta:
                rec.update({"line_number": idx, "source_file": source_name})
            out.append(rec)
            if max_rec and len(out) >= max_rec:
                return out
    return out
