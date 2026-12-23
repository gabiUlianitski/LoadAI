"""
Read domain training data from a saved File connector for the VectorVault Trainer.

Supported files: .csv, .json (a list of records, or an object holding one), .jsonl.
Each record is a dict; the Trainer needs either a text column (embedded here with both models)
or a pair of pre-embedded vector columns (JSON arrays / "[0.1, 0.2]" / "0.1,0.2" strings).
"""
import csv
import io
import itertools
import json
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional, Tuple

import numpy as np

from .io import ConnectorIOError, file_extension, file_location, parse_vector

TRAINABLE_EXTENSIONS = (".csv", ".json", ".jsonl", ".pdf")
TEXT_COLUMN_CANDIDATES = ("text", "content")
MAX_CELL_BYTES = 10_000_000  # embeddings stored as text columns can be long


def file_path(connector: Dict[str, Any]) -> Tuple[Path, str]:
    """(local path, extension) of a File connector holding training data."""
    if connector["category"] not in ("file", "storage"):
        raise ConnectorIOError(f"'{connector['name']}' is a {connector['category']} connector - pick a File connector (.csv, .json, .jsonl)")
    location = file_location(connector)
    if location.startswith("s3://"):
        raise ConnectorIOError("The Trainer reads local files - S3 connectors are not supported yet")
    ext = file_extension(location)
    if ext not in TRAINABLE_EXTENSIONS:
        raise ConnectorIOError(f"Unsupported file type '{ext}' for training data (use {', '.join(TRAINABLE_EXTENSIONS)})")
    path = Path(location)
    if not path.is_file():
        raise ConnectorIOError(f"File not found: {location}")
    return path, ext


def _records(handle: io.TextIOBase, ext: str) -> Iterator[Dict[str, Any]]:
    if ext == ".csv":
        csv.field_size_limit(MAX_CELL_BYTES)
        yield from csv.DictReader(handle)
    elif ext == ".jsonl":
        for number, line in enumerate(handle, start=1):
            if not line.strip():
                continue
            try:
                record = json.loads(line)
            except json.JSONDecodeError as exc:
                raise ConnectorIOError(f"Line {number} is not valid JSON: {exc.msg}")
            yield record if isinstance(record, dict) else {"text": record}
    else:
        try:
            data = json.load(handle)
        except json.JSONDecodeError as exc:
            raise ConnectorIOError(f"The file is not valid JSON: {exc.msg} (line {exc.lineno})")
        if isinstance(data, dict):
            data = next((v for v in data.values() if isinstance(v, list)), [])
        for item in data:
            yield item if isinstance(item, dict) else {"text": item}


def read_records(connector: Dict[str, Any], limit: Optional[int] = None) -> List[Dict[str, Any]]:
    """Up to `limit` records of the file (blocking)."""
    path, ext = file_path(connector)
    if ext == ".pdf":
        from pypdf import PdfReader
        reader = PdfReader(str(path))
        out = []
        for pno, page in enumerate(reader.pages, 1):
            txt = " ".join((page.extract_text() or "").split())
            for s in range(0, len(txt), 450):
                ch = txt[s:s + 520].strip()
                if len(ch) > 25:
                    out.append({"text": ch, "page": pno})
                if limit and len(out) >= limit:
                    return out
        return out
    try:
        with open(path, "r", encoding="utf-8-sig", newline="") as handle:
            return list(itertools.islice(_records(handle, ext), limit))
    except UnicodeDecodeError:
        raise ConnectorIOError("The file is not UTF-8 text - save it as UTF-8 and try again")
    except csv.Error as exc:
        raise ConnectorIOError(f"The CSV could not be read: {exc}")


def columns_of(records: List[Dict[str, Any]]) -> List[str]:
    seen: Dict[str, None] = {}
    for record in records:
        for key in record:
            seen.setdefault(str(key), None)
    return list(seen)


def pick_text_column(columns: List[str], requested: Optional[str], connector: Optional[Dict[str, Any]] = None) -> str:
    """Requested column, else the connector's `text_column`, else 'text' / 'content'."""
    wanted = (requested or "").strip() or str(((connector or {}).get("config") or {}).get("text_column") or "").strip()
    if wanted:
        match = next((c for c in columns if c == wanted), None) or next((c for c in columns if c.lower() == wanted.lower()), None)
        if not match:
            raise ConnectorIOError(f"Text column '{wanted}' not found. Available columns: {', '.join(columns) or '(none)'}")
        return match
    for candidate in TEXT_COLUMN_CANDIDATES:
        match = next((c for c in columns if c.lower() == candidate), None)
        if match:
            return match
    raise ConnectorIOError(
        f"No text column found (looked for {' / '.join(TEXT_COLUMN_CANDIDATES)}). Set the Text Column. Available columns: {', '.join(columns) or '(none)'}"
    )


def _cell(record: Dict[str, Any], column: str) -> Any:
    if column in record:
        return record[column]
    lowered = column.lower()
    return next((v for k, v in record.items() if str(k).lower() == lowered), None)


def extract_texts(records: List[Dict[str, Any]], column: str) -> List[str]:
    """Non-empty texts of `column`; repeated texts are dropped (they add nothing to the fit)."""
    seen: set = set()
    texts: List[str] = []
    for record in records:
        value = _cell(record, column)
        text = value.strip() if isinstance(value, str) else ("" if value is None else str(value).strip())
        if text and text not in seen:
            seen.add(text)
            texts.append(text)
    return texts


def extract_vector_pairs(records: List[Dict[str, Any]], source_column: str, target_column: str) -> Tuple[np.ndarray, np.ndarray]:
    """(source matrix, target matrix) from two pre-embedded vector columns."""
    xs: List[List[float]] = []
    ys: List[List[float]] = []
    for index, record in enumerate(records):
        a, b = _cell(record, source_column), _cell(record, target_column)
        if a in (None, "") or b in (None, ""):
            continue
        try:
            xs.append(parse_vector(a))
            ys.append(parse_vector(b))
        except (ValueError, json.JSONDecodeError, ConnectorIOError) as exc:
            raise ConnectorIOError(f"Row {index + 1}: could not parse a vector ({exc})")
    if not xs:
        raise ConnectorIOError(f"No rows have both '{source_column}' and '{target_column}' filled in")
    try:
        return np.asarray(xs, dtype=np.float32), np.asarray(ys, dtype=np.float32)
    except ValueError:
        raise ConnectorIOError("The vector columns contain vectors of different sizes")
