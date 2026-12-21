"""
Vector Target Component
Bulk-upserts a vector stream into a saved DB / file connector
"""
import time
from typing import Any, Dict

from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component
from .common import as_bool, connector_summary, embedding_model_for, merge_node_connector, model_summary


@register_component
class VectorTargetComponent(BaseComponent):
    component_type = "vector-target"
    category = "vector"
    name = "Vector Target"
    description = "Bulk-upsert vectors into a DB / file connector"
    icon = "📤"

    config_tabs = [
        {"id": "basic", "label": "Target"},
    ]

    config_fields = [
        ConfigField(
            name="connector_id",
            label="Target Connector",
            type=FieldType.CONNECTOR,
            connector_categories=["db", "file"],
            required=True,
            help_text="Saved database or file connector (Connectors page)",
            tab="basic",
        ),
        ConfigField(
            name="embedding_model_id",
            label="Embedding Model",
            type=FieldType.MODEL,
            help_text="Model space of the target vectors (Embedding Models page). A connected VectorVault Projector projects into it",
            tab="basic",
        ),
        ConfigField(
            name="create_if_missing",
            label="Create table / collection if missing",
            type=FieldType.BOOLEAN,
            default=True,
            help_text="pgvector table, Qdrant collection or SQLite table",
            tab="basic",
        ),
    ]

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        from vector_pipeline.connectors import load_connector
        from vector_pipeline.io import ConnectorIOError, make_writer
        from vector_pipeline.streams import get_stream, resolve_stream_id

        stream = get_stream(resolve_stream_id(inputs))
        if stream is None:
            return ExecutionResult(success=False, error="No vector stream in the input - connect a Vector Source (and optionally a projector) first")

        connector = await load_connector(config.get("connector_id"))
        if connector is None:
            return ExecutionResult(success=False, error="Target connector not found - pick one on the Connectors page")
        if connector["category"] not in ("db", "file"):
            return ExecutionResult(success=False, error=f"'{connector['name']}' is a {connector['category']} connector, not a DB / file connector")
        connector = merge_node_connector(connector, config)
        declared = connector["dimensions"]
        if declared and int(declared) != stream.dimensions:
            return ExecutionResult(
                success=False,
                error=f"Target '{connector['name']}' expects {declared}D vectors but the stream is {stream.dimensions}D",
            )
        model, error = await embedding_model_for(config.get("embedding_model_id"), stream.dimensions, f"Target '{connector['name']}'")
        if error:
            return ExecutionResult(success=False, error=error)

        started = time.perf_counter()
        written = batches = 0
        try:
            mapping = getattr(stream, "target_mapping", None) or {}
            cfg_merged = dict(connector.get("config") or {})
            if mapping.get("id"):
                cfg_merged["id_column"] = mapping["id"]
            if mapping.get("vector") and connector.get("provider") != "qdrant":
                cfg_merged["vector_column"] = mapping["vector"]
            if mapping.get("metadata"):
                cfg_merged["metadata_column"] = mapping["metadata"]
            connector = {**connector, "config": cfg_merged}
            connector.setdefault('config', {})['write_mode'] = str(config.get('write_mode') or 'append').strip().lower()
            writer = make_writer(connector, as_bool(config.get("create_if_missing"), True))
            try:
                await writer.open(stream.dimensions)
                async for batch in stream.batches():
                    await writer.write(batch)
                    written += len(batch.ids)
                    batches += 1
            finally:
                await writer.close()
        except ConnectorIOError as exc:
            return ExecutionResult(success=False, error=str(exc), data={"written": written})
        except Exception as exc:
            return ExecutionResult(success=False, error=f"{exc.__class__.__name__}: {exc}", data={"written": written})

        elapsed_ms = int((time.perf_counter() - started) * 1000)
        return ExecutionResult(
            success=True,
            data={
                "stream_id": stream.id,
                **connector_summary(connector),
                **model_summary(model),
                "written": written,
                "batches": batches,
                "dimensions": stream.dimensions,
                "lineage": stream.lineage,
                "elapsed_ms": elapsed_ms,
            },
            logs=[f"Upserted {written} vectors in {batches} batches into {connector['name']} ({elapsed_ms} ms)"],
        )
