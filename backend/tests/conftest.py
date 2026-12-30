"""Shared fixtures: disposable database, SaaS configuration, HTTP client and tenants.

The environment is set *before* any application module is imported, because
core.config reads it at import time. Connection credentials come from the
environment or backend/.env, but the database is always the test one.
"""
from __future__ import annotations

import os
import shutil
import sys
import tempfile
import uuid
from dataclasses import dataclass, field
from pathlib import Path

import httpx
import pytest
import pytest_asyncio
from cryptography.fernet import Fernet

BACKEND = Path(__file__).resolve().parents[1]
for entry in (str(BACKEND), str(Path(__file__).resolve().parent)):
    if entry not in sys.path:
        sys.path.insert(0, entry)

STORAGE = Path(tempfile.mkdtemp(prefix="loadai_tests_"))
os.environ.update({
    "DB_NAME": os.getenv("LOADAI_TEST_DB", "loadai_test"),
    "DEPLOYMENT_MODE": "saas",
    "SELF_HOSTED_AUTO_LOGIN": "false",
    "STORAGE_ROOT": str(STORAGE),
    "EMBEDDING_ALLOW_HASH_FALLBACK": "true",
    # Never use the real application secrets in tests.
    "JWT_SECRET_KEY": "automated-tests-jwt-secret-0123456789",
    "APP_SECRET_KEY": "automated-tests-app-secret-0123456789",
    "ENCRYPTION_KEY": Fernet.generate_key().decode(),
})

from support.database import build_schema, create_database, drop_database  # noqa: E402

PASSWORD = "Test-Passw0rd!"


def _require_ok(res: httpx.Response) -> None:
    """Setup check. Not an assert, so known_bug() tests cannot mistake broken setup for the bug."""
    if res.status_code != 200:
        raise RuntimeError(f"Test setup failed: {res.request.method} {res.request.url} -> {res.status_code} {res.text}")


@dataclass
class Tenant:
    """A signed-in user working in one organization and project."""

    client: httpx.AsyncClient
    token: str
    org_id: str
    project_id: str
    email: str
    extra: dict = field(default_factory=dict)

    @property
    def headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self.token}",
            "X-Org-ID": self.org_id,
            "X-Project-ID": self.project_id,
        }

    async def request(self, method: str, url: str, **kwargs) -> httpx.Response:
        headers = {**self.headers, **kwargs.pop("headers", {})}
        return await self.client.request(method, url, headers=headers, **kwargs)

    async def create_connector(self, name: str = "Conn", **overrides) -> dict:
        body = {"name": name, "category": "storage", "provider": "local_files", "config": {"directory": "docs"}}
        res = await self.request("POST", "/api/connectors", json={**body, **overrides})
        _require_ok(res)
        return res.json()

    async def create_flow(self, name: str = "Flow", **overrides) -> int:
        body = {"flow_name": name, "folder_name": "Tests", "states": [], "edges": []}
        res = await self.request("POST", "/state-flows", json={**body, **overrides})
        _require_ok(res)
        return res.json()["id"]

    async def add_member(self, role: str, allowed_project_ids: list[str] | None = None) -> "Tenant":
        """Create a user with `role` in this organization and sign them in."""
        email = f"{role}-{uuid.uuid4().hex[:8]}@example.com"
        res = await self.request("POST", f"/orgs/{self.org_id}/members", json={
            "email": email, "full_name": role, "password": PASSWORD, "role": role,
            "allowed_project_ids": allowed_project_ids,
        })
        _require_ok(res)
        login = await self.client.post("/auth/login", json={"email": email, "password": PASSWORD})
        _require_ok(login)
        return Tenant(self.client, login.json()["access_token"], self.org_id, self.project_id, email,
                      {"member_id": res.json()["member_id"]})


@pytest_asyncio.fixture(scope="session")
async def database():
    """Fresh database for the run; dropped at the end unless LOADAI_KEEP_TEST_DB=1."""
    import core.database as db
    from core.config import DATABASE_CONFIG

    await create_database(DATABASE_CONFIG)
    try:
        await build_schema()
        yield DATABASE_CONFIG
    finally:
        await db.close_pool()
        if os.getenv("LOADAI_KEEP_TEST_DB") != "1":
            await drop_database(DATABASE_CONFIG)
        shutil.rmtree(STORAGE, ignore_errors=True)


@pytest_asyncio.fixture
async def db(database):
    """A pooled connection for arranging data or checking what was stored."""
    from core.database import get_connection

    conn = await get_connection()
    try:
        yield conn
    finally:
        await conn.close()


@pytest_asyncio.fixture(scope="session")
async def client(database):
    # ASGITransport does not run the lifespan, so no background workers start.
    import main

    transport = httpx.ASGITransport(app=main.app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test", timeout=60) as http:
        yield http


@pytest.fixture
def make_tenant(client):
    async def _make(label: str = "tenant") -> Tenant:
        email = f"{label}-{uuid.uuid4().hex[:8]}@example.com"
        res = await client.post("/auth/register", json={
            "email": email, "password": PASSWORD, "full_name": label, "org_name": f"{label} org",
        })
        _require_ok(res)
        data = res.json()
        return Tenant(client, data["access_token"], data["org"]["id"], data["project"]["id"], email)

    return _make


@pytest_asyncio.fixture
async def alice(make_tenant) -> Tenant:
    return await make_tenant("alice")


@pytest_asyncio.fixture
async def bob(make_tenant) -> Tenant:
    """Admin of a different organization than `alice`."""
    return await make_tenant("bob")


@pytest.fixture
def storage_root() -> Path:
    return STORAGE
