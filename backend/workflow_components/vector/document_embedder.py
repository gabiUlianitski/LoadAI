import asyncio, csv, json
from pathlib import Path
from typing import Any, AsyncIterator, Dict, List, Optional
import numpy as np
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component
from .common import connector_summary, embedding_model_for, model_summary, positive_int, vector_preview

def _chunk_text(text: str, chunk_size: int, overlap: int) -> List[str]:
    clean = " ".join((text or "").split())
    if not clean:
        return []
    if len(clean) <= chunk_size:
        return [clean]
    step = max(1, chunk_size - min(overlap, chunk_size // 2))
    chunks: List[str] = []
    for start in range(0, len(clean), step):
        piece = clean[start : start + chunk_size].strip()
        if len(piece) >= 15:
            chunks.append(piece)
        if start + chunk_size >= len(clean):
            break
    return chunks

def _resolve_file(cfg: Dict[str, Any]) -> Optional[Path]:
    folder = str(cfg.get("directory") or cfg.get("folder_path") or cfg.get("base_path") or "").strip()
    pat = str(cfg.get("file_pattern") or cfg.get("filename") or cfg.get("source_file") or "").strip()
    if folder and Path(folder).is_dir():
        if pat and not any(ch in pat for ch in "*?[]") and not pat.startswith("re:"):
            cand = Path(folder) / pat
            if cand.exists():
                return cand
        return Path(folder)
    raw = str(cfg.get("file_path") or cfg.get("path") or folder or "").strip()
    if not raw:
        return None
    p = Path(raw)
    if p.exists():
        return p
    base = Path(__file__).resolve().parents[3]
    return next((m for m in base.rglob(p.name) if ".venv" not in m.parts and "node_modules" not in m.parts), None)
def _row_to_text(row: Any, text_column: str) -> str:
    if isinstance(row, str):
        return row
    if isinstance(row, dict):
        if text_column and row.get(text_column):
            return str(row[text_column])
        for key in ("text", "content", "support_passage", "passage", "answer", "body", "description", "user_query"):
            if row.get(key):
                return str(row[key])
        return " | ".join(f"{k}: {v}" for k, v in row.items() if v not in (None, ""))
    return str(row)

def _extract_file_records(file_path: Path, text_column: str, max_records: Optional[int]) -> List[Dict[str, Any]]:
    suffix = file_path.suffix.lower()
    records: List[Dict[str, Any]] = []
    if suffix == ".pdf":
        from pypdf import PdfReader
        for page_no, page in enumerate(PdfReader(str(file_path)).pages, 1):
            txt = (page.extract_text() or "").strip()
            if txt:
                records.append({"id": f"{file_path.stem}_p{page_no}", "text": txt, "page": page_no, "file": file_path.name})
            if max_records and len(records) >= max_records:
                break
    elif suffix in (".json", ".jsonl"):
        raw = file_path.read_text(encoding="utf-8-sig").strip()
        try:
            payload = json.loads(raw)
            if isinstance(payload, dict):
                payload = payload.get("data") or payload.get("rows") or payload.get("items") or [payload]
            items = payload if isinstance(payload, list) else [payload]
        except json.JSONDecodeError:
            items = [json.loads(ln) for ln in raw.splitlines() if ln.strip()]
        for idx, obj in enumerate(items, 1):
            txt = _row_to_text(obj, text_column)
            if txt.strip():
                rid = str(obj.get("id") or f"{file_path.stem}_{idx}") if isinstance(obj, dict) else f"{file_path.stem}_{idx}"
                records.append({"id": rid, "text": txt, "row": idx, "file": file_path.name})
            if max_records and len(records) >= max_records:
                break
    elif suffix == ".csv":
        with open(file_path, "r", encoding="utf-8-sig", newline="") as f:
            for idx, row in enumerate(csv.DictReader(f), 1):
                txt = _row_to_text(row, text_column)
                if txt.strip():
                    records.append({"id": str(row.get("id") or f"{file_path.stem}_{idx}"), "text": txt, "row": idx, "file": file_path.name})
                if max_records and len(records) >= max_records:
                    break
    else:
        txt = file_path.read_text(encoding="utf-8-sig", errors="ignore").strip()
        if txt:
            records.append({"id": file_path.stem, "text": txt, "file": file_path.name})
    return records
async def _extract_rdb_records(connector: Dict[str, Any], table_or_query: str, text_column: str, max_records: Optional[int]) -> List[Dict[str, Any]]:
    from vector_pipeline.io import ConnectorIOError, quote_ident
    from vector_pipeline.pgconn import close_connection, pg_connect
    if connector.get("provider") != "postgresql":
        raise ConnectorIOError(f"Relational provider '{connector.get('provider')}' embedding is not enabled yet")
    sql_input = (table_or_query or connector["config"].get("table") or connector["config"].get("collection") or "").strip()
    if not sql_input:
        raise ConnectorIOError("Specify a Table Name or SELECT query in Text Column / Table")
    limit_clause = f" LIMIT {int(max_records)}" if max_records else ""
    query = sql_input if sql_input.lower().startswith("select ") else f"SELECT * FROM {quote_ident(sql_input)}{limit_clause}"
    conn = await pg_connect(connector)
    try:
        rows = await conn.fetch(query)
    finally:
        await close_connection(conn)
    records: List[Dict[str, Any]] = []
    for idx, r in enumerate(rows, 1):
        d = dict(r)
        txt = str(d[text_column]) if (text_column and d.get(text_column)) else " | ".join(
            f"{k}: {v}" for k, v in d.items() if v not in (None, "") and not isinstance(v, (bytes, memoryview))
        )
        if txt.strip():
            records.append({"id": str(d.get("id") or f"row_{idx}"), "text": txt, "row": idx})
    return records

@register_component
class DocumentEmbedderComponent(BaseComponent):
    component_type = "document-embedder"
    category = "ai_transformation"
    name = "Document Embedder"
    description = "Chunk & embed raw PDF, JSON, CSV, or DB records into a Vector Stream"
    icon = "🧬"
    config_tabs = [{"id": "basic", "label": "Model"}, {"id": "chunking", "label": "Chunking"}]
    config_fields = [
        ConfigField(name="embedding_model_id", label="Embedding Model", type=FieldType.MODEL, required=True, tab="basic"),
        ConfigField(name="chunk_size", label="Chunk Size (chars)", type=FieldType.NUMBER, default=500, tab="chunking"),
        ConfigField(name="chunk_overlap", label="Chunk Overlap (chars)", type=FieldType.NUMBER, default=80, tab="chunking"),
        ConfigField(name="batch_size", label="Batch Size", type=FieldType.NUMBER, default=64, tab="chunking"),
    ]
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        import hashlib
        from vector_pipeline.embeddings import embed_texts_sync
        from vector_pipeline.connectors import load_connector
        from vector_pipeline.io import ConnectorIOError, VectorBatch
        from vector_pipeline.streams import VectorStream, register_stream

        upstream_records: List[Dict[str, Any]] = []
        raw_in = inputs or {}
        if isinstance(raw_in, dict):
            candidates = raw_in.get("records") or raw_in.get("rows") or raw_in.get("items") or raw_in.get("data")
            if isinstance(candidates, dict):
                candidates = candidates.get("records") or candidates.get("rows") or candidates.get("items") or candidates.get("data")
            if isinstance(candidates, list):
                for idx, item in enumerate(candidates, 1):
                    txt = _row_to_text(item, str(config.get("text_column") or "").strip())
                    if txt.strip():
                        raw_pk = (item.get("id") or item.get("_id") or item.get("uuid") or item.get("doc_id")) if isinstance(item, dict) else None
                        if raw_pk not in (None, ""):
                            rid = str(raw_pk).strip()
                        else:
                            norm_txt = " ".join(txt.split())
                            rid = "doc_" + hashlib.sha256(norm_txt.encode("utf-8")).hexdigest()[:24]
                        rec = {"id": rid, "text": txt, "row": idx}
                        if isinstance(item, dict):
                            for k, v in item.items():
                                if k not in ("id", "text", "vector", "embedding") and v is not None:
                                    rec[k] = v
                        upstream_records.append(rec)
            elif isinstance(raw_in.get("text"), str) and raw_in["text"].strip():
                upstream_records.append({"id": str(raw_in.get("id") or "up_1"), "text": raw_in["text"].strip()})

        connector = await load_connector(config.get("connector_id")) if config.get("connector_id") else None
        if connector is None and not upstream_records:
            return ExecutionResult(success=False, error="Connect an upstream data source node or select a Raw Data Connector")
        model_ref = config.get("embedding_model_id")
        if not model_ref:
            return ExecutionResult(success=False, error="Select an Embedding Model")
        from vector_pipeline.embedding_models import load_model
        model_info = await load_model(model_ref)
        if model_info is None:
            return ExecutionResult(success=False, error=f"Embedding model '{model_ref}' not found")
        model_path = (model_info or {}).get("model_id") or str(model_ref)

        chunk_size = max(100, positive_int(config.get("chunk_size"), 500))
        chunk_overlap = max(0, positive_int(config.get("chunk_overlap"), 80))
        batch_size = max(1, positive_int(config.get("batch_size"), 64))
        max_records = positive_int(config.get("max_records"), 0) or None
        text_col = str(config.get("text_column") or "").strip()

        if upstream_records:
            records = upstream_records[:max_records] if max_records else upstream_records
            if connector is None:
                connector = {"id": "upstream", "name": "Upstream Source", "provider": "upstream", "category": "upstream", "config": {}}
        else:
            try:
                if connector["category"] in ("file", "storage"):
                    fpath = _resolve_file(connector["config"])
                    if not fpath or not fpath.exists():
                        return ExecutionResult(success=False, error=f"Source file for '{connector['name']}' not found")
                    records = await asyncio.to_thread(_extract_file_records, fpath, text_col, max_records)
                elif connector["category"] == "rdb":
                    records = await _extract_rdb_records(connector, text_col, text_col, max_records)
                else:
                    return ExecutionResult(success=False, error=f"Unsupported category '{connector['category']}'")
            except Exception as exc:
                return ExecutionResult(success=False, error=f"{exc.__class__.__name__}: {exc}")

        org_scope = str(raw_in.get("_org_id") or "default")
        proj_scope = str(raw_in.get("_project_id") or "default")
        chunk_items: List[Dict[str, Any]] = []
        for rec in records:
            pieces = _chunk_text(rec["text"], chunk_size, chunk_overlap)
            for c_idx, piece in enumerate(pieces):
                base_id = f"{org_scope}:{proj_scope}:{rec['id']}"
                cid = f"{base_id}:c{c_idx}" if len(pieces) > 1 else base_id
                pl = {k: v for k, v in rec.items() if k not in ("id", "text")}
                pl.update({"text": piece, "source": connector["name"], "chunk_index": c_idx})
                chunk_items.append({"id": cid, "text": piece, "payload": pl})
        if not chunk_items:
            return ExecutionResult(success=False, error=f"No text chunks extracted from '{connector['name']}'")

        target_dims = (model_info or {}).get("dimensions")
        sample_vec = await asyncio.to_thread(embed_texts_sync, model_path, [chunk_items[0]["text"]], target_dims, batch_size)
        dimensions = int(sample_vec.shape[1])

        class EmbeddedDocumentStream(VectorStream):
            async def batches(self) -> AsyncIterator[VectorBatch]:
                items = chunk_items[: self.limit] if self.limit else chunk_items
                for start in range(0, len(items), self.batch_size):
                    sl = items[start : start + self.batch_size]
                    vecs = await asyncio.to_thread(embed_texts_sync, model_path, [x["text"] for x in sl], dimensions, self.batch_size)
                    mat = np.asarray(vecs, dtype=np.float32)
                    for engine, normalize in self.projections:
                        mat = engine.project(mat, normalize=normalize)
                    yield VectorBatch([x["id"] for x in sl], mat, [x["payload"] for x in sl])

        stream = EmbeddedDocumentStream(source=connector, batch_size=batch_size, dimensions=dimensions, lineage=[connector["name"]])
        register_stream(stream)
        prev = await stream.peek(min(5, len(chunk_items)))
        return ExecutionResult(
            success=True,
            data={"stream_id": stream.id, **connector_summary(connector), **model_summary(model_info), "dimensions": dimensions, "records_read": len(records), "chunks_prepared": len(chunk_items), "sample": vector_preview(prev.ids, prev.vectors) if prev else []},
            logs=[f"Prepared {len(chunk_items)} chunks from {len(records)} records in '{connector['name']}' ({dimensions}D)"],
        )
