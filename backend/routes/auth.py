from __future__ import annotations

import os
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import bcrypt
import jwt
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
import core.config as config
from core.auth import OrgContext, get_current_org, get_current_user
from core.database import get_connection
from core.permissions import OrgRole, Permission

router = APIRouter(tags=["Authentication & Workspaces"])


def _deployment_mode() -> str:
    return os.getenv("DEPLOYMENT_MODE", getattr(config, "DEPLOYMENT_MODE", "self_hosted")).lower()


def _slugify(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", value.strip().lower()).strip("-")
    return slug or f"ws-{uuid.uuid4().hex[:6]}"


def _hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def _verify_password(password: str, hashed: str) -> bool:
    if not hashed:
        return False
    try:
        return bcrypt.checkpw(password.encode("utf-8"), hashed.encode("utf-8"))
    except Exception:
        return False


def _create_token(user_id: uuid.UUID, email: str) -> str:
    secret = getattr(config, "JWT_SECRET_KEY", "dev-local-loadai-secret-change-in-prod")
    alg = getattr(config, "JWT_ALGORITHM", "HS256")
    exp_mins = int(getattr(config, "JWT_EXPIRE_MINUTES", 60 * 24 * 7))
    payload = {
        "sub": str(user_id),
        "email": email,
        "exp": datetime.now(timezone.utc) + timedelta(minutes=exp_mins),
    }
    return jwt.encode(payload, secret, algorithm=alg)


class RegisterRequest(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=6, max_length=128)
    full_name: str = Field(default="", max_length=255)
    org_name: str = Field(..., min_length=1, max_length=120)
    project_name: str = Field(default="Default Project", max_length=120)


class LoginRequest(BaseModel):
    email: str
    password: str


class CreateProjectRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)


@router.post("/auth/register")
async def register(body: RegisterRequest) -> dict[str, Any]:
    email = body.email.strip().lower()
    org_name = body.org_name.strip()
    org_slug = f"{_slugify(org_name)}-{uuid.uuid4().hex[:6]}"
    pw_hash = _hash_password(body.password)

    conn = await get_connection()
    try:
        async with conn.transaction():
            existing = await conn.fetchval("SELECT id FROM users WHERE LOWER(email) = $1", email)
            if existing:
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email is already registered")

            user_id = await conn.fetchval(
                """
                INSERT INTO users (email, password_hash, full_name, is_active)
                VALUES ($1, $2, $3, TRUE)
                RETURNING id
                """,
                email,
                pw_hash,
                body.full_name.strip() or email.split("@")[0],
            )
            org_id = await conn.fetchval(
                """
                INSERT INTO organizations (name, slug, plan)
                VALUES ($1, $2, 'free')
                RETURNING id
                """,
                org_name,
                org_slug,
            )
            await conn.execute("UPDATE users SET managed_by_org_id = $1 WHERE id = $2", org_id, user_id)
            await conn.execute(
                """
                INSERT INTO organization_members (org_id, user_id, role, project_permissions)
                VALUES ($1, $2, $3, '{}'::jsonb)
                """,
                org_id,
                user_id,
                OrgRole.ADMIN.value,
            )
            proj_name = body.project_name.strip() or "Default Project"
            proj_slug = _slugify(proj_name)
            project_id = await conn.fetchval(
                """
                INSERT INTO projects (org_id, name, slug, storage_config)
                VALUES ($1, $2, $3, '{}'::jsonb)
                RETURNING id
                """,
                org_id,
                proj_name,
                proj_slug,
            )
            from routes.org_admin import ensure_org_roles
            await ensure_org_roles(conn, org_id)
    finally:
        await conn.close()

    token = _create_token(user_id, email)
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"id": str(user_id), "email": email, "full_name": body.full_name.strip() or email.split("@")[0]},
        "org": {"id": str(org_id), "name": org_name, "slug": org_slug, "role": OrgRole.ADMIN.value},
        "project": {"id": str(project_id), "org_id": str(org_id), "name": "Default Project", "slug": "default"},
    }


@router.post("/auth/login")
async def login(body: LoginRequest) -> dict[str, Any]:
    email = body.email.strip().lower()
    conn = await get_connection()
    try:
        row = await conn.fetchrow(
            "SELECT id, email, password_hash, full_name, is_active FROM users WHERE LOWER(email) = $1",
            email,
        )
    finally:
        await conn.close()

    if not row or not row["is_active"] or not _verify_password(body.password, row["password_hash"]):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")

    token = _create_token(row["id"], row["email"])
    return {
        "access_token": token,
        "token_type": "bearer",
        "user": {"id": str(row["id"]), "email": row["email"], "full_name": row["full_name"]},
    }


@router.get("/auth/me")
async def get_me(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    conn = await get_connection()
    try:
        org_rows = await conn.fetch(
            """
            SELECT o.id, o.name, o.slug, m.role
            FROM organizations o
            JOIN organization_members m ON m.org_id = o.id
            WHERE m.user_id = $1
            ORDER BY o.created_at ASC
            """,
            user["id"],
        )
    finally:
        await conn.close()

    return {
        "deployment_mode": _deployment_mode(),
        "user": {"id": str(user["id"]), "email": user["email"], "full_name": user["full_name"]},
        "orgs": [
            {"id": str(r["id"]), "name": r["name"], "slug": r["slug"], "role": r["role"]}
            for r in org_rows
        ],
    }


@router.get("/orgs/{org_id}/projects")
async def list_org_projects(org_ctx: OrgContext = Depends(get_current_org)) -> dict[str, Any]:
    conn = await get_connection()
    try:
        rows = await conn.fetch(
            """
            SELECT id, org_id, name, slug, created_at
            FROM projects
            WHERE org_id = $1
            ORDER BY created_at ASC
            """,
            org_ctx.org_id,
        )
    finally:
        await conn.close()

    return {
        "projects": [
            {
                "id": str(r["id"]),
                "org_id": str(r["org_id"]),
                "name": r["name"],
                "slug": r["slug"],
            }
            for r in rows
        ]
    }


@router.post("/orgs/{org_id}/projects")
async def create_org_project(
    body: CreateProjectRequest,
    org_ctx: OrgContext = Depends(get_current_org),
) -> dict[str, Any]:
    if not org_ctx.has_permission(Permission.PROJECTS_WRITE):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Insufficient permissions to create project")

    name = body.name.strip()
    slug = f"{_slugify(name)}-{uuid.uuid4().hex[:6]}"
    conn = await get_connection()
    try:
        row = await conn.fetchrow(
            """
            INSERT INTO projects (org_id, name, slug, storage_config)
            VALUES ($1, $2, $3, '{}'::jsonb)
            RETURNING id, org_id, name, slug
            """,
            org_ctx.org_id,
            name,
            slug,
        )
    finally:
        await conn.close()

    return {
        "id": str(row["id"]),
        "org_id": str(row["org_id"]),
        "name": row["name"],
        "slug": row["slug"],
    }




