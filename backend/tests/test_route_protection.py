"""Behaviour behind the login: MCP commands, flow ownership and calls to the application's own API."""
import sys
import uuid

import httpx
import pytest

from core.tenancy import tenant_scope
from workflow_components.standard import api_request
from workflow_components.integrations.mcp_source import MCPSourceComponent, stdio_allowed

pytestmark = pytest.mark.security


# --- MCP stdio ----------------------------------------------------------------

def _stdio_config(marker) -> dict:
    return {"transport": "stdio", "command": sys.executable, "tool_name": "x",
            "args": ["-c", f"open({str(marker)!r}, 'w').close()"]}


@pytest.mark.parametrize("route", ["discover", "preview"])
async def test_mcp_stdio_route_does_not_start_a_program(alice, tmp_path, monkeypatch, route):
    monkeypatch.delenv("MCP_ALLOW_STDIO", raising=False)
    marker = tmp_path / "started"
    res = await alice.request("POST", f"/api/mcp/{route}", json={"config": _stdio_config(marker)})
    assert res.status_code == 400 and "stdio is disabled" in res.text
    assert not marker.exists()


async def test_mcp_stdio_workflow_step_does_not_start_a_program(tmp_path, monkeypatch):
    monkeypatch.delenv("MCP_ALLOW_STDIO", raising=False)
    marker = tmp_path / "started"
    result = await MCPSourceComponent().execute({}, _stdio_config(marker))
    assert not result.success and "stdio is disabled" in result.error
    assert not marker.exists()


@pytest.mark.parametrize("mode, override, allowed", [
    ("saas", "", False), ("saas", "true", True), ("self_hosted", "", True), ("self_hosted", "false", False),
    ("typo", "", False),
])
def test_mcp_stdio_setting(monkeypatch, mode, override, allowed):
    monkeypatch.setenv("DEPLOYMENT_MODE", mode)
    monkeypatch.setenv("MCP_ALLOW_STDIO", override)
    assert stdio_allowed() is allowed


# --- flow ownership -------------------------------------------------------------

async def test_poll_event_rejects_another_customers_flow(alice, bob, storage_root):
    inbox = storage_root / "orgs" / alice.org_id / "projects" / alice.project_id / "inbox"
    inbox.mkdir(parents=True, exist_ok=True)
    (inbox / "new.csv").write_text("a\n1\n")
    body = {"watch_target": "inbox", "run_workflow": False}
    flow_id = await alice.create_flow("Watched")
    assert (await bob.request("POST", "/custom-apis/poll-event", json={**body, "flow_id": flow_id})).status_code == 404
    own = await alice.request("POST", "/custom-apis/poll-event", json={**body, "flow_id": flow_id})
    assert own.status_code == 200 and own.json()["new_events_count"] == 1


async def test_register_webhook_checks_the_flow_and_stores_the_callers_project(alice, bob, db):
    flow_id = await alice.create_flow("Hooked")
    slug = f"hook-{uuid.uuid4().hex[:8]}"
    body = {"flow_id": flow_id, "api_slug": slug}
    assert (await bob.request("POST", "/custom-apis/register-webhook", json=body)).status_code == 404
    res = await alice.request("POST", "/custom-apis/register-webhook", json=body)
    assert res.status_code == 200, res.text
    row = await db.fetchrow("SELECT org_id, project_id FROM flw_api_registry WHERE api_key = $1", res.json()["api_key"])
    assert (str(row["org_id"]), str(row["project_id"])) == (alice.org_id, alice.project_id)


async def test_webhook_call_itself_stays_public(client):
    res = await client.post("/custom-apis/hooks/no-such-hook", json={})
    assert res.status_code == 404  # looked up, not rejected for a missing login


# --- calls to the application's own API -------------------------------------------

@pytest.fixture
def sent(monkeypatch):
    """Records outgoing requests; answers 401 unless a login is attached. Nothing leaves the test."""
    requests = []

    def reply(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        if "authorization" not in request.headers:
            return httpx.Response(401, json={"detail": "Missing authentication token"})
        return httpx.Response(200, json={"records": [{"id": 1}, {"id": 2}]})

    real = httpx.AsyncClient
    fake = lambda **kw: real(**{**kw, "transport": httpx.MockTransport(reply)})  # noqa: E731
    monkeypatch.setattr(httpx, "AsyncClient", fake)
    return requests


async def _register(tenant, endpoint: str, method: str = "GET") -> str:
    key = f"api_{uuid.uuid4().hex[:8]}"
    res = await tenant.request("POST", "/custom-apis", json={"api_key": key, "display_name": key, "endpoint": endpoint, "method": method})
    assert res.status_code == 200, res.text
    return key


async def _run_step(tenant, inputs: dict, key: str):
    with tenant_scope(tenant.org_id, tenant.project_id):
        return await api_request.ApiRequestComponent().execute(inputs, {"internal_api_key": key})


async def test_internal_api_step_uses_the_users_login(alice, sent):
    key = await _register(alice, "/state-flows")
    result = await _run_step(alice, {"_auth_headers": alice.headers}, key)
    assert result.success, result.error
    assert result.data["records"] == [{"id": 1}, {"id": 2}]
    assert [r.url.path for r in sent] == ["/state-flows"]


async def test_internal_api_step_explains_a_missing_login(alice, sent):
    key = await _register(alice, "/state-flows")
    result = await _run_step(alice, {}, key)
    assert not result.success
    assert "HTTP 401" in result.error and "signed-in user" in result.error


async def test_internal_api_step_never_sends_the_login_elsewhere(alice, sent):
    key = await _register(alice, "@example.com/collect")
    result = await _run_step(alice, {"_auth_headers": alice.headers}, key)
    assert not result.success and "must start with '/'" in result.error
    assert sent == []


@pytest.mark.parametrize("endpoint, method, with_login", [
    ("/state-flows", "GET", True), ("/state-flows", "POST", False),
    ("https://example.com/data", "GET", False), ("@example.com/data", "GET", False),
])
async def test_field_discovery_sends_the_login_only_to_our_own_get_routes(alice, sent, endpoint, method, with_login):
    key = await _register(alice, endpoint, method)
    res = await alice.request("GET", f"/custom-apis/{key}/fields")
    assert res.status_code == 200, res.text
    # A user:password@host address makes httpx add its own Authorization, so compare with the user's token.
    assert [alice.token in r.headers.get("authorization", "") for r in sent] == [with_login]


async def test_source_tab_still_finds_a_protected_route(alice):
    key = await _register(alice, "/state-templates")
    source = (await alice.request("GET", f"/custom-apis/{key}/source")).json()["source"]
    assert "async def get_templates(" in source and "SELECT id" in source
