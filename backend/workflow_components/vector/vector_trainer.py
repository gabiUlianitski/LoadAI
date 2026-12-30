"""
Train Embedding Model Component
Trains / domain-adapts an embedding model from a raw text file (.csv, .json, .jsonl)
and registers the resulting custom model in the Embedding Models catalog.
"""
import csv
import json
import os
import re
from pathlib import Path
from typing import Any, Dict, List, Tuple

from ..base import BaseComponent, ConfigField, ExecutionResult, FieldType
from .. import register_component
from .common import positive_int


TRAINED_MODELS_DIR = Path(os.getenv("LOADAI_TRAINED_MODELS_DIR", Path(__file__).resolve().parents[2] / "storage" / "models"))


def _read_raw_training_rows(
    file_path: Path,
    text_column: str = "text",
    positive_column: str = "",
    max_samples: int = 5000,
) -> Tuple[List[str], List[Tuple[str, str]]]:
    if not file_path.exists():
        raise FileNotFoundError(f"Training file not found: {file_path}")

    suffix = file_path.suffix.lower()
    rows: List[Dict[str, Any]] = []

    if suffix == ".jsonl":
        with open(file_path, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line:
                    rows.append(json.loads(line))
                if len(rows) >= max_samples:
                    break
    elif suffix == ".json":
        raw_txt = file_path.read_text(encoding="utf-8").strip()
        try:
            payload = json.loads(raw_txt)
            if isinstance(payload, dict):
                payload = payload.get("data") or payload.get("rows") or payload.get("items") or []
            rows = list(payload)[:max_samples]
        except json.JSONDecodeError:
            for line in raw_txt.splitlines():
                line = line.strip()
                if line:
                    rows.append(json.loads(line))
                if len(rows) >= max_samples:
                    break
    elif suffix == ".csv":
        with open(file_path, "r", encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                rows.append(row)
                if len(rows) >= max_samples:
                    break
    elif suffix == ".pdf":
        from pypdf import PdfReader
        reader = PdfReader(str(file_path))
        for pno, page in enumerate(reader.pages, 1):
            txt = " ".join((page.extract_text() or "").split())
            for s in range(0, len(txt), 450):
                ch = txt[s:s + 520].strip()
                if len(ch) > 25:
                    rows.append({"text": ch, "page": pno})
                if len(rows) >= max_samples:
                    break
            if len(rows) >= max_samples:
                break
        text_column = "text"
    else:
        raise ValueError(f"Unsupported file format '{suffix}'. Use .csv, .json, or .jsonl")

    if not rows:
        raise ValueError(f"File '{file_path.name}' has no rows.")

    first_row = next(iter(rows))
    detected_col = next((c for c in [text_column, "text", "content", "sentence", "document"] if c and c in first_row), None)
    if not detected_col:
        raise ValueError(f"Column '{text_column}' not found. Available: {', '.join(first_row.keys())}")

    texts: List[str] = []
    pairs: List[Tuple[str, str]] = []
    for row in rows:
        t1 = str(row.get(detected_col, "")).strip()
        if not t1:
            continue
        if positive_column and positive_column in row and str(row.get(positive_column, "")).strip():
            pairs.append((t1, str(row[positive_column]).strip()))
        else:
            texts.append(t1)

    return texts, pairs


def _train_sentence_transformer(
    base_model_id: str,
    save_dir: Path,
    texts: List[str],
    pairs: List[Tuple[str, str]],
    epochs: int = 1,
    batch_size: int = 16,
) -> Dict[str, Any]:
    from sentence_transformers import InputExample, SentenceTransformer, losses
    from torch.utils.data import DataLoader

    model = SentenceTransformer(base_model_id)
    save_dir.mkdir(parents=True, exist_ok=True)

    if pairs:
        examples = [InputExample(texts=[q, p]) for q, p in pairs]
        loader = DataLoader(examples, shuffle=True, batch_size=min(batch_size, max(1, len(examples))))
        train_loss = losses.MultipleNegativesRankingLoss(model)
        mode = "supervised_pairs"
    else:
        # Self-supervised contrastive training (SimCSE-style positive dropout pairs)
        examples = [InputExample(texts=[t, t]) for t in texts]
        loader = DataLoader(examples, shuffle=True, batch_size=min(batch_size, max(1, len(examples))))
        train_loss = losses.MultipleNegativesRankingLoss(model)
        mode = "unsupervised_domain_adaptation"

    model.fit(
        train_objectives=[(loader, train_loss)],
        epochs=epochs,
        warmup_steps=max(1, int(len(loader) * 0.1)),
        show_progress_bar=False,
    )
    model.save(str(save_dir))
    return {
        "training_mode": mode,
        "samples_trained": len(examples),
        "epochs": epochs,
        "dimensions": model.get_sentence_embedding_dimension(),
    }


@register_component
class VectorVaultTrainerComponent(BaseComponent):
    component_type = "vectorvault-trainer"
    category = "ai_transformation"
    name = "Train Embedding Model"
    description = "Train a custom domain embedding model from raw text data"
    icon = "🎓"

    config_tabs = [
        {"id": "training", "label": "Training Setup"},
        {"id": "advanced", "label": "Hyperparameters"},
    ]

    config_fields = [
        ConfigField(name="file_connector_id", label="Training Data File", type=FieldType.CONNECTOR, required=True, tab="training"),
        ConfigField(name="base_model_id", label="Base Model Architecture", type=FieldType.MODEL, required=True, tab="training"),
        ConfigField(name="text_column", label="Text Column", type=FieldType.TEXT, default="text", tab="training"),
        ConfigField(name="positive_column", label="Positive Pair Column (Optional)", type=FieldType.TEXT, default="", tab="advanced"),
        ConfigField(name="epochs", label="Training Epochs", type=FieldType.NUMBER, default=1, tab="advanced"),
        ConfigField(name="batch_size", label="Batch Size", type=FieldType.NUMBER, default=16, tab="advanced"),
    ]

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        import asyncio
        from engine.connectors import load_connector
        from engine.embedding_models import load_model

        connector_id = config.get("file_connector_id") or inputs.get("connector_id")
        if not connector_id:
            return ExecutionResult(success=False, error="Select a Training Data File connector.")

        connector = await load_connector(connector_id)
        if not connector:
            return ExecutionResult(success=False, error="Selected Training Data File connector was not found.")

        cfg = connector.get("config") or {}
        file_path_str = (
            cfg.get("file_path")
            or cfg.get("path")
            or cfg.get("file")
            or cfg.get("location")
            or cfg.get("source_path")
            or cfg.get("uri")
            or (str(Path(cfg["directory"]) / (cfg.get("filename") or cfg.get("file_pattern"))) if cfg.get("directory") and (cfg.get("filename") or cfg.get("file_pattern")) else "")
            or next((str(v) for k, v in cfg.items() if isinstance(v, str) and v.lower().endswith((".csv", ".json", ".jsonl", ".pdf"))), "")
        )
        if not file_path_str:
            return ExecutionResult(success=False, error="Training file connector has no file path configured.")

        resolved_path = Path(file_path_str)
        if not resolved_path.exists() and not resolved_path.is_absolute():
            proj_root = Path(__file__).resolve().parents[3]
            found = next((p for p in proj_root.rglob(resolved_path.name) if ".venv" not in p.parts and "node_modules" not in p.parts), None)
            if found:
                file_path_str = str(found)

        base_model_ref = config.get("base_model_id")
        if not base_model_ref:
            return ExecutionResult(success=False, error="Select a Base Model Architecture to train.")

        base_model = await load_model(base_model_ref)
        if not base_model:
            return ExecutionResult(success=False, error="Selected Base Model Architecture was not found.")

        output_name = (config.get("output_model_name") or "custom-domain-embedder-v1").strip()
        slug = re.sub(r"[^a-zA-Z0-9._-]+", "-", output_name).strip("-").lower() or "custom-model"
        from core.tenancy import resolve_tenant
        save_dir = TRAINED_MODELS_DIR / str(resolve_tenant()[1]) / slug  # two projects may use the same name

        text_col = (config.get("text_column") or "text").strip()
        pos_col = (config.get("positive_column") or "").strip()
        epochs = positive_int(config.get("epochs"), 1)
        batch_size = positive_int(config.get("batch_size"), 16)

        try:
            texts, pairs = _read_raw_training_rows(Path(file_path_str), text_col, pos_col)
        except Exception as exc:
            return ExecutionResult(success=False, error=f"Failed to read training file: {exc}")

        total_rows = len(pairs) if pairs else len(texts)
        logs = [
            f"Loaded {total_rows} raw domain rows from '{Path(file_path_str).name}'",
            f"Training '{output_name}' starting from {base_model.get('model_id')} ({epochs} epoch(s), batch_size={batch_size})...",
        ]

        try:
            stats = await asyncio.to_thread(
                _train_sentence_transformer,
                base_model.get("model_id"),
                save_dir,
                texts,
                pairs,
                epochs,
                batch_size,
            )
        except Exception as exc:
            return ExecutionResult(success=False, error=f"Model training failed: {exc}", logs=logs)

        logs.append(f"Training complete! Saved model weights to '{save_dir}' ({stats['dimensions']}D).")

        return ExecutionResult(
            success=True,
            data={
                "status": "trained",
                "model_name": output_name,
                "model_path": str(save_dir),
                "dimensions": stats["dimensions"],
                "metrics": stats,
            },
            logs=logs,
        )
