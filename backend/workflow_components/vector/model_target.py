"""
Embedding Model Target Component
Saves and registers the newly trained custom embedding model into the Embedding Models catalog.
"""
import re
import shutil
from pathlib import Path
from typing import Any, Dict

from ..base import BaseComponent, ConfigField, ExecutionResult, FieldType
from .. import register_component


@register_component
class EmbeddingModelTargetComponent(BaseComponent):
    component_type = "vectorvault-model-target"
    category = "vector"
    name = "Embedding Model Target"
    description = "Choose where to save and register your newly trained embedding model"
    icon = "??"

    config_tabs = [
        {"id": "output", "label": "Model Output"},
    ]

    config_fields = [
        ConfigField(name="destination_type", label="Target Destination", type=FieldType.TEXT, default="catalog", tab="output"),
        ConfigField(name="output_model_name", label="New Model Name", type=FieldType.TEXT, required=False, default="custom-domain-embedder-v1", tab="output"),
        ConfigField(name="custom_output_dir", label="Custom Folder Path", type=FieldType.TEXT, default="", tab="output"),
        ConfigField(name="create_connector", label="Register as Model Connector", type=FieldType.BOOLEAN, default=True, tab="output"),
        ConfigField(name="connector_name", label="Connector Name (Optional)", type=FieldType.TEXT, default="", tab="output"),
        ConfigField(name="notes", label="Description / Notes", type=FieldType.TEXT, default="", tab="output"),
    ]

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        from database import get_connection
        from vector_pipeline.embedding_models import SELECT_COLUMNS, new_model_id, row_to_model

        model_path_str = inputs.get("model_path")
        dimensions = inputs.get("dimensions")
        metrics = inputs.get("metrics") or {}

        if not model_path_str or not dimensions:
            return ExecutionResult(
                success=False,
                error="Connect Embedding Model Trainer to this node so it receives the trained model.",
            )

        dest_type = (config.get("destination_type") or "catalog").strip()
        output_name = (config.get("output_model_name") or inputs.get("model_name") or "custom-domain-embedder-v1").strip()
        custom_dir = (config.get("custom_output_dir") or "").strip()

        src_dir = Path(model_path_str)
        slug = re.sub(r"[^a-zA-Z0-9._-]+", "-", output_name).strip("-").lower() or "custom-model"
        final_dir = Path(custom_dir) / slug if (dest_type == "local_folder" and custom_dir) else (src_dir.parent / slug)

        if src_dir.exists() and src_dir != final_dir:
            final_dir.parent.mkdir(parents=True, exist_ok=True)
            if final_dir.exists():
                shutil.rmtree(final_dir)
            shutil.move(str(src_dir), str(final_dir))

        notes = (config.get("notes") or "").strip() or (
            f"Trained model ({metrics.get('samples_trained', 0)} samples, {metrics.get('training_mode', 'domain')})"
        )

        new_id = new_model_id()
        conn = await get_connection()
        try:
            row = await conn.fetchrow(
                f"INSERT INTO embedding_models (id, name, model_id, provider, dimensions, notes) "
                f"VALUES ($1, $2, $3, $4, $5, $6) "
                f"ON CONFLICT (model_id) DO UPDATE SET "
                f"name = EXCLUDED.name, provider = EXCLUDED.provider, dimensions = EXCLUDED.dimensions, notes = EXCLUDED.notes "
                f"RETURNING {SELECT_COLUMNS}",
                new_id,
                output_name,
                str(final_dir),
                "custom",
                int(dimensions),
                notes,
            )
        finally:
            await conn.close()
        registered = row_to_model(row)

        create_conn = config.get("create_connector", True)
        if isinstance(create_conn, str):
            create_conn = create_conn.strip().lower() not in ("false", "0", "no", "off", "")

        created_connector_id = None
        if create_conn:
            import json
            import uuid

            conn_name = (config.get("connector_name") or "").strip() or output_name
            conn_cfg_json = json.dumps({
                "model_id": str(final_dir),
                "embedding_model_id": registered.get("id"),
                "dimensions": int(dimensions),
                "source": "vectorvault-trainer",
            })
            status_msg = f"{output_name} ({int(dimensions)}D) local custom model at {final_dir}"

            db = await get_connection()
            try:
                existing = await db.fetchrow(
                    "SELECT id FROM connectors WHERE category = 'model' AND name = $1",
                    conn_name,
                )
                if existing:
                    created_connector_id = existing["id"]
                    await db.execute(
                        "UPDATE connectors SET provider = 'custom_model', config_json = $1, "
                        "detected_dimensions = $2, status = 'connected', status_message = $3, "
                        "last_tested_at = NOW(), updated_at = NOW() WHERE id = $4",
                        conn_cfg_json,
                        int(dimensions),
                        status_msg,
                        created_connector_id,
                    )
                else:
                    created_connector_id = f"conn_{uuid.uuid4().hex[:12]}"
                    await db.execute(
                        "INSERT INTO connectors (id, name, category, provider, config_json, detected_dimensions, status, status_message, last_tested_at) "
                        "VALUES ($1, $2, 'model', 'custom_model', $3, $4, 'connected', $5, NOW())",
                        created_connector_id,
                        conn_name,
                        conn_cfg_json,
                        int(dimensions),
                        status_msg,
                    )
            finally:
                await db.close()

        return ExecutionResult(
            success=True,
            data={
                "model_id": registered.get("id"),
                "connector_id": created_connector_id,
                "name": output_name,
                "destination": dest_type,
                "path": str(final_dir),
                "dimensions": int(dimensions),
                "metrics": metrics,
            },
            logs=[f"Saved trained model '{output_name}' ({dimensions}D) to {final_dir}, registered in Embedding Models" + (f", and registered Model Connector '{conn_name}' ({created_connector_id})." if created_connector_id else ".")],
        )
