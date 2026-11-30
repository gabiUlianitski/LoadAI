import asyncio
from typing import Any, Dict, List
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component
from .common import connector_summary, positive_int
from .document_embedder import _extract_file_records, _extract_rdb_records, _resolve_file

@register_component
class RawDataSourceComponent(BaseComponent):
    component_type = "raw-data-source"
    category = "vector"
    name = "Raw Data Source"
    description = "Read raw rows or documents from a file, storage, or relational DB connector"
    icon = "📄"
    config_tabs = [{"id": "basic", "label": "Source"}]
    config_fields = [
        ConfigField(name="connector_id", label="Raw Data Connector", type=FieldType.CONNECTOR, connector_categories=["file", "storage", "rdb"], required=True, tab="basic"),
        ConfigField(name="max_records", label="Max Source Records (0 = all)", type=FieldType.NUMBER, default=0, tab="basic"),
    ]
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        from vector_pipeline.connectors import load_connector
        connector = await load_connector(config.get("connector_id"))
        if connector is None:
            return ExecutionResult(success=False, error="Raw data connector not found")
        max_records = positive_int(config.get("max_records"), 0) or None
        try:
            if connector["category"] in ("file", "storage"):
                fpath = _resolve_file(connector["config"])
                if not fpath or not fpath.exists():
                    return ExecutionResult(success=False, error=f"Source file for '{connector['name']}' not found")
                records: List[Dict[str, Any]] = await asyncio.to_thread(_extract_file_records, fpath, "", max_records)
            elif connector["category"] == "rdb":
                records = await _extract_rdb_records(connector, "", "", max_records)
            else:
                return ExecutionResult(success=False, error=f"Unsupported category '{connector['category']}'")
        except Exception as exc:
            return ExecutionResult(success=False, error=f"{exc.__class__.__name__}: {exc}")
        return ExecutionResult(
            success=True,
            data={"records": records, "records_read": len(records), **connector_summary(connector), "sample": records[:3]},
            logs=[f"Loaded {len(records)} raw records from '{connector['name']}'"],
        )
