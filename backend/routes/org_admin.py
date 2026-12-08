from __future__ import annotations

import json
import re
import uuid
from typing import Any

import bcrypt
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from auth import OrgContext, get_current_org
from database import get_connection
from permissions import Permission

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
                "INSERT INTO users (email, password_hash, hashed_password, full_name, is_active) VALUES ($1, $2, $2, $3, TRUE) RETURNING id, email, full_name, is_active",
                email, hashed, full_name,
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
        await conn.execute("UPDATE organization_members SET role = $1, project_permissions = $2::jsonb WHERE id = $3 AND org_id = $4", new_role, json.dumps(pp), member_id, ctx.org_id)
        if body.full_name is not None:
            await conn.execute("UPDATE users SET full_name = $1 WHERE id = $2", body.full_name.strip(), row["user_id"])
        if body.email is not None and body.email.strip():
            new_email = body.email.strip().lower()
            taken = await conn.fetchval("SELECT 1 FROM users WHERE LOWER(email) = $1 AND id <> $2", new_email, row["user_id"])
            if taken:
                raise HTTPException(status_code=409, detail="Email is already used by another account")
            await conn.execute("UPDATE users SET email = $1 WHERE id = $2", new_email, row["user_id"])
        if body.password is not None and body.password.strip():
            if len(body.password.strip()) < 6:
                raise HTTPException(status_code=400, detail="New password must be at least 6 characters")
            hashed = bcrypt.hashpw(body.password.strip().encode("utf-8"), bcrypt.gensalt()).decode("utf-8")
            await conn.execute("UPDATE users SET password_hash = $1, hashed_password = $1 WHERE id = $2", hashed, row["user_id"])
        if body.is_active is not None:
            if row["user_id"] == ctx.user_id and not body.is_active:
                raise HTTPException(status_code=400, detail="You cannot deactivate your own account")
            await conn.execute("UPDATE users SET is_active = $1 WHERE id = $2", body.is_active, row["user_id"])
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
