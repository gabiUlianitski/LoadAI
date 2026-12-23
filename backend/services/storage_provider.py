from __future__ import annotations
import os
import sys
from pathlib import Path
from fastapi import HTTPException, status

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
import core.config as config
from core.auth import ProjectContext


class StorageProvider:
    def __init__(self, ctx: ProjectContext) -> None:
        self.ctx = ctx
        self.mode = os.getenv("DEPLOYMENT_MODE", getattr(config, "DEPLOYMENT_MODE", "self_hosted")).lower()
        self.root = self._resolve_root()

    def _resolve_root(self) -> Path:
        if self.mode == "saas":
            base = Path(getattr(config, "STORAGE_ROOT", r"C:\python\LoadAI\data")).resolve()
            tenant_root = (base / "orgs" / str(self.ctx.org_id) / "projects" / str(self.ctx.project_id)).resolve()
            tenant_root.mkdir(parents=True, exist_ok=True)
            return tenant_root

        custom_dir = (self.ctx.storage_config or {}).get("data_dir") or getattr(config, "DATA_DIR", r"C:\python\LoadAI\Samples")
        local_root = Path(custom_dir).resolve()
        local_root.mkdir(parents=True, exist_ok=True)
        return local_root

    def resolve_path(self, relative_or_path: str | None = None) -> Path:
        if not relative_or_path:
            return self.root

        candidate = Path(relative_or_path)
        if self.mode == "saas":
            if candidate.is_absolute():
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Absolute paths are forbidden in SaaS mode")
            target = (self.root / candidate).resolve()
            if not target.is_relative_to(self.root):
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cross-tenant path traversal blocked")
            return target

        return candidate.resolve() if candidate.is_absolute() else (self.root / candidate).resolve()

    def write_bytes(self, relative_key: str, data: bytes) -> Path:
        target = self.resolve_path(relative_key)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        return target

    def read_bytes(self, relative_key: str) -> bytes:
        target = self.resolve_path(relative_key)
        if not target.is_file():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found")
        return target.read_bytes()
