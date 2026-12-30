from __future__ import annotations
import json, os, sys, uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable
import jwt
from fastapi import Depends, Header, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
import core.config as config
from core.database import get_connection
from core.permissions import OrgRole, Permission, permissions_for_role

bearer_scheme = HTTPBearer(auto_error=False)
DEFAULT_ID = uuid.UUID("00000000-0000-0000-0000-000000000001")

@dataclass(frozen=True)
class OrgContext:
    user_id: uuid.UUID
    user_email: str
    user_name: str
    org_id: uuid.UUID
    org_name: str
    org_slug: str
    role: str
    project_permissions: dict[str, Any]
    permissions: frozenset[Permission]

    def has_permission(self, perm: Permission | str) -> bool:
        return Permission(perm) in self.permissions

@dataclass(frozen=True)
class ProjectContext(OrgContext):
    project_id: uuid.UUID
    project_name: str
    project_slug: str
    storage_config: dict[str, Any]

def _parse_json_field(val: Any) -> dict[str, Any]:
    if isinstance(val, dict):
        return val
    return json.loads(val) if isinstance(val, str) else {}

def _parse_perm_list(raw: Any) -> frozenset[Permission]:
    items = json.loads(raw) if isinstance(raw, str) else (raw if isinstance(raw, list) else [])
    valid: list[Permission] = []
    for item in items:
        try:
            valid.append(Permission(item))
        except ValueError:
            continue
    return frozenset(valid)

def _resolve_role_permissions(role_slug: str, db_permissions: Any) -> frozenset[Permission]:
    if db_permissions is not None:
        parsed = _parse_perm_list(db_permissions)
        if parsed or role_slug not in ("admin", "developer", "viewer"):
            return parsed
    try:
        return permissions_for_role(OrgRole(role_slug))
    except ValueError:
        return frozenset()

def _parse_uuid(raw: Any, label: str) -> uuid.UUID | None:
    if raw is None or raw == "":
        return None
    if isinstance(raw, uuid.UUID):
        return raw
    try:
        return uuid.UUID(str(raw))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Invalid {label}") from exc

async def get_current_user(creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme)) -> dict[str, Any]:
    if creds is None:
        if os.getenv("DEPLOYMENT_MODE", getattr(config, "DEPLOYMENT_MODE", "self_hosted")) == "self_hosted" and getattr(config, "SELF_HOSTED_AUTO_LOGIN", True):
            user_id = DEFAULT_ID
        else:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Missing authentication token")
    else:
        try:
            payload = jwt.decode(creds.credentials, getattr(config, "JWT_SECRET_KEY", "dev-local-loadai-secret-change-in-prod"), algorithms=[getattr(config, "JWT_ALGORITHM", "HS256")])
            user_id = uuid.UUID(payload["sub"])
        except Exception as exc:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token") from exc

    conn = await get_connection()
    try:
        row = await conn.fetchrow("SELECT id, email, full_name, is_active FROM users WHERE id = $1", user_id)
    finally:
        await conn.close()
    if not row or not row["is_active"]:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Inactive or unknown user")
    return dict(row)

async def get_current_org(request: Request, x_org_id: str | None = Header(default=None, alias="X-Org-ID"), user: dict[str, Any] = Depends(get_current_user)) -> OrgContext:
    path_org = request.path_params.get("org_id") if request else None
    resolved_org_id = _parse_uuid(path_org or x_org_id, "Organization ID")
    if resolved_org_id is None and os.getenv("DEPLOYMENT_MODE", getattr(config, "DEPLOYMENT_MODE", "self_hosted")) == "self_hosted":
        resolved_org_id = DEFAULT_ID
    if resolved_org_id is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Organization ID is required")
    conn = await get_connection()
    try:
        row = await conn.fetchrow(
            """
            SELECT o.id AS org_id, o.name AS org_name, o.slug AS org_slug,
                   m.role, m.project_permissions, r.permissions AS role_permissions
            FROM organizations o
            JOIN organization_members m ON m.org_id = o.id
            LEFT JOIN organization_roles r ON r.org_id = o.id AND r.slug = m.role
            WHERE o.id = $1 AND m.user_id = $2
            """,
            resolved_org_id,
            user["id"],
        )
    finally:
        await conn.close()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Organization not found")
    role_slug = str(row["role"])
    perms = _resolve_role_permissions(role_slug, row["role_permissions"])
    return OrgContext(user["id"], user["email"], user["full_name"], row["org_id"], row["org_name"], row["org_slug"], role_slug, _parse_json_field(row["project_permissions"]), perms)

async def get_current_project(request: Request, x_project_id: str | None = Header(default=None, alias="X-Project-ID"), org_ctx: OrgContext = Depends(get_current_org)) -> ProjectContext:
    path_proj = request.path_params.get("project_id") if request else None
    resolved_project_id = _parse_uuid(path_proj or x_project_id, "Project ID")
    if resolved_project_id is None and os.getenv("DEPLOYMENT_MODE", getattr(config, "DEPLOYMENT_MODE", "self_hosted")) == "self_hosted":
        resolved_project_id = DEFAULT_ID
    if resolved_project_id is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Project ID is required")
    return await open_project(org_ctx, resolved_project_id)

async def open_project(org_ctx: OrgContext, resolved_project_id: uuid.UUID) -> ProjectContext:
    """The member's access to a project of their organization; 404 if it is not theirs to open."""
    conn = await get_connection()
    try:
        proj = await conn.fetchrow("SELECT id, name, slug, storage_config FROM projects WHERE id = $1 AND org_id = $2", resolved_project_id, org_ctx.org_id)
    finally:
        await conn.close()
    if not proj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")

    effective_role = org_ctx.role
    effective_perms = org_ctx.permissions
    if org_ctx.role != "admin":
        allowed_ids = (org_ctx.project_permissions or {}).get("allowed_project_ids")
        if isinstance(allowed_ids, list) and str(proj["id"]) not in allowed_ids:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found")
        overrides = (org_ctx.project_permissions or {}).get("overrides")
        if isinstance(overrides, dict) and str(proj["id"]) in overrides:
            override_slug = str(overrides[str(proj["id"])])
            conn = await get_connection()
            try:
                rrow = await conn.fetchrow("SELECT permissions FROM organization_roles WHERE org_id = $1 AND slug = $2", org_ctx.org_id, override_slug)
            finally:
                await conn.close()
            effective_role = override_slug
            effective_perms = _resolve_role_permissions(override_slug, rrow["permissions"] if rrow else None)

    return ProjectContext(org_ctx.user_id, org_ctx.user_email, org_ctx.user_name, org_ctx.org_id, org_ctx.org_name, org_ctx.org_slug, effective_role, org_ctx.project_permissions, effective_perms, proj["id"], proj["name"], proj["slug"], _parse_json_field(proj["storage_config"]))

def require_permission(permission: Permission | str) -> Callable[..., ProjectContext]:
    required = Permission(permission)
    async def _guard(ctx: ProjectContext = Depends(get_current_project)) -> ProjectContext:
        if required not in ctx.permissions:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=f"Missing required permission: {required.value}")
        return ctx
    return _guard
