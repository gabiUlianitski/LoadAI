from __future__ import annotations
import os
import sys
from pathlib import Path
from typing import Any
from fastapi import HTTPException, status

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
import core.config as config
from core.auth import ProjectContext
from core.tenancy import resolve_tenant


def is_saas_mode() -> bool:
    return os.getenv("DEPLOYMENT_MODE", getattr(config, "DEPLOYMENT_MODE", "self_hosted")).lower() == "saas"


def project_storage_root(org_id: Any = None, project_id: Any = None, storage_config: dict[str, Any] | None = None) -> Path:
    if is_saas_mode():
        oid, pid = resolve_tenant(org_id, project_id)
        base = Path(getattr(config, "STORAGE_ROOT", r"C:\python\LoadAI\data")).resolve()
        tenant_root = (base / "orgs" / str(oid) / "projects" / str(pid)).resolve()
        tenant_root.mkdir(parents=True, exist_ok=True)
        return tenant_root

    custom_dir = (storage_config or {}).get("data_dir") or os.getenv("DATA_DIR", getattr(config, "DATA_DIR", r"C:\python\LoadAI\Samples"))
    local_root = Path(custom_dir).resolve()
    local_root.mkdir(parents=True, exist_ok=True)
    return local_root


def resolve_project_path(
    relative_or_path: str | Path | None = None,
    org_id: Any = None,
    project_id: Any = None,
    *,
    storage_config: dict[str, Any] | None = None,
) -> Path:
    root = project_storage_root(org_id, project_id, storage_config=storage_config)
    raw = str(relative_or_path or "").strip()
    if not raw:
        return root

    candidate = Path(raw)
    if is_saas_mode():
        if candidate.is_absolute() or raw.startswith(("\\\\", "//")):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Absolute paths are forbidden in SaaS mode")
        target = (root / candidate).resolve()
        if not target.is_relative_to(root):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cross-tenant path traversal blocked")
        return target

    return candidate.expanduser().resolve() if candidate.is_absolute() else (root / candidate).resolve()


def ensure_in_project_storage(path: Path, org_id: Any = None, project_id: Any = None) -> Path:
    resolved = path.resolve()
    if is_saas_mode():
        root = project_storage_root(org_id, project_id)
        if not resolved.is_relative_to(root):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cross-tenant path traversal blocked")
    return resolved


class StorageProvider:
    def __init__(self, ctx: ProjectContext) -> None:
        self.ctx = ctx
        self.mode = "saas" if is_saas_mode() else "self_hosted"
        self.root = project_storage_root(ctx.org_id, ctx.project_id, storage_config=ctx.storage_config)

    def resolve_path(self, relative_or_path: str | None = None) -> Path:
        return resolve_project_path(
            relative_or_path, self.ctx.org_id, self.ctx.project_id, storage_config=self.ctx.storage_config
        )

    def ensure_within_root(self, path: Path) -> Path:
        resolved = path.resolve()
        if self.mode == "saas" and not resolved.is_relative_to(self.root):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cross-tenant path traversal blocked")
        return resolved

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
