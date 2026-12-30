"""Authentication: tokens, login and workspace headers."""
import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pytest

import core.config as config

pytestmark = pytest.mark.security


def _token(user_id: str, *, secret: str | None = None, minutes: int = 5, algorithm: str = "HS256") -> str:
    payload = {"sub": user_id, "exp": datetime.now(timezone.utc) + timedelta(minutes=minutes)}
    key = "" if algorithm == "none" else (secret or config.JWT_SECRET_KEY)
    return jwt.encode(payload, key, algorithm=algorithm)


async def _user_id(tenant) -> str:
    return (await tenant.request("GET", "/auth/me")).json()["user"]["id"]


async def test_register_login_and_me(alice):
    me = await alice.request("GET", "/auth/me")
    assert me.status_code == 200
    body = me.json()
    assert body["deployment_mode"] == "saas"
    assert body["user"]["email"] == alice.email
    assert [(o["id"], o["role"]) for o in body["orgs"]] == [(alice.org_id, "admin")]


async def test_missing_token_is_rejected(client):
    assert (await client.get("/auth/me")).status_code == 401


async def test_valid_token_control_case(client, alice):
    """Proves the forged-token tests below fail because of the forgery."""
    token = _token(await _user_id(alice))
    assert (await client.get("/auth/me", headers={"Authorization": f"Bearer {token}"})).status_code == 200


@pytest.mark.parametrize("kwargs", [
    pytest.param({"secret": "attacker-secret-attacker-secret-0000"}, id="wrong-secret"),
    pytest.param({"minutes": -5}, id="expired"),
    pytest.param({"algorithm": "none"}, id="alg-none"),
])
async def test_forged_or_expired_tokens_are_rejected(client, alice, kwargs):
    token = _token(await _user_id(alice), **kwargs)
    assert (await client.get("/auth/me", headers={"Authorization": f"Bearer {token}"})).status_code == 401


async def test_token_for_unknown_user_is_rejected(client):
    token = _token(str(uuid.uuid4()))
    assert (await client.get("/auth/me", headers={"Authorization": f"Bearer {token}"})).status_code == 401


async def test_wrong_password_and_unknown_email_look_the_same(client, alice):
    wrong = await client.post("/auth/login", json={"email": alice.email, "password": "not-the-password"})
    unknown = await client.post("/auth/login", json={"email": "nobody@example.com", "password": "not-the-password"})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()


async def test_duplicate_email_is_rejected_case_insensitively(client, alice):
    res = await client.post("/auth/register", json={
        "email": alice.email.upper(), "password": "Another-Pass1", "org_name": "Copycat",
    })
    assert res.status_code == 409


async def test_password_is_stored_hashed(alice, db):
    stored = await db.fetchval("SELECT password_hash FROM users WHERE email = $1", alice.email)
    assert stored.startswith("$2")


async def test_deactivated_user_loses_access_immediately(alice):
    dev = await alice.add_member("developer")
    assert (await dev.request("GET", "/state-flows")).status_code == 200
    res = await alice.request("PATCH", f"/orgs/{alice.org_id}/members/{dev.extra['member_id']}", json={"is_active": False})
    assert res.status_code == 200, res.text
    assert (await dev.request("GET", "/state-flows")).status_code == 401


async def test_workspace_headers_are_required_and_validated(client, alice):
    auth = {"Authorization": f"Bearer {alice.token}"}
    assert (await client.get("/state-flows", headers=auth)).status_code == 400
    assert (await client.get("/state-flows", headers={**auth, "X-Org-ID": alice.org_id})).status_code == 400
    assert (await client.get("/state-flows", headers={**alice.headers, "X-Org-ID": "not-a-uuid"})).status_code == 400
