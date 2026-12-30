"""Credentials must be encrypted in the database and masked in every response."""
import base64
import json
import uuid
from urllib.parse import parse_qs, urlparse

import pytest

from core.credential_vault import decrypt_secrets, split_and_encrypt_config
from support.markers import known_bug

pytestmark = pytest.mark.security


@pytest.fixture
def secret() -> str:
    return f"sk-secret-{uuid.uuid4().hex}"


async def _stored(db, connector_id: str):
    return await db.fetchrow(
        "SELECT config_json, credentials_json, encrypted_secrets FROM connectors WHERE id = $1", connector_id
    )


def test_encryption_round_trip():
    public, blob = split_and_encrypt_config({"host": "db", "password": "p@ss"})
    assert public == {"host": "db"}
    assert b"p@ss" not in blob
    assert decrypt_secrets(blob) == {"password": "p@ss"}


async def test_secret_is_masked_in_every_response(alice, secret):
    conn = await alice.create_connector("Vault", credentials={"api_key": secret})
    url = f"/api/connectors/{conn['id']}"
    responses = {
        "create": json.dumps(conn),
        "get": (await alice.request("GET", url)).text,
        "list": (await alice.request("GET", "/api/connectors")).text,
        "update": (await alice.request("PUT", url, json={"name": "Vault 2"})).text,
        "duplicate": (await alice.request("POST", f"{url}/duplicate")).text,
    }
    assert [name for name, text in responses.items() if secret in text] == []
    assert all("****" in text for text in responses.values())


async def test_secret_is_encrypted_at_rest(alice, db, secret):
    conn = await alice.create_connector("Vault", credentials={"api_key": secret})
    row = await _stored(db, conn["id"])
    assert secret not in str(dict(row))
    assert decrypt_secrets(row["encrypted_secrets"]) == {"api_key": secret}


async def test_saving_the_masked_value_keeps_the_real_secret(alice, db, secret):
    conn = await alice.create_connector("Vault", credentials={"api_key": secret})
    masked = conn["credentials"]["api_key"]
    res = await alice.request("PUT", f"/api/connectors/{conn['id']}", json={"credentials": {"api_key": masked}})
    assert res.status_code == 200, res.text
    assert decrypt_secrets((await _stored(db, conn["id"]))["encrypted_secrets"]) == {"api_key": secret}


async def test_short_secret_is_fully_masked(alice):
    conn = await alice.create_connector("Vault", credentials={"password": "abc123"})
    assert conn["credentials"]["password"] == "****"


async def test_password_in_connection_uri_is_masked_in_responses(alice):
    conn = await alice.create_connector(
        "URI", category="db", provider="pgvector", config={"connection_uri": "postgresql://u:hunter2pw@db.example.com/x"},
    )
    assert "hunter2pw" not in json.dumps(conn)
    assert "hunter2pw" not in (await alice.request("GET", "/api/connectors")).text


@known_bug("a password inside connection_uri is stored in plain text in config_json")
async def test_password_in_connection_uri_is_encrypted_at_rest(alice, db):
    conn = await alice.create_connector(
        "URI", category="db", provider="pgvector", config={"connection_uri": "postgresql://u:hunter2pw@db.example.com/x"},
    )
    assert "hunter2pw" not in (await _stored(db, conn["id"]))["config_json"]


@known_bug("embedding model API keys are stored in plain text")
async def test_model_api_key_is_encrypted_at_rest(alice, db, secret):
    res = await alice.request("POST", "/api/models", json={
        "name": "Keyed", "model_id": f"keyed/{uuid.uuid4().hex}", "provider": "openai", "dimensions": 8, "api_key": secret,
    })
    if res.status_code != 201:
        pytest.fail(f"setup: {res.text}", pytrace=False)
    assert secret not in res.text
    assert await db.fetchval("SELECT api_key FROM embedding_models WHERE id = $1", res.json()["model"]["id"]) != secret


@known_bug("the Google OAuth client secret is put in the browser URL inside the unsigned state value")
async def test_oauth_state_does_not_expose_client_secret(alice, secret):
    res = await alice.request("POST", "/api/connectors/google/oauth/start", json={"client_id": "cid", "client_secret": secret})
    state = parse_qs(urlparse(res.json()["auth_url"]).query)["state"][0]
    assert secret not in base64.urlsafe_b64decode(state + "===").decode()
