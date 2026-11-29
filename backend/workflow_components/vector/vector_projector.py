"""
VectorVault Projector Component
Projects a vector stream from an old embedding model into a new model's space (X @ W, in RAM)

Models come from the embedding model registry (/api/models). Each side is resolved in order:
  1. the model picked in the node              (source_model_id / target_model_id)
  2. the model of the connected canvas node    (inherited_source_model_id from the Vector Source,
                                                 inherited_target_model_id from the Vector Target;
                                                 injected by the workflow runner)
  3. a model connector saved by older flows    (source_model_connector_id / target_model_connector_id)
  4. source only: auto-detect the one registered model with a matrix to the target for the stream's size
"""
from typing import Any, Dict, Optional, Tuple

from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component
from .common import as_bool, positive_int, resolve_model, vector_preview

LINKED_NODE = {"source": "Vector Source", "target": "Vector Target"}


@register_component
class VectorVaultProjectorComponent(BaseComponent):
    component_type = "vectorvault-projector"
    category = "ai_transformation"
    name = "VectorVault Projector"
    description = "Cross-model projection (X @ W) with quality metrics"
    icon = "🧬"

    config_tabs = [
        {"id": "models", "label": "Models"},
        {"id": "advanced", "label": "Advanced"},
    ]

    config_fields = [
        ConfigField(
            name="source_model_id",
            label="Source Embedding Model",
            type=FieldType.MODEL,
            help_text="Model that produced the input vectors. Empty = the Vector Source's model, else auto-detect",
            tab="models",
        ),
        ConfigField(
            name="target_model_id",
            label="Target Embedding Model",
            type=FieldType.MODEL,
            help_text="Model space to project into. Empty = the connected Vector Target's model",
            tab="models",
        ),
        ConfigField(
            name="normalize_output",
            label="L2-normalize output",
            type=FieldType.BOOLEAN,
            default=True,
            help_text="Unit-length vectors (recommended for cosine indexes)",
            tab="advanced",
        ),
        ConfigField(
            name="metrics_sample",
            label="Metrics Sample Size",
            type=FieldType.NUMBER,
            default=1000,
            help_text="Vectors used for Cosine Fidelity / Recall@10",
            tab="advanced",
        ),
    ]

    @staticmethod
    async def _resolve_model(config: Dict[str, Any], role: str) -> Tuple[Optional[Dict[str, Any]], str, Optional[str]]:
        """(model, where it came from, error) for role 'source' | 'target'."""
        return await resolve_model(config, role, LINKED_NODE[role], legacy_connectors=True)

    @staticmethod
    async def _detect_source_model(target: Dict[str, Any], dimensions: int) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
        """The one registered model whose matrix to `target` accepts `dimensions`-sized vectors."""
        from vector_pipeline.embedding_models import list_models
        from vector_pipeline.engine import calibration_source_dim, find_calibration, model_slugs

        matches = [
            m for m in await list_models()
            if m["model_id"] != target["model_id"]
            and calibration_source_dim(m["model_id"], target["model_id"]) == dimensions
        ]
        # Entries such as all-MiniLM-L6-v2 and sentence-transformers/all-MiniLM-L6-v2 share one matrix
        by_matrix = {find_calibration(m["model_id"], target["model_id"]): m for m in reversed(matches)}
        matches = list(by_matrix.values())
        if not matches:
            # No matrix exists yet (it will be calibrated on the fly): fall back to the registered models of that size
            by_slug = {
                model_slugs(m["model_id"])[-1]: m
                for m in reversed(await list_models())
                if m["dimensions"] == dimensions and model_slugs(m["model_id"])[-1] != model_slugs(target["model_id"])[-1]
            }
            matches = list(by_slug.values())
        if not matches:
            return None, (
                f"Could not detect the source embedding model: no registered {dimensions}D model other than the target. "
                f"Pick the Source Embedding Model in the node settings or on the connected Vector Source."
            )
        if len(matches) > 1:
            names = ", ".join(m["name"] for m in matches)
            return None, (
                f"Several registered models fit the {dimensions}D input ({names}). "
                f"Pick the Source Embedding Model in the node settings or on the connected Vector Source."
            )
        return matches[0], None

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        from vector_pipeline.calibration import CalibrationError, ensure_calibration
        from vector_pipeline.engine import VectorProjectionEngine
        from vector_pipeline.streams import get_stream, register_stream, resolve_stream_id

        stream = get_stream(resolve_stream_id(inputs))
        if stream is None:
            return ExecutionResult(success=False, error="No vector stream in the input - connect a Vector Source node first")

        target, target_origin, error = await self._resolve_model(config, "target")
        if error:
            return ExecutionResult(success=False, error=error)
        if target is None:
            return ExecutionResult(
                success=False,
                error="No target model - pick the Target Embedding Model, or set the Embedding Model of the connected Vector Target",
            )

        source, source_origin, error = await self._resolve_model(config, "source")
        if error:
            return ExecutionResult(success=False, error=error)
        if source is None:
            source, error = await self._detect_source_model(target, stream.dimensions)
            if error:
                return ExecutionResult(success=False, error=error)
            source_origin = f"auto-detected from {stream.dimensions}D input"

        if source["dimensions"] and int(source["dimensions"]) != stream.dimensions:
            return ExecutionResult(
                success=False,
                error=f"The input vectors are {stream.dimensions}D but the source model '{source['name']}' produces {source['dimensions']}D",
            )

        source_model, target_model = source["model_id"], target["model_id"]
        calibration_logs = []
        try:
            engine = VectorProjectionEngine.from_calibration(source_model, target_model)
        except FileNotFoundError:
            # No matrix yet: calibrate from DEFAULT_ANCHORS now and save it, so later runs just load it
            calibration_logs.append(f"No projection matrix for {source_model} -> {target_model}: calibrating on the built-in anchors...")
            try:
                path, info = await ensure_calibration(source, target)
            except CalibrationError as exc:
                return ExecutionResult(
                    success=False,
                    error=f"No projection matrix for {source_model} -> {target_model}, and automatic calibration failed: {exc}",
                )
            if info:
                calibration_logs.append(
                    f"Calibrated on {info['anchors']} anchors and saved {path.name} "
                    f"(validation cosine fidelity {info['cosine_fidelity']}, Recall@10 {info['recall_at_10']})"
                )
            try:
                engine = VectorProjectionEngine.from_calibration(source_model, target_model)
            except (FileNotFoundError, ValueError) as exc:
                return ExecutionResult(success=False, error=str(exc))
        except ValueError as exc:
            return ExecutionResult(success=False, error=str(exc))

        if stream.dimensions != engine.source_dim:
            return ExecutionResult(
                success=False,
                error=f"Stream has {stream.dimensions}D vectors but the {source_model} -> {target_model} matrix expects {engine.source_dim}D",
            )
        for role, model, dim in (("Source", source, engine.source_dim), ("Target", target, engine.target_dim)):
            if model["dimensions"] and int(model["dimensions"]) != dim:
                return ExecutionResult(
                    success=False,
                    error=f"{role} model '{model['name']}' is registered as {model['dimensions']}D but the projection matrix is {dim}D",
                )

        normalize = as_bool(config.get("normalize_output"), True)
        sample_size = positive_int(config.get("metrics_sample"), 1000)
        try:
            sample = await stream.peek(sample_size)
            if sample is None:
                return ExecutionResult(success=False, error="The input stream is empty")
            metrics = engine.evaluate(sample.vectors, max_sample=sample_size)
            projected_preview = engine.project(sample.vectors[:3], normalize=normalize)
        except Exception as exc:
            return ExecutionResult(success=False, error=f"{exc.__class__.__name__}: {exc}")

        projected = register_stream(stream.with_projection(engine, normalize, f"{source_model} -> {target_model}"))
        return ExecutionResult(
            success=True,
            data={
                "stream_id": projected.id,
                "input_stream_id": stream.id,
                "source_model": source_model,
                "target_model": target_model,
                "source_model_name": source["name"],
                "target_model_name": target["name"],
                "source_dimensions": engine.source_dim,
                "dimensions": engine.target_dim,
                "calibration": engine.calibration_path.name if engine.calibration_path else None,
                "normalized": normalize,
                "metrics": metrics,
                "sample": vector_preview(sample.ids, projected_preview),
            },
            logs=[
                *calibration_logs,
                f"Source model: {source['name']} ({source_origin})",
                f"Target model: {target['name']} ({target_origin})",
                f"Projection {source_model} ({engine.source_dim}D) -> {target_model} ({engine.target_dim}D)",
                f"Cosine fidelity {metrics['cosine_fidelity']} ({metrics['cosine_fidelity_method']}), "
                f"Recall@10 {metrics['recall_at_10']} on {metrics['sample_size']} vectors",
            ],
        )
