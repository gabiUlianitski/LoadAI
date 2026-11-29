"""
Fit a VectorVault projection matrix W (source model -> target model).

Solves  min ||X W - Y||^2 + ridge * ||W||^2  and saves
    <VECTORVAULT_PROJECTIONS_DIR>/<source_model>__to__<target_model>.npz
with W and a held-out validation split (X_val, Y_val) used for Cosine Fidelity.

The VectorVault Projector does this automatically (on the built-in DEFAULT_ANCHORS) the first time a
matrix is missing; use this script to pre-build one, or to fit it from your own paired embeddings.

Usage (from the backend folder, venv active):

  # 1) from your own paired embeddings - row i of both files embeds the same text
  python scripts/calibrate_projection.py --source-model all-MiniLM-L6-v2 \
      --target-model text-embedding-3-small --source old.npy --target new.npy

  # 2) embed the built-in anchors with both models (needs sentence-transformers / OPENAI_API_KEY)
  python scripts/calibrate_projection.py --source-model sentence-transformers/all-MiniLM-L6-v2 \
      --target-model sentence-transformers/all-mpnet-base-v2 --source-dim 384 --target-dim 768
"""
import argparse
import sys
from pathlib import Path

import numpy as np

BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from vector_pipeline.calibration import (  # noqa: E402
    DEFAULT_ANCHORS,
    CalibrationError,
    build_calibration,
    fit_projection,
    infer_provider,
    save_calibration,
)
from vector_pipeline.engine import VectorProjectionEngine  # noqa: E402


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--source-model", required=True, help="model_id of the old model (as in the Embedding Models page)")
    parser.add_argument("--target-model", required=True, help="model_id of the new model (as in the Embedding Models page)")
    parser.add_argument("--source", type=Path, help=".npy (n, d_source) embeddings from the old model (omit to embed DEFAULT_ANCHORS)")
    parser.add_argument("--target", type=Path, help=".npy (n, d_target) embeddings from the new model (omit to embed DEFAULT_ANCHORS)")
    parser.add_argument("--source-dim", type=int, help="expected size of the source model's vectors (anchor mode, optional check)")
    parser.add_argument("--target-dim", type=int, help="expected size of the target model's vectors (anchor mode, optional check)")
    parser.add_argument("--ridge", type=float, default=1e-3, help="L2 regularisation (default 1e-3; .npy mode)")
    parser.add_argument("--val-fraction", type=float, default=0.1, help="held-out share for validation (default 0.1; .npy mode)")
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    if bool(args.source) != bool(args.target):
        sys.exit("Give both --source and --target (.npy mode), or neither (embed the built-in anchors).")

    if not args.source:
        models = [
            {"name": role, "model_id": model_id, "provider": infer_provider(model_id), "dimensions": dims}
            for role, model_id, dims in (
                ("source", args.source_model, args.source_dim),
                ("target", args.target_model, args.target_dim),
            )
        ]
        print(f"Embedding {len(DEFAULT_ANCHORS)} anchors with both models (this can take a while)...")
        try:
            out, info = build_calibration(models[0], models[1])
        except CalibrationError as exc:
            sys.exit(f"Calibration failed: {exc}")
        print(f"Saved {out}")
        print(f"Cosine fidelity: {info['cosine_fidelity']} ({info['cosine_fidelity_method']})")
        print(f"Recall@10:       {info['recall_at_10']} on {info['sample_size']} vectors")
        return

    X = np.load(args.source).astype(np.float32)
    Y = np.load(args.target).astype(np.float32)
    if X.ndim != 2 or Y.ndim != 2 or X.shape[0] != Y.shape[0]:
        sys.exit(f"Need paired 2-D arrays with the same row count, got {X.shape} and {Y.shape}")

    fit = fit_projection(X, Y, ridge=args.ridge, val_fraction=args.val_fraction, seed=args.seed)
    if fit["n_train"] < X.shape[1]:
        print(f"Warning: {fit['n_train']} training pairs for {X.shape[1]} source dims - consider more pairs")
    out = save_calibration(args.source_model, args.target_model, fit)

    engine = VectorProjectionEngine.from_calibration(args.source_model, args.target_model)
    metrics = engine.evaluate(X[: max(fit["n_val"], 1000)] if fit["n_val"] < 11 else fit["X_val"])
    print(f"Saved {out}  W shape {fit['W'].shape}")
    print(f"Cosine fidelity: {metrics['cosine_fidelity']} ({metrics['cosine_fidelity_method']})")
    print(f"Recall@10:       {metrics['recall_at_10']} on {metrics['sample_size']} vectors")


if __name__ == "__main__":
    main()
