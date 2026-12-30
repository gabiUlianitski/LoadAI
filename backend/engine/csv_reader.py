from __future__ import annotations
import csv
import io
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


def _resolve_delim(raw: Any) -> str:
    s = str(raw if raw is not None else ",")
    if s in ("\\t", "tab", "TAB"):
        return "\t"
    if s in ("\\s", "space", "SPACE"):
        return " "
    return s[0] if s else ","


def _resolve_quote(raw: Any) -> Optional[str]:
    if raw is None:
        return '"'
    s = str(raw)
    if s.lower() in ("none", "off", "false", ""):
        return None
    return s[0]


def _resolve_escape(raw: Any) -> Optional[str]:
    if not raw:
        return None
    s = str(raw).strip()
    if s.lower() in ("none", "double", ""):
        return None
    return s[0]


def parse_csv_text(
    text: str,
    *,
    delimiter: str = ",",
    has_header: bool = True,
    custom_headers: Optional[List[str]] = None,
    quotechar: Optional[str] = '"',
    escapechar: Optional[str] = None,
    skip_rows: int = 0,
    skip_empty_lines: bool = True,
    trim_whitespace: bool = False,
    comment_char: str = "",
    bad_line_mode: str = "lenient",
    decimal_separator: str = ".",
    null_tokens: Optional[List[str]] = None,
    max_rec: Optional[int] = None,
    collect_stats: bool = False,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    delim = _resolve_delim(delimiter)
    qchar = _resolve_quote(quotechar)
    echar = _resolve_escape(escapechar)
    mode = (bad_line_mode or "lenient").strip().lower()
    dec_sep = (decimal_separator or ".").strip()
    null_set = {t.strip() for t in (null_tokens or []) if t is not None and t.strip() != ""}
    c_prefixes = [p.strip() for p in str(comment_char or "").split(",") if p.strip()]

    lines = text.splitlines(keepends=True)
    if skip_rows and skip_rows > 0:
        lines = lines[int(skip_rows):]
    if c_prefixes:
        lines = [ln for ln in lines if not any(ln.lstrip().startswith(cp) for cp in c_prefixes)]
    if skip_empty_lines:
        lines = [ln for ln in lines if ln.strip() != ""]

    cleaned_text = "".join(lines)
    if not cleaned_text.strip():
        return [], {"total_parsed": 0, "skipped_rows": 0, "ragged_rows": 0, "warnings": []}

    reader_kwargs: Dict[str, Any] = {
        "delimiter": delim,
        "doublequote": True,
    }
    if qchar is None:
        reader_kwargs["quoting"] = csv.QUOTE_NONE
    else:
        reader_kwargs["quotechar"] = qchar
        reader_kwargs["quoting"] = csv.QUOTE_MINIMAL
    if echar:
        reader_kwargs["escapechar"] = echar

    fp = io.StringIO(cleaned_text)
    raw_rows: List[List[str]] = []
    warnings: List[str] = []
    ragged_count = 0
    skipped_count = 0

    try:
        reader = csv.reader(fp, **reader_kwargs)
        for idx, row in enumerate(reader, 1):
            if skip_empty_lines and (not row or all(c.strip() == "" for c in row)):
                skipped_count += 1
                continue
            raw_rows.append(row)
    except csv.Error as exc:
        if mode == "strict":
            raise ValueError(f"CSV parse error: {exc}") from exc
        warnings.append(f"Recovered from CSV quote error ({exc}); fell back to line-split mode")
        raw_rows = []
        for ln in cleaned_text.splitlines():
            if skip_empty_lines and not ln.strip():
                skipped_count += 1
                continue
            raw_rows.append(ln.split(delim))

    if not raw_rows:
        return [], {"total_parsed": 0, "skipped_rows": skipped_count, "ragged_rows": 0, "warnings": warnings}

    if has_header:
        hdr_raw = raw_rows[0]
        data_rows = raw_rows[1:]
        seen_names: Dict[str, int] = {}
        headers: List[str] = []
        for i, h in enumerate(hdr_raw):
            base = (h.strip() if trim_whitespace else h).strip() or f"col_{i + 1}"
            if base in seen_names:
                seen_names[base] += 1
                base = f"{base}_{seen_names[base]}"
            else:
                seen_names[base] = 1
            headers.append(base)
    else:
        data_rows = raw_rows
        max_w = max((len(r) for r in data_rows), default=0)
        provided = [h.strip() for h in (custom_headers or []) if h and h.strip()]
        headers = [provided[i] if i < len(provided) else f"col_{i + 1}" for i in range(max_w)]

    expected_len = len(headers)
    num_comma_rx = re.compile(r"^[+-]?\d+(?:,\d+)+$")
    out: List[Dict[str, Any]] = []

    def _norm_cell(val: str) -> Any:
        v = val.strip() if trim_whitespace else val
        if v in null_set:
            return None
        if dec_sep == "," and v and num_comma_rx.match(v) and v.count(",") == 1:
            return v.replace(",", ".")
        return v

    for r_idx, row in enumerate(data_rows, 1):
        if len(row) != expected_len:
            ragged_count += 1
            if mode == "strict":
                raise ValueError(f"Row {r_idx} has {len(row)} columns, expected {expected_len}")
            if mode == "skip":
                skipped_count += 1
                continue
        rec: Dict[str, Any] = {}
        for i, col_name in enumerate(headers):
            rec[col_name] = _norm_cell(row[i]) if i < len(row) else None
        if len(row) > expected_len and mode == "lenient":
            rec["_extra_columns"] = [_norm_cell(x) for x in row[expected_len:]]
        out.append(rec)
        if max_rec and len(out) >= max_rec:
            break

    if ragged_count and mode == "lenient":
        warnings.append(f"{ragged_count} row(s) had mismatched column counts (padded/captured in _extra_columns)")
    if skipped_count:
        warnings.append(f"{skipped_count} empty/malformed row(s) skipped")

    stats = {
        "total_parsed": len(out),
        "skipped_rows": skipped_count,
        "ragged_rows": ragged_count,
        "headers": headers,
        "warnings": warnings,
    }
    return out, stats


def load_csv_file_records(
    file_path: Path,
    *,
    encoding: str = "utf-8-sig",
    max_rec: Optional[int] = None,
    csv_opts: Optional[Dict[str, Any]] = None,
    collect_stats: bool = False,
) -> Tuple[List[Dict[str, Any]], Dict[str, Any]]:
    opts = csv_opts or {}
    enc = (encoding or "utf-8-sig").strip()
    try:
        raw_text = file_path.read_text(encoding=enc)
    except UnicodeDecodeError:
        raw_text = file_path.read_text(encoding="utf-8", errors="replace")

    custom_hdrs = opts.get("custom_headers")
    if isinstance(custom_hdrs, str):
        custom_hdrs = [x.strip() for x in custom_hdrs.split(",") if x.strip()]

    null_toks = opts.get("null_tokens")
    if isinstance(null_toks, str):
        null_toks = [x.strip() for x in null_toks.split(",") if x.strip()]

    return parse_csv_text(
        raw_text,
        delimiter=str(opts.get("delimiter") if opts.get("delimiter") is not None else ","),
        has_header=bool(opts.get("has_header", True)),
        custom_headers=custom_hdrs if isinstance(custom_hdrs, list) else None,
        quotechar=opts.get("quotechar", '"'),
        escapechar=opts.get("escapechar"),
        skip_rows=int(opts.get("skip_rows") or 0),
        skip_empty_lines=bool(opts.get("skip_empty_lines", True)),
        trim_whitespace=bool(opts.get("trim_whitespace", False)),
        comment_char=str(opts.get("comment_char") or ""),
        bad_line_mode=str(opts.get("bad_line_mode") or "lenient"),
        decimal_separator=str(opts.get("decimal_separator") or "."),
        null_tokens=null_toks if isinstance(null_toks, list) else None,
        max_rec=max_rec,
        collect_stats=collect_stats,
    )
