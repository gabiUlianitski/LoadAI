"""
Vector Source Component
Streams vectors from a saved DB / file connector
"""
from typing import Any, Dict

from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component
from .common import connector_summary, embedding_model_for, merge_node_connector, model_summary, positive_int, vector_preview


@register_component
class VectorSourceComponent(BaseComponent):
    component_type = "vector-source"
    category = "vector"
    name = "Vector Source"
    description = "Stream vectors from a DB / file connector"
    icon = "📥"

    config_tabs = [
        {"id": "basic", "label": "Source"},
        {"id": "advanced", "label": "Advanced"},
    ]

    config_fields = [
        ConfigField(
            name="connector_id",
            label="Source Connector",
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
            help_text="Model that produced these vectors (Embedding Models page). Used by a connected VectorVault Projector",
            tab="basic",
        ),
        ConfigField(
            name="batch_size",
            label="Batch Size",
            type=FieldType.NUMBER,
            default=5000,
            help_text="Vectors per streamed batch (memory-safe)",
            tab="basic",
        ),
        ConfigField(
            name="max_vectors",
            label="Max Vectors",
            type=FieldType.NUMBER,
            default=0,
            help_text="0 = stream everything",
            tab="advanced",
        ),
    ]

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        from vector_pipeline.connectors import load_connector
        from vector_pipeline.io import ConnectorIOError
        from vector_pipeline.streams import VectorStream, register_stream

        connector = await load_connector(config.get("connector_id"))
        if connector is None:
            return ExecutionResult(success=False, error="Source connector not found - pick one on the Connectors page")
        if connector["category"] not in ("db", "file"):
            return ExecutionResult(success=False, error=f"'{connector['name']}' is a {connector['category']} connector, not a DB / file connector")
        connector = merge_node_connector(connector, config)

        batch_size = positive_int(config.get("batch_size"), 5000)
        limit = positive_int(config.get("max_vectors"), 0) or None
        stream = VectorStream(source=connector, batch_size=batch_size, dimensions=0, limit=limit, lineage=[connector["name"]])
        try:
            # Read a small first batch to validate the source and learn its dimension.
            sample = await stream.peek(min(batch_size, 1000))
        except ConnectorIOError as exc:
            return ExecutionResult(success=False, error=str(exc))
        except Exception as exc:
            return ExecutionResult(success=False, error=f"{exc.__class__.__name__}: {exc}")
        if sample is None or not len(sample.ids):
            return ExecutionResult(success=False, error=f"Source '{connector['name']}' contains no vectors")

        stream.dimensions = int(sample.vectors.shape[1])
        model, error = await embedding_model_for(config.get("embedding_model_id"), stream.dimensions, f"Source '{connector['name']}'")
        if error:
            return ExecutionResult(success=False, error=error)
        register_stream(stream)
        return ExecutionResult(
            success=True,
            data={
                "stream_id": stream.id,
                **connector_summary(connector),
                **model_summary(model),
                "dimensions": stream.dimensions,
                "batch_size": batch_size,
                "max_vectors": limit,
                "sample": vector_preview(sample.ids, sample.vectors),
            },
            logs=[f"Opened stream {stream.id} from {connector['name']} ({stream.dimensions}D, batch {batch_size})"],
        )
