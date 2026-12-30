from __future__ import annotations

import json
import re
import uuid
from typing import Any

import bcrypt
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from core.auth import OrgContext, get_current_org, open_project
from core.database import get_connection
from core.permissions import Permission
from routes.auth import _slugify

router = APIRouter(prefix="/orgs/{org_id}", tags=["Organization Roles & Members"])

STARTER_ROLES = [
    ("Admin", "admin", "Full access to organization settings, users, roles, projects, and all components",
     [p.value for p in Permission], True),
    ("Developer", "developer", "Build and run workflows, manage connectors, models, custom APIs, and files",
     [
         "org:read", "projects:read", "projects:write",
         "connectors:read", "connectors:secrets:unmask", "connectors:write", "connectors:delete",
         "flows:read", "flows:write", "flows:run", "flows:delete",
         "models:read", "models:write", "custom_apis:read", "custom_apis:write",
         "debugger:query", "logs:read", "files:read", "files:write", "files:delete",
     ], True),
    ("QA", "qa", "Test and execute workflows, inspect logs, test connectors, and query playground without modifying configs",
     [
         "org:read", "projects:read", "connectors:read",
         "flows:read", "flows:run", "models:read", "custom_apis:read",
         "debugger:query", "logs:read", "files:read",
     ], False),
    ("Analyst", "analyst", "Query AI Playground, inspect flows, models, and datasets in read-only mode",
     [
         "org:read", "projects:read", "flows:read", "models:read",
         "custom_apis:read", "debugger:query", "logs:read", "files:read",
     ], False),
    ("Viewer", "viewer", "Read-only access across workflows, connectors, models, and APIs",
     [
         "org:read", "projects:read", "connectors:read", "flows:read",
         "models:read", "custom_apis:read", "debugger:query", "logs:read", "files:read",
     ], True),
]

PERMISSION_CATALOG = [
    {
        "component": "Workflow Builder & State Flows",
        "key": "flows",
        "permissions": [
            {"id": "flows:read", "label": "View Workflows & Flows"},
            {"id": "flows:write", "label": "Create & Edit Nodes / Templates"},
            {"id": "flows:run", "label": "Execute & Test Workflows"},
            {"id": "flows:delete", "label": "Delete Workflows"},
        ],
    },
    {
        "component": "Connectors & Secrets",
        "key": "connectors",
        "permissions": [
            {"id": "connectors:read", "label": "View Connectors"},
            {"id": "connectors:write", "label": "Create & Edit Connectors"},
            {"id": "connectors:secrets:unmask", "label": "Unmask Credentials & API Keys"},
            {"id": "connectors:delete", "label": "Delete Connectors"},
        ],
    },
    {
        "component": "Embedding Models & AI Playground",
        "key": "models",
        "permissions": [
            {"id": "models:read", "label": "View Embedding Models"},
            {"id": "models:write", "label": "Configure & Register Models"},
            {"id": "debugger:query", "label": "Query AI Playground & Debugger"},
        ],
    },
    {
        "component": "API Registry",
        "key": "custom_apis",
        "permissions": [
            {"id": "custom_apis:read", "label": "View Custom APIs"},
            {"id": "custom_apis:write", "label": "Create & Edit Custom APIs"},
        ],
    },
    {
        "component": "Files & Storage",
        "key": "files",
        "permissions": [
            {"id": "files:read", "label": "Browse & Preview Files"},
            {"id": "files:write", "label": "Upload & Create Folders"},
            {"id": "files:delete", "label": "Delete Files"},
        ],
    },
    {
        "component": "Projects & Organization",
        "key": "org",
        "permissions": [
            {"id": "projects:read", "label": "View Projects"},
            {"id": "projects:write", "label": "Create & Edit Projects"},
            {"id": "projects:delete", "label": "Delete Projects"},
            {"id": "org:read", "label": "View Organization & Members"},
            {"id": "org:users:manage", "label": "Manage Users, Roles & Permissions"},
            {"id": "org:write", "label": "Edit Organization Settings"},
        ],
    },
]
async def ensure_org_roles(conn: Any, org_id: uuid.UUID) -> None:
    for name, slug, desc, perms, is_sys in STARTER_ROLES:
        await conn.execute(
            """
            INSERT INTO organization_roles (org_id, name, slug, description, permissions, is_system)
            VALUES ($1, $2, $3, $4, $5::jsonb, $6)
            ON CONFLICT (org_id, slug) DO NOTHING
            """,
            org_id, name, slug, desc, json.dumps(perms), is_sys,
        )


def _require_admin(ctx: OrgContext) -> None:
    if not ctx.has_permission(Permission.ORG_USERS_MANAGE):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin permission required")


def _uuid(raw: Any, label: str) -> uuid.UUID:
    try:
        return uuid.UUID(str(raw))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=f"Invalid {label}") from exc


async def _server_admin(ctx: OrgContext = Depends(get_current_org)) -> OrgContext:
    _require_admin(ctx)
    return ctx


async def _own_server(instance_id: int, ctx: OrgContext = Depends(_server_admin)) -> OrgContext:
    """Admin of the organization that owns this server instance; 404 for anyone else's."""
    from services.server_manager import ensure_server_instances_table
    conn = await get_connection()
    try:
        await ensure_server_instances_table(conn)
        if not await conn.fetchval("SELECT 1 FROM flw_server_instances WHERE id = $1 AND org_id = $2", instance_id, str(ctx.org_id)):
            raise HTTPException(status_code=404, detail="Server instance not found")
    finally:
        await conn.close()
    return ctx


async def _check_server_settings(payload: dict[str, Any], ctx: OrgContext, current_name: str = "") -> None:
    """The name becomes a file and container name; the project decides whose events the server handles."""
    name = str(payload.get("name") or "").strip()
    if name and name != current_name and not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_. -]{0,119}", name):
        raise HTTPException(status_code=400, detail="Use only letters, numbers, spaces, dots, dashes and underscores in the server name")
    if str(payload.get("project_id") or "").strip():
        await open_project(ctx, _uuid(payload["project_id"], "project ID"))


def _slugify_role(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", name.strip().lower()).strip("_")
    return slug or f"role_{uuid.uuid4().hex[:6]}"


def _validate_permissions(raw: list[str]) -> list[str]:
    valid_set = {p.value for p in Permission}
    cleaned = [p for p in raw if p in valid_set]
    for base in ("org:read", "projects:read"):
        if base not in cleaned:
            cleaned.insert(0, base)
    return sorted(set(cleaned))


class RoleUpsertRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=80)
    description: str = Field(default="", max_length=500)
    permissions: list[str] = Field(default_factory=list)


class MemberCreateRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    full_name: str = Field(default="", max_length=120)
    password: str = Field(default="", max_length=128)
    role: str = Field(..., min_length=2, max_length=100)
    allowed_project_ids: list[str] | None = Field(default=None)


class MemberUpdateRequest(BaseModel):
    role: str | None = Field(default=None, min_length=2, max_length=100)
    full_name: str | None = Field(default=None, max_length=120)
    email: str | None = Field(default=None, max_length=255)
    password: str | None = Field(default=None, max_length=128)
    is_active: bool | None = Field(default=None)
    allowed_project_ids: list[str] | None = Field(default=None)
    clear_project_restriction: bool = Field(default=False)


@router.get("/permission-catalog")
async def get_permission_catalog(ctx: OrgContext = Depends(get_current_org)):
    return {"catalog": PERMISSION_CATALOG}


@router.get("/roles")
async def list_roles(ctx: OrgContext = Depends(get_current_org)):
    conn = await get_connection()
    try:
        await ensure_org_roles(conn, ctx.org_id)
        rows = await conn.fetch(
            """
            SELECT r.id, r.name, r.slug, r.description, r.permissions, r.is_system,
                   COUNT(m.id)::int AS member_count
            FROM organization_roles r
            LEFT JOIN organization_members m ON m.org_id = r.org_id AND m.role = r.slug
            WHERE r.org_id = $1
            GROUP BY r.id
            ORDER BY r.is_system DESC, r.name ASC
            """,
            ctx.org_id,
        )
    finally:
        await conn.close()
    items = []
    for r in rows:
        perms = json.loads(r["permissions"]) if isinstance(r["permissions"], str) else (r["permissions"] or [])
        items.append({
            "id": str(r["id"]), "name": r["name"], "slug": r["slug"],
            "description": r["description"], "permissions": perms,
            "is_system": bool(r["is_system"]), "member_count": r["member_count"],
        })
    return {"roles": items}


@router.post("/roles")
async def create_role(body: RoleUpsertRequest, ctx: OrgContext = Depends(get_current_org)):
    _require_admin(ctx)
    slug = _slugify_role(body.name)
    perms = _validate_permissions(body.permissions)
    conn = await get_connection()
    try:
        await ensure_org_roles(conn, ctx.org_id)
        if await conn.fetchval("SELECT 1 FROM organization_roles WHERE org_id = $1 AND slug = $2", ctx.org_id, slug):
            raise HTTPException(status_code=409, detail=f"Role '{body.name}' already exists")
        row = await conn.fetchrow(
            "INSERT INTO organization_roles (org_id, name, slug, description, permissions, is_system) VALUES ($1, $2, $3, $4, $5::jsonb, FALSE) RETURNING id, name, slug, description",
            ctx.org_id, body.name.strip(), slug, body.description.strip(), json.dumps(perms),
        )
    finally:
        await conn.close()
    return {"id": str(row["id"]), "name": row["name"], "slug": row["slug"], "description": row["description"], "permissions": perms, "is_system": False, "member_count": 0}
@router.put("/roles/{role_id}")
async def update_role(role_id: uuid.UUID, body: RoleUpsertRequest, ctx: OrgContext = Depends(get_current_org)):
    _require_admin(ctx)
    perms = _validate_permissions(body.permissions)
    conn = await get_connection()
    try:
        existing = await conn.fetchrow("SELECT id, slug, is_system FROM organization_roles WHERE id = $1 AND org_id = $2", role_id, ctx.org_id)
        if not existing:
            raise HTTPException(status_code=404, detail="Role not found")
        if existing["slug"] == "admin":
            perms = [p.value for p in Permission]
        row = await conn.fetchrow(
            "UPDATE organization_roles SET name = $1, description = $2, permissions = $3::jsonb, updated_at = NOW() WHERE id = $4 AND org_id = $5 RETURNING id, name, slug, description, is_system",
            body.name.strip(), body.description.strip(), json.dumps(perms), role_id, ctx.org_id,
        )
    finally:
        await conn.close()
    return {"id": str(row["id"]), "name": row["name"], "slug": row["slug"], "description": row["description"], "permissions": perms, "is_system": bool(row["is_system"])}


@router.delete("/roles/{role_id}")
async def delete_role(role_id: uuid.UUID, ctx: OrgContext = Depends(get_current_org)):
    _require_admin(ctx)
    conn = await get_connection()
    try:
        role = await conn.fetchrow("SELECT slug, is_system FROM organization_roles WHERE id = $1 AND org_id = $2", role_id, ctx.org_id)
        if not role:
            raise HTTPException(status_code=404, detail="Role not found")
        if role["is_system"]:
            raise HTTPException(status_code=400, detail="Built-in system roles cannot be deleted")
        if await conn.fetchval("SELECT COUNT(*) FROM organization_members WHERE org_id = $1 AND role = $2", ctx.org_id, role["slug"]):
            raise HTTPException(status_code=409, detail="Reassign users from this role before deleting it")
        await conn.execute("DELETE FROM organization_roles WHERE id = $1 AND org_id = $2", role_id, ctx.org_id)
    finally:
        await conn.close()
    return {"status": "deleted", "id": str(role_id)}


@router.get("/members")
async def list_members(ctx: OrgContext = Depends(get_current_org)):
    conn = await get_connection()
    try:
        await ensure_org_roles(conn, ctx.org_id)
        rows = await conn.fetch(
            """
            SELECT m.id AS member_id, m.role, m.project_permissions, m.created_at,
                   u.id AS user_id, u.email, u.full_name, u.is_active, r.name AS role_name
            FROM organization_members m
            JOIN users u ON u.id = m.user_id
            LEFT JOIN organization_roles r ON r.org_id = m.org_id AND r.slug = m.role
            WHERE m.org_id = $1
            ORDER BY m.created_at ASC
            """,
            ctx.org_id,
        )
    finally:
        await conn.close()
    members = []
    for r in rows:
        pp = json.loads(r["project_permissions"]) if isinstance(r["project_permissions"], str) else (r["project_permissions"] or {})
        members.append({
            "member_id": str(r["member_id"]), "user_id": str(r["user_id"]),
            "email": r["email"], "full_name": r["full_name"] or r["email"].split("@")[0],
            "is_active": bool(r["is_active"]), "role": r["role"],
            "role_name": r["role_name"] or r["role"].title(),
            "allowed_project_ids": pp.get("allowed_project_ids"),
        })
    return {"members": members}


@router.post("/members")
async def add_or_create_member(body: MemberCreateRequest, ctx: OrgContext = Depends(get_current_org)):
    _require_admin(ctx)
    email = body.email.strip().lower()
    role_slug = body.role.strip().lower()
    conn = await get_connection()
    try:
        await ensure_org_roles(conn, ctx.org_id)
        valid_role = await conn.fetchrow("SELECT slug, name FROM organization_roles WHERE org_id = $1 AND slug = $2", ctx.org_id, role_slug)
        if not valid_role:
            raise HTTPException(status_code=400, detail=f"Unknown role '{body.role}'")
        user = await conn.fetchrow("SELECT id, email, full_name, is_active FROM users WHERE LOWER(email) = $1", email)
        if not user:
            if len(body.password.strip()) < 6:
                raise HTTPException(status_code=400, detail="Password (min 6 chars) is required when creating a new user")
            hashed = bcrypt.hashpw(body.password.strip().encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
            full_name = body.full_name.strip() or email.split("@")[0]
            user = await conn.fetchrow(
                "INSERT INTO users (email, password_hash, hashed_password, full_name, is_active, managed_by_org_id) VALUES ($1, $2, $2, $3, TRUE, $4) RETURNING id, email, full_name, is_active",
                email, hashed, full_name, ctx.org_id,
            )
        if await conn.fetchval("SELECT 1 FROM organization_members WHERE org_id = $1 AND user_id = $2", ctx.org_id, user["id"]):
            raise HTTPException(status_code=409, detail="User is already a member of this organization")
        proj_perms = {"allowed_project_ids": body.allowed_project_ids} if body.allowed_project_ids else {}
        member = await conn.fetchrow(
            "INSERT INTO organization_members (org_id, user_id, role, project_permissions) VALUES ($1, $2, $3, $4::jsonb) RETURNING id",
            ctx.org_id, user["id"], role_slug, json.dumps(proj_perms),
        )
    finally:
        await conn.close()
    return {
        "member_id": str(member["id"]), "user_id": str(user["id"]),
        "email": user["email"], "full_name": user["full_name"],
        "is_active": bool(user["is_active"]), "role": role_slug,
        "role_name": valid_role["name"], "allowed_project_ids": proj_perms.get("allowed_project_ids"),
    }
@router.patch("/members/{member_id}")
async def update_member(member_id: uuid.UUID, body: MemberUpdateRequest, ctx: OrgContext = Depends(get_current_org)):
    _require_admin(ctx)
    conn = await get_connection()
    try:
        row = await conn.fetchrow("SELECT id, user_id, role, project_permissions FROM organization_members WHERE id = $1 AND org_id = $2", member_id, ctx.org_id)
        if not row:
            raise HTTPException(status_code=404, detail="Member not found")
        new_role = row["role"]
        if body.role is not None:
            role_slug = body.role.strip().lower()
            if not await conn.fetchval("SELECT 1 FROM organization_roles WHERE org_id = $1 AND slug = $2", ctx.org_id, role_slug):
                raise HTTPException(status_code=400, detail=f"Unknown role '{body.role}'")
            if row["role"] == "admin" and role_slug != "admin":
                if int(await conn.fetchval("SELECT COUNT(*) FROM organization_members WHERE org_id = $1 AND role = 'admin'", ctx.org_id) or 0) <= 1:
                    raise HTTPException(status_code=400, detail="Organization must retain at least one Admin")
            new_role = role_slug
        pp = dict((json.loads(row["project_permissions"]) if isinstance(row["project_permissions"], str) else row["project_permissions"]) or {})
        if body.clear_project_restriction:
            pp.pop("allowed_project_ids", None)
        elif body.allowed_project_ids is not None:
            if len(body.allowed_project_ids) == 0:
                pp.pop("allowed_project_ids", None)
            else:
                pp["allowed_project_ids"] = body.allowed_project_ids
        account = await conn.fetchrow("SELECT email, full_name, is_active, managed_by_org_id FROM users WHERE id = $1", row["user_id"])
        changes: dict[str, Any] = {}
        if body.full_name is not None and body.full_name.strip() != (account["full_name"] or ""):
            changes["full_name"] = body.full_name.strip()
        if body.email is not None and body.email.strip() and body.email.strip().lower() != account["email"].lower():
            changes["email"] = body.email.strip().lower()
        if body.password is not None and body.password.strip():
            if len(body.password.strip()) < 6:
                raise HTTPException(status_code=400, detail="New password must be at least 6 characters")
            changes["password_hash"] = changes["hashed_password"] = bcrypt.hashpw(body.password.strip().encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
        if body.is_active is not None and body.is_active != account["is_active"]:
            if row["user_id"] == ctx.user_id:
                raise HTTPException(status_code=400, detail="You cannot deactivate your own account")
            changes["is_active"] = body.is_active
        # An account works in every organization its user belongs to, so an admin may change it
        # only if this organization created it and it is used nowhere else.
        if changes and row["user_id"] != ctx.user_id and (
            account["managed_by_org_id"] != ctx.org_id
            or await conn.fetchval("SELECT 1 FROM organization_members WHERE user_id = $1 AND org_id <> $2 LIMIT 1", row["user_id"], ctx.org_id)
        ):
            raise HTTPException(status_code=403, detail="This account is also used outside your organization, so you cannot change its name, email, password or status. You can change the role or remove the member.")
        if "email" in changes and await conn.fetchval("SELECT 1 FROM users WHERE LOWER(email) = $1 AND id <> $2", changes["email"], row["user_id"]):
            raise HTTPException(status_code=409, detail="Email is already used by another account")
        async with conn.transaction():
            await conn.execute("UPDATE organization_members SET role = $1, project_permissions = $2::jsonb WHERE id = $3 AND org_id = $4", new_role, json.dumps(pp), member_id, ctx.org_id)
            if changes:
                assignments = ", ".join(f"{col} = ${i + 2}" for i, col in enumerate(changes))
                await conn.execute(f"UPDATE users SET {assignments} WHERE id = $1", row["user_id"], *changes.values())
    finally:
        await conn.close()
    return {"status": "updated", "member_id": str(member_id)}


@router.delete("/members/{member_id}")
async def remove_member(member_id: uuid.UUID, ctx: OrgContext = Depends(get_current_org)):
    _require_admin(ctx)
    conn = await get_connection()
    try:
        row = await conn.fetchrow("SELECT user_id, role FROM organization_members WHERE id = $1 AND org_id = $2", member_id, ctx.org_id)
        if not row:
            raise HTTPException(status_code=404, detail="Member not found")
        if row["user_id"] == ctx.user_id:
            raise HTTPException(status_code=400, detail="You cannot remove yourself from the organization")
        if row["role"] == "admin":
            if int(await conn.fetchval("SELECT COUNT(*) FROM organization_members WHERE org_id = $1 AND role = 'admin'", ctx.org_id) or 0) <= 1:
                raise HTTPException(status_code=400, detail="Organization must retain at least one Admin")
        await conn.execute("DELETE FROM organization_members WHERE id = $1 AND org_id = $2", member_id, ctx.org_id)
    finally:
        await conn.close()
    return {"status": "removed", "member_id": str(member_id)}

class OrgUpdateRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)


@router.patch("")
async def update_organization(body: OrgUpdateRequest, ctx: OrgContext = Depends(get_current_org)):
    _require_admin(ctx)
    new_name = body.name.strip()
    conn = await get_connection()
    try:
        row = await conn.fetchrow(
            "UPDATE organizations SET name = $1 WHERE id = $2 RETURNING id, name, slug",
            new_name, ctx.org_id,
        )
        if not row:
            raise HTTPException(status_code=404, detail="Organization not found")
    finally:
        await conn.close()
    return {"id": str(row["id"]), "name": row["name"], "slug": row["slug"]}
class ProjectUpdateRequest(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=500)
    environment: str | None = Field(default=None, max_length=60)


class ProjectDuplicateRequest(BaseModel):
    name: str | None = Field(default=None, max_length=120)


@router.patch("/projects/{project_id}")
async def update_project(project_id: str, body: ProjectUpdateRequest, ctx: OrgContext = Depends(get_current_org)):
    _require_admin(ctx)
    pid = uuid.UUID(project_id)
    conn = await get_connection()
    try:
        row = await conn.fetchrow("SELECT id, name, slug, storage_config FROM projects WHERE id = $1 AND org_id = $2", pid, ctx.org_id)
        if not row:
            raise HTTPException(status_code=404, detail="Project not found")
        new_name = body.name.strip() if body.name and body.name.strip() else row["name"]
        cfg = row["storage_config"] if isinstance(row["storage_config"], dict) else json.loads(row["storage_config"] or "{}")
        if body.description is not None:
            cfg["description"] = body.description.strip()
        if body.environment is not None:
            cfg["environment"] = body.environment.strip()
        updated = await conn.fetchrow(
            "UPDATE projects SET name = $1, storage_config = $2::jsonb, updated_at = NOW() WHERE id = $3 AND org_id = $4 RETURNING id, name, slug, storage_config",
            new_name, json.dumps(cfg), pid, ctx.org_id,
        )
    finally:
        await conn.close()
    return {"id": str(updated["id"]), "name": updated["name"], "slug": updated["slug"], "storage_config": cfg}


@router.post("/projects/{project_id}/duplicate", status_code=201)
async def duplicate_project(project_id: str, body: ProjectDuplicateRequest, ctx: OrgContext = Depends(get_current_org)):
    _require_admin(ctx)
    src_pid = uuid.UUID(project_id)
    conn = await get_connection()
    try:
        async with conn.transaction():
            src = await conn.fetchrow("SELECT id, name, storage_config FROM projects WHERE id = $1 AND org_id = $2", src_pid, ctx.org_id)
            if not src:
                raise HTTPException(status_code=404, detail="Source project not found")
            new_name = body.name.strip() if body.name and body.name.strip() else f"{src['name']} (Copy)"
            new_slug = f"{_slugify(new_name)}-{uuid.uuid4().hex[:6]}"
            cfg_json = src["storage_config"] if isinstance(src["storage_config"], str) else json.dumps(src["storage_config"] or {})
            new_pid = await conn.fetchval(
                "INSERT INTO projects (org_id, name, slug, storage_config) VALUES ($1, $2, $3, $4::jsonb) RETURNING id",
                ctx.org_id, new_name, new_slug, cfg_json,
            )

            # 1. Clone Connectors and track old_id -> new_id map for workflow remapping
            conn_id_map: dict[str, str] = {}
            connectors = await conn.fetch("SELECT * FROM connectors WHERE org_id = $1 AND project_id = $2", ctx.org_id, src_pid)
            for c in connectors:
                old_cid = str(c["id"])
                new_cid = f"conn_{uuid.uuid4().hex[:12]}"
                conn_id_map[old_cid] = new_cid
                cols = [k for k in c.keys() if k not in ("id", "project_id", "created_at", "updated_at")]
                vals = [c[k] for k in cols]
                placeholders = ", ".join(f"${i+3}" for i in range(len(cols)))
                col_sql = ", ".join(["id", "project_id"] + cols)
                await conn.execute(f"INSERT INTO connectors ({col_sql}) VALUES ($1, $2, {placeholders})", new_cid, new_pid, *vals)

            # 2. Clone Embedding Models
            models = await conn.fetch("SELECT * FROM embedding_models WHERE org_id = $1 AND project_id = $2", ctx.org_id, src_pid)
            for m in models:
                new_mid = f"mdl_{uuid.uuid4().hex[:12]}"
                cols = [k for k in m.keys() if k not in ("id", "project_id", "created_at", "updated_at")]
                vals = [m[k] for k in cols]
                placeholders = ", ".join(f"${i+3}" for i in range(len(cols)))
                col_sql = ", ".join(["id", "project_id"] + cols)
                await conn.execute(f"INSERT INTO embedding_models ({col_sql}) VALUES ($1, $2, {placeholders})", new_mid, new_pid, *vals)

            # 3. Clone Workflows & State Flows (remapping cloned connector IDs inside states JSON)
            flows = await conn.fetch("SELECT * FROM flw_state_machine WHERE org_id = $1 AND project_id = $2", ctx.org_id, src_pid)
            for f in flows:
                cols = [k for k in f.keys() if k not in ("id", "project_id", "created_at", "updated_at")]
                vals = []
                for k in cols:
                    v = f[k]
                    if k == "states" and v is not None:
                        s_text = v if isinstance(v, str) else json.dumps(v)
                        for old_cid, new_cid in conn_id_map.items():
                            s_text = s_text.replace(old_cid, new_cid)
                        v = s_text if isinstance(v, str) else json.loads(s_text)
                    vals.append(v)
                placeholders = ", ".join(f"${i+2}" for i in range(len(cols)))
                col_sql = ", ".join(["project_id"] + cols)
                await conn.execute(f"INSERT INTO flw_state_machine ({col_sql}) VALUES ($1, {placeholders})", new_pid, *vals)

            # 4. Clone Templates, API Registry & Global Variables
            for tbl in ("flw_state_templates", "flw_api_registry", "flw_global_variables"):
                # A webhook address can exist only once, so the copy needs a new address and gets no entry here.
                skip = " AND file_path <> 'webhook'" if tbl == "flw_api_registry" else ""
                rows = await conn.fetch(f"SELECT * FROM {tbl} WHERE org_id = $1 AND project_id = $2{skip}", ctx.org_id, src_pid)
                for r in rows:
                    cols = [k for k in r.keys() if k not in ("id", "project_id", "created_at", "updated_at")]
                    vals = [r[k] for k in cols]
                    placeholders = ", ".join(f"${i+2}" for i in range(len(cols)))
                    col_sql = ", ".join(["project_id"] + cols)
                    await conn.execute(f"INSERT INTO {tbl} ({col_sql}) VALUES ($1, {placeholders})", new_pid, *vals)
    finally:
        await conn.close()
    return {"id": str(new_pid), "org_id": str(ctx.org_id), "name": new_name, "slug": new_slug, "cloned_connectors": len(connectors), "cloned_flows": len(flows)}
@router.delete("/projects/{project_id}")
async def delete_project(project_id: str, ctx: OrgContext = Depends(get_current_org)):
    _require_admin(ctx)
    pid = uuid.UUID(project_id)
    conn = await get_connection()
    try:
        total = await conn.fetchval("SELECT COUNT(*) FROM projects WHERE org_id = $1", ctx.org_id)
        if (total or 0) <= 1:
            raise HTTPException(status_code=400, detail="Cannot delete the only project in the organization")
        deleted = await conn.fetchval(
            "DELETE FROM projects WHERE id = $1 AND org_id = $2 RETURNING id",
            pid, ctx.org_id,
        )
        if not deleted:
            raise HTTPException(status_code=404, detail="Project not found")
    finally:
        await conn.close()
    return {"deleted": True, "id": project_id}
class MoveFlowRequest(BaseModel):
    target_project_id: str


@router.post("/flows/{flow_id}/move")
async def move_flow_to_project(flow_id: int, body: MoveFlowRequest, ctx: OrgContext = Depends(get_current_org)):
    target = await open_project(ctx, _uuid(body.target_project_id, "project ID"))
    target_pid = target.project_id
    conn = await get_connection()
    try:
        source_pid = await conn.fetchval("SELECT project_id FROM flw_state_machine WHERE id = $1 AND org_id = $2", flow_id, ctx.org_id)
        if not source_pid:
            raise HTTPException(status_code=404, detail="Workflow not found")
        source = await open_project(ctx, source_pid)
        # The copy brings its connectors, with their saved credentials, into the target project.
        if not source.has_permission(Permission.FLOWS_READ) or not all(
            target.has_permission(p) for p in (Permission.FLOWS_WRITE, Permission.CONNECTORS_WRITE)
        ):
            raise HTTPException(status_code=403, detail="You need permission to edit workflows and connectors in the target project")
        async with conn.transaction():
            flow = await conn.fetchrow("SELECT * FROM flw_state_machine WHERE id = $1 AND org_id = $2", flow_id, ctx.org_id)
            if not flow:
                raise HTTPException(status_code=404, detail="Workflow not found")

            if flow["project_id"] == target_pid:
                return {"copied": False, "detail": "Workflow is already in this project"}

            raw_states = flow["states"]
            states_str = raw_states if isinstance(raw_states, str) else json.dumps(raw_states or [])

            # Clone any connectors referenced by this workflow into the target project and remap IDs
            conn_refs = set(re.findall(r"conn_[a-f0-9]{12}", states_str))
            conn_id_map: dict[str, str] = {}
            for old_cid in conn_refs:
                src_conn = await conn.fetchrow("SELECT * FROM connectors WHERE id = $1 AND org_id = $2", old_cid, ctx.org_id)
                if src_conn and src_conn["project_id"] != target_pid:
                    new_cid = f"conn_{uuid.uuid4().hex[:12]}"
                    cols = [k for k in src_conn.keys() if k not in ("id", "project_id", "created_at", "updated_at")]
                    vals = [src_conn[k] for k in cols]
                    placeholders = ", ".join(f"${i+3}" for i in range(len(cols)))
                    col_sql = ", ".join(["id", "project_id"] + cols)
                    await conn.execute(f"INSERT INTO connectors ({col_sql}) VALUES ($1, $2, {placeholders})", new_cid, target_pid, *vals)
                    states_str = states_str.replace(old_cid, new_cid)
                    conn_id_map[old_cid] = new_cid

            updated_states = states_str if isinstance(raw_states, str) else json.loads(states_str)
            flow_cols = [k for k in flow.keys() if k not in ("id", "project_id", "created_at", "updated_at")]
            flow_vals = [updated_states if k == "states" else flow[k] for k in flow_cols]
            placeholders = ", ".join(f"${i+2}" for i in range(len(flow_cols)))
            col_sql = ", ".join(["project_id"] + flow_cols)
            new_flow_id = await conn.fetchval(
                f"INSERT INTO flw_state_machine ({col_sql}) VALUES ($1, {placeholders}) RETURNING id",
                target_pid, *flow_vals,
            )

            # Also clone the event trigger. A webhook address can exist only once, so the copy needs a new one.
            ev_row = await conn.fetchrow("SELECT * FROM flw_event_triggers WHERE flow_id = $1 AND org_id = $2", flow_id, ctx.org_id)
            if ev_row:
                ev_cols = [k for k in ev_row.keys() if k not in ("id", "flow_id", "project_id", "created_at", "updated_at")]
                ev_vals = [conn_id_map.get(ev_row[k], ev_row[k]) if k == "connector_id" else ev_row[k] for k in ev_cols]
                ev_ph = ", ".join(f"${i+3}" for i in range(len(ev_cols)))
                ev_sql = ", ".join(["flow_id", "project_id"] + ev_cols)
                await conn.execute(f"INSERT INTO flw_event_triggers ({ev_sql}) VALUES ($1, $2, {ev_ph})", new_flow_id, target_pid, *ev_vals)

    finally:
        await conn.close()
    return {"copied": True, "flow_id": new_flow_id, "flow_name": flow["flow_name"], "target_project_id": str(target_pid)}



@router.get("/server-instances/check-port")
async def api_check_server_port(org_id: str, host: str = "127.0.0.1", port: int = 8001, ctx: OrgContext = Depends(_server_admin)):
    import socket
    bind_host = "127.0.0.1" if host.strip() in ("", "localhost", "127.0.0.1", "0.0.0.0") else host.strip()
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.settimeout(1.0)
            s.bind((bind_host, int(port)))
        return {"available": True, "host": bind_host, "port": int(port), "message": f"Port {port} is available on {bind_host}"}
    except OSError as exc:
        return {"available": False, "host": bind_host, "port": int(port), "message": f"Port {port} is already in use on {bind_host}"}

@router.get("/server-instances")
async def api_list_server_instances(org_id: str, project_id: str | None = None, ctx: OrgContext = Depends(get_current_org)):
    from services.server_manager import list_server_instances
    from services.job_dispatcher import get_current_worker_id
    items = await list_server_instances(str(ctx.org_id), project_id=project_id)
    return {"current_worker_id": get_current_worker_id(), "instances": items}

@router.post("/server-instances")
async def api_create_server_instance(
    org_id: str,
    payload: dict[str, Any],
    ctx: OrgContext = Depends(_server_admin),
):
    from services.server_manager import ensure_server_instances_table
    name = str(payload.get("name") or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Server instance name is required")
    await _check_server_settings(payload, ctx)
    runtime_type = str(payload.get("runtime_type") or "local").strip().lower()
    host = str(payload.get("host") or "127.0.0.1").strip() or "127.0.0.1"
    port = int(payload.get("port") or 8001)
    worker_group = str(payload.get("worker_group") or "default").strip() or "default"
    memory_limit_mb = max(256, int(payload.get("memory_limit_mb") or 2048))
    max_concurrent_jobs = max(1, int(payload.get("max_concurrent_jobs") or 4))
    docker_image = str(payload.get("docker_image") or "loadai-backend:latest").strip()
    extra_args = str(payload.get("extra_args") or "").strip()
    project_id = str(payload.get("project_id") or "").strip() or None

    conn = await get_connection()
    try:
        await ensure_server_instances_table(conn)
        new_id = await conn.fetchval("""
            INSERT INTO flw_server_instances (
                org_id, project_id, name, runtime_type, host, port, worker_group,
                memory_limit_mb, max_concurrent_jobs, docker_image, extra_args
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
            RETURNING id
        """, str(ctx.org_id), project_id, name, runtime_type, host, port, worker_group, memory_limit_mb, max_concurrent_jobs, docker_image, extra_args)
        return {"id": new_id, "name": name}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    finally:
        await conn.close()

def _require_self_hosted_server_ops() -> None:
    import os
    from services.storage_provider import is_saas_mode
    if is_saas_mode() and os.getenv("ALLOW_SAAS_SERVER_CONTROL", "false").lower() != "true":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Starting, stopping, or provisioning server processes is restricted to the platform operator in SaaS mode",
        )


@router.post("/server-instances/{instance_id}/start")
async def api_start_server_instance(org_id: str, instance_id: int, ctx: OrgContext = Depends(_own_server)):
    _require_self_hosted_server_ops()
    from services.server_manager import start_server_instance
    try:
        return await start_server_instance(instance_id)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

@router.post("/server-instances/{instance_id}/stop")
async def api_stop_server_instance(org_id: str, instance_id: int, ctx: OrgContext = Depends(_own_server)):
    _require_self_hosted_server_ops()
    from services.server_manager import stop_server_instance
    try:
        return await stop_server_instance(instance_id)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

@router.delete("/server-instances/{instance_id}")
async def api_delete_server_instance(org_id: str, instance_id: int, ctx: OrgContext = Depends(_own_server)):
    from services.server_manager import stop_server_instance
    await stop_server_instance(instance_id)
    conn = await get_connection()
    try:
        await conn.execute("DELETE FROM flw_server_instances WHERE id = $1", instance_id)
        return {"deleted": True, "id": instance_id}
    finally:
        await conn.close()

@router.post("/server-instances/{instance_id}/provision")
async def api_provision_server_instance(org_id: str, instance_id: int, ctx: OrgContext = Depends(_own_server)):
    _require_self_hosted_server_ops()
    from services.server_manager import provision_server_instance
    try:
        return await provision_server_instance(instance_id)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

@router.put("/server-instances/{instance_id}")
async def api_update_server_instance(org_id: str, instance_id: int, payload: dict[str, Any], ctx: OrgContext = Depends(_own_server)):
    from services.server_manager import update_server_instance
    conn = await get_connection()
    try:
        current_name = await conn.fetchval("SELECT name FROM flw_server_instances WHERE id = $1", instance_id)
    finally:
        await conn.close()
    await _check_server_settings(payload, ctx, current_name)
    try:
        return await update_server_instance(instance_id, payload)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

@router.get("/server-instances/{instance_id}/logs")
async def api_get_server_instance_logs(org_id: str, instance_id: int, ctx: OrgContext = Depends(_own_server)):
    from services.server_manager import get_server_instance_logs
    try:
        return await get_server_instance_logs(instance_id)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/server-instances/{instance_id}/telemetry")
async def api_get_server_instance_telemetry(org_id: str, instance_id: int, ctx: OrgContext = Depends(get_current_org)):
    from services.server_manager import get_server_instance_telemetry
    try:
        return await get_server_instance_telemetry(instance_id, org_id=str(ctx.org_id))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

@router.post("/server-instances/{instance_id}/jobs/{job_id}/cancel")
async def api_cancel_server_instance_job(org_id: str, instance_id: int, job_id: int, ctx: OrgContext = Depends(_own_server)):
    _require_admin(ctx)
    from services.server_manager import cancel_server_instance_job
    try:
        return await cancel_server_instance_job(instance_id, job_id, org_id=str(ctx.org_id))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))

@router.post("/server-instances/{instance_id}/purge-stuck")
async def api_purge_stuck(org_id: str, instance_id: int, ctx: OrgContext = Depends(_own_server)):
    _require_admin(ctx)
    from services.server_manager import purge_server_instance_stuck_jobs
    return await purge_server_instance_stuck_jobs(instance_id, org_id=str(ctx.org_id))
