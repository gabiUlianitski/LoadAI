import json
from typing import Any, AsyncIterator, Dict, List, Optional

from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component
from vector_pipeline.io import VectorBatch
from vector_pipeline.streams import VectorStream, get_stream, register_stream, resolve_stream_id


class MappedVectorStream(VectorStream):
    def __init__(self, upstream: VectorStream, mapping_cfg: Dict[str, Any]):
        super().__init__(
            source=getattr(upstream, "source", {"name": "mapped"}),
            batch_size=getattr(upstream, "batch_size", 64),
            dimensions=((upstream.dimensions if upstream is not None else None) if upstream is not None else 0),
            lineage=[*getattr(upstream, "lineage", []), "Field Mapper"],
            id=f"vs_map_{(upstream.id if upstream is not None else None)}",
        )
        self._upstream = upstream
        self._cfg = mapping_cfg

    def _transform_payload(self, raw_id: str, payload: Optional[Dict[str, Any]]) -> Dict[str, Any]:
        src = dict(payload) if isinstance(payload, dict) else {}
        out: Dict[str, Any] = {}

        text_col = (self._cfg.get("text_target_field") or "content").strip()
        meta_col = (self._cfg.get("metadata_target_field") or "").strip()

        text_val = src.get("text") or src.get("content") or ""
        if text_col:
            out[text_col] = text_val

        raw_pairs = self._cfg.get("field_mappings") or ""
        parsed_pairs: Dict[str, str] = {}
        if isinstance(raw_pairs, dict):
            parsed_pairs = {str(k).strip(): str(v).strip() for k, v in raw_pairs.items() if str(k).strip() and str(v).strip()}
        elif isinstance(raw_pairs, str) and raw_pairs.strip():
            s = raw_pairs.strip()
            if s.startswith("{"):
                try:
                    parsed_pairs = {str(k).strip(): str(v).strip() for k, v in json.loads(s).items() if str(k).strip() and str(v).strip()}
                except Exception:
                    pass
            else:
                for line in s.replace(",", "\n").splitlines():
                    for sep in ("->", ":", "="):
                        if sep in line:
                            left, right = line.split(sep, 1)
                            if left.strip() and right.strip():
                                parsed_pairs[left.strip()] = right.strip()
                            break

        for src_key, dst_key in parsed_pairs.items():
            if src_key == "id":
                out[dst_key] = raw_id
            elif src_key in src:
                out[dst_key] = src[src_key]

        meta_bundle = {k: v for k, v in src.items() if k not in ("text", "content")}
        meta_bundle["chunk_id"] = str(raw_id)
        if meta_col:
            out[meta_col] = meta_bundle

        out["_mapped_explicit"] = True
        return out

    async def batches(self) -> AsyncIterator[VectorBatch]:
        id_src_field = (self._cfg.get("id_source_field") or "id").strip()
        async for batch in self._upstream.batches():
            payloads = batch.payloads or [{} for _ in batch.ids]
            new_ids: List[str] = []
            new_payloads: List[Dict[str, Any]] = []
            for raw_id, pl in zip(batch.ids, payloads):
                p_dict = pl if isinstance(pl, dict) else {}
                mapped_id = str(p_dict.get(id_src_field)) if (id_src_field != "id" and p_dict.get(id_src_field) is not None) else str(raw_id)
                new_ids.append(mapped_id)
                new_payloads.append(self._transform_payload(mapped_id, p_dict))
            yield VectorBatch(ids=new_ids, vectors=batch.vectors, payloads=new_payloads)


@register_component
class VectorFieldMapperComponent(BaseComponent):
    component_type = "vector-field-mapper"
    category = "ai_transformation"
    name = "Field Mapper"
    description = "Map input fields (id, text, file, page, metadata) to exact target database column names"
    icon = "??"
    config_tabs = [{"id": "basic", "label": "Field Mapping"}]
    config_fields = [
        ConfigField(
            name="id_source_field",
            label="Source ID Field",
            type=FieldType.TEXT,
            required=False,
            default="id",
            placeholder="id (or a metadata key like chunk_id)",
            help_text="Input field used as the record ID sent to the target primary key.",
            tab="basic",
        ),
        ConfigField(
            name="text_target_field",
            label="Target Text / Content Column",
            type=FieldType.TEXT,
            required=False,
            default="content",
            placeholder="content",
            help_text="Target column name that receives the document chunk text (e.g., content, text, body).",
            tab="basic",
        ),
        ConfigField(
            name="metadata_target_field",
            label="Target Metadata Column (optional)",
            type=FieldType.TEXT,
            required=False,
            default="",
            placeholder="metadata (leave blank if table has no metadata column)",
            help_text="JSONB column name to store extra metadata (file, page, chunk_index).",
            tab="basic",
        ),
        ConfigField(
            name="field_mappings",
            label="Custom Field Mappings (input -> target)",
            type=FieldType.TEXTAREA,
            required=False,
            default="",
            placeholder="file -> source_file\npage -> page_number",
            help_text="One mapping per line: input_field -> target_column",
            tab="basic",
        ),
    ]

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        stream_id = resolve_stream_id(inputs)
        if not stream_id:
            return ExecutionResult(success=False, error="No vector stream in the input - connect Generate Vectors or Vector Source first")
        upstream = get_stream(stream_id)
        if upstream is None:
            return ExecutionResult(success=False, error="Input vector stream expired - run the upstream node again")

        mapped_stream = MappedVectorStream(upstream, config or {})
        register_stream(mapped_stream)

        return ExecutionResult(
            success=True,
            output={
                "stream_id": mapped_stream.id,
                "dimensions": mapped_stream.dimensions,
                "text_target_field": (config.get("text_target_field") or "content").strip(),
                "metadata_target_field": (config.get("metadata_target_field") or "").strip() or None,
            },
        )
