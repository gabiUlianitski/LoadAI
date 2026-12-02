"""
Shared helpers for the vector components.
"""
from typing import Any, Dict, List, Optional, Tuple

import numpy as np


def positive_int(value: Any, default: int) -> int:
    try:
        number = int(float(value))
    except (TypeError, ValueError):
        return default
    return number if number > 0 else default


def as_bool(value: Any, default: bool) -> bool:
    if value is None or value == "":
        return default
    if isinstance(value, str):
        return value.strip().lower() in ("1", "true", "yes", "on")
    return bool(value)


def vector_preview(ids: List[str], vectors: np.ndarray, rows: int = 3, values: int = 8) -> List[Dict[str, Any]]:
    return [
        {"id": rid, "vector_preview": [round(float(x), 5) for x in vector[:values]]}
        for rid, vector in zip(ids[:rows], vectors[:rows])
    ]


LEGACY_PROVIDER = {"huggingface": "huggingface", "openai": "openai", "cohere": "cohere"}


async def resolve_model(
    config: Dict[str, Any],
    role: str,
    linked_node: str,
    legacy_connectors: bool = False,
) -> Tuple[Optional[Dict[str, Any]], str, Optional[str]]:
    """
    (registered model, where it came from, error) for `role` ('source' | 'target'), in order:
      1. the model picked in the node          config[f"{role}_model_id"]
      2. the model of the connected node       config[f"inherited_{role}_model_id"]  (injected by the workflow runner)
      3. optionally a model connector saved by older flows (config[f"{role}_model_connector_id"])
    """
    from vector_pipeline.connectors import load_connector
    from vector_pipeline.embedding_models import load_model

    for key, origin in ((f"{role}_model_id", "node settings"), (f"inherited_{role}_model_id", linked_node)):
        if config.get(key):
            model = await load_model(config[key])
            if model is None:
                return None, origin, f"The {role} embedding model ({origin}) is no longer registered - pick another on the Embedding Models page"
            return model, origin, None

    if legacy_connectors:
        connector = await load_connector(config.get(f"{role}_model_connector_id"))
        if connector and connector["category"] == "model" and connector["config"].get("model_id"):
            legacy = {
                "id": connector["id"],
                "name": connector["name"],
                "model_id": connector["config"]["model_id"],
                "dimensions": connector["dimensions"],
                "provider": LEGACY_PROVIDER.get(connector["provider"], "custom"),
            }
            return legacy, "legacy model connector", None
    return None, "", None


async def embedding_model_for(model_ref: Any, dimensions: int, where: str) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
    """(registered model, error) for an optional `embedding_model_id`; the model must match the stream size."""
    from vector_pipeline.embedding_models import load_model

    if not model_ref:
        return None, None
    model = await load_model(model_ref)
    if model is None:
        return None, f"The embedding model of {where} is no longer registered - pick another on the Embedding Models page"
    if model["dimensions"] != dimensions:
        return None, f"{where} has {dimensions}D vectors but its embedding model '{model['name']}' produces {model['dimensions']}D"
    return model, None


def model_summary(model: Optional[Dict[str, Any]]) -> Dict[str, Optional[str]]:
    return {
        "embedding_model_id": model["id"] if model else None,
        "embedding_model": model["model_id"] if model else None,
    }


def connector_summary(connector: Dict[str, Any]) -> Dict[str, Optional[str]]:
    return {
        "connector_id": connector["id"],
        "connector_name": connector["name"],
        "provider": connector["provider"],
    }


def merge_node_connector(connector: Dict[str, Any], node_config: Dict[str, Any]) -> Dict[str, Any]:
    """Overlay node-level table/column/dimensions settings onto the loaded connector dict."""
    merged_cfg = dict(connector.get("config") or {})
    for key in ("collection", "vector_column", "id_column"):
        val = node_config.get(key)
        if val is not None and str(val).strip() != "":
            merged_cfg[key] = str(val).strip()
    raw_dims = node_config.get("dimensions")
    dims = None
    if raw_dims is not None and str(raw_dims).strip() != "":
        try:
            dims = int(float(raw_dims))
        except (TypeError, ValueError):
            dims = None
    if dims is None:
        dims = connector.get("dimensions")
    return {
        **connector,
        "config": merged_cfg,
        "dimensions": dims,
    }
