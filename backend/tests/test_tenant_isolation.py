"""One organization must never read, change or run another organization's data.

`alice` and `bob` are admins of two unrelated organizations.
"""
import json
import uuid

import pytest
import pytest_asyncio


pytestmark = pytest.mark.security


def rdb_connector(cfg: dict) -> dict:
    """Connector body pointing at the test database itself."""
    return {
        "category": "rdb", "provider": "postgresql",
        "config": {"host": cfg["host"], "port": cfg["port"], "database": cfg["database"], "username": cfg["user"]},
        "credentials": {"password": cfg["password"]},
    }


@pytest_asyncio.fixture
async def private_table(db):
    name = f"private_{uuid.uuid4().hex[:8]}"
    await db.execute(f"CREATE TABLE {name} (id INT PRIMARY KEY, note TEXT)")
    await db.execute(f"INSERT INTO {name} VALUES (1, 'alice-only')")
    yield name
    await db.execute(f"DROP TABLE {name}")


async def _add_log(db, flow_id: int, status: str = "running") -> int:
    return await db.fetchval(
        "INSERT INTO flw_execution_logs (flow_id, flow_name, status, payload) VALUES ($1, 'f', $2, '{}'::jsonb) RETURNING id",
        flow_id, status,
    )


# --- workspace headers -------------------------------------------------------

async def test_cannot_enter_another_organization(alice, bob):
    res = await bob.request("GET", "/state-flows", headers={"X-Org-ID": alice.org_id, "X-Project-ID": alice.project_id})
    assert res.status_code == 404


async def test_cannot_combine_own_org_with_foreign_project(alice, bob):
    res = await bob.request("GET", "/state-flows", headers={"X-Project-ID": alice.project_id})
    assert res.status_code == 404


@pytest.mark.parametrize("path", ["projects", "members", "roles", "server-instances"])
async def test_cannot_use_foreign_org_in_the_url(alice, bob, path):
    assert (await bob.request("GET", f"/orgs/{alice.org_id}/{path}")).status_code == 404


async def test_member_is_limited_to_allowed_projects(alice):
    res = await alice.request("POST", f"/orgs/{alice.org_id}/projects", json={"name": "Secret project"})
    other = res.json()["id"]
    dev = await alice.add_member("developer", allowed_project_ids=[alice.project_id])
    assert (await dev.request("GET", "/state-flows")).status_code == 200
    assert (await dev.request("GET", "/state-flows", headers={"X-Project-ID": other})).status_code == 404


# --- connectors --------------------------------------------------------------

@pytest.mark.parametrize("method, path, body", [
    ("GET", "/api/connectors/{id}", None),
    ("PUT", "/api/connectors/{id}", {"name": "stolen"}),
    ("DELETE", "/api/connectors/{id}", None),
    ("POST", "/api/connectors/{id}/duplicate", None),
    ("POST", "/api/connectors/{id}/test", None),
    ("GET", "/api/filesystem/connector-preview/{id}", None),
    ("GET", "/api/filesystem/connector-files/{id}", None),
    ("GET", "/api/filesystem/json-structure/{id}", None),
])
async def test_foreign_connector_is_not_found(alice, bob, method, path, body):
    conn = await alice.create_connector("Private")
    res = await bob.request(method, path.format(id=conn["id"]), json=body)
    assert res.status_code == 404
    mine = await alice.request("GET", f"/api/connectors/{conn['id']}")
    assert mine.status_code == 200 and mine.json()["name"] == "Private"


async def test_connector_list_only_shows_own(alice, bob):
    conn = await alice.create_connector("Private")
    assert conn["id"] in [c["id"] for c in (await alice.request("GET", "/api/connectors")).json()]
    assert (await bob.request("GET", "/api/connectors")).json() == []


async def test_validate_sql_rejects_foreign_connector(alice, bob, database, private_table):
    conn = await alice.create_connector("DB", **rdb_connector(database))
    body = {"connector_id": conn["id"], "sql_query": f"SELECT * FROM {private_table}"}
    own = await alice.request("POST", "/api/connectors/validate-sql", json=body)
    if not own.json().get("valid"):
        pytest.fail(f"setup: owner cannot use the connector: {own.text}", pytrace=False)
    assert (await bob.request("POST", "/api/connectors/validate-sql", json=body)).status_code == 404


async def test_component_cannot_read_through_foreign_connector(alice, bob, database, private_table):
    conn = await alice.create_connector("DB", **rdb_connector(database))
    body = {"inputs": {}, "config": {"connector_id": conn["id"], "table_or_query": private_table, "max_records": 5}}
    own = await alice.request("POST", "/workflow-components/rdb-source/execute", json=body)
    if "alice-only" not in own.text:
        pytest.fail(f"setup: owner cannot read the table: {own.text}", pytrace=False)
    res = await bob.request("POST", "/workflow-components/rdb-source/execute", json=body)
    assert "alice-only" not in res.text


# --- flows and executions ----------------------------------------------------

@pytest.mark.parametrize("method, path, body", [
    ("GET", "/state-flows/{id}", None),
    ("PUT", "/state-flows/{id}", {"flow_name": "stolen"}),
    ("DELETE", "/state-flows/{id}", None),
    ("POST", "/state-flows/{id}/sync-schedule", {}),
    ("POST", "/state-flows/{id}/logs", {"status": "completed"}),
])
async def test_foreign_flow_is_not_found(alice, bob, method, path, body):
    flow_id = await alice.create_flow("Private")
    assert (await bob.request(method, path.format(id=flow_id), json=body)).status_code == 404
    mine = await alice.request("GET", f"/state-flows/{flow_id}")
    assert mine.status_code == 200 and mine.json()["flow_name"] == "Private"


async def test_flow_and_execution_lists_only_show_own(alice, bob, db):
    flow_id = await alice.create_flow("Private")
    log_id = await _add_log(db, flow_id, "completed")
    assert flow_id in [f["id"] for f in (await alice.request("GET", "/state-flows")).json()["flows"]]
    assert log_id in [e["id"] for e in (await alice.request("GET", "/state-flows/executions")).json()["executions"]]
    assert (await bob.request("GET", "/state-flows")).json()["flows"] == []
    assert (await bob.request("GET", "/state-flows/executions")).json()["executions"] == []
    assert (await bob.request("GET", f"/state-flows/executions/{log_id}")).status_code == 404


async def test_cannot_run_foreign_flow(alice, bob, db):
    flow_id = await alice.create_flow("Private")
    await bob.request("POST", f"/state-flows/{flow_id}/enqueue", json={})
    queued = await db.fetchval("SELECT COUNT(*) FROM flw_job_queue WHERE flow_id = $1", flow_id)
    assert queued == 0


async def test_cannot_kill_foreign_execution(alice, bob, db):
    log_id = await _add_log(db, await alice.create_flow("Private"))
    await bob.request("POST", f"/state-flows/executions/{log_id}/kill")
    assert await db.fetchval("SELECT status FROM flw_execution_logs WHERE id = $1", log_id) == "running"


async def test_cannot_rewrite_foreign_execution_log(alice, bob, db):
    flow_id = await alice.create_flow("Private")
    log_id = await _add_log(db, flow_id)
    await bob.request("PUT", f"/state-flows/{flow_id}/logs/{log_id}", json={"status": "forged", "payload": {}})
    assert await db.fetchval("SELECT status FROM flw_execution_logs WHERE id = $1", log_id) == "running"


# --- organization administration ---------------------------------------------

async def test_cannot_take_over_an_account_from_another_org(alice, bob, client):
    added = await bob.request("POST", f"/orgs/{bob.org_id}/members", json={"email": alice.email, "role": "viewer"})
    if added.status_code == 200:
        await bob.request("PATCH", f"/orgs/{bob.org_id}/members/{added.json()['member_id']}", json={"password": "Hijacked-1"})
    login = await client.post("/auth/login", json={"email": alice.email, "password": "Hijacked-1"})
    assert login.status_code == 401


async def test_cannot_read_daemons_of_foreign_project(alice, bob):
    res = await bob.request("GET", f"/orgs/{bob.org_id}/projects/{alice.project_id}/daemons")
    assert res.status_code == 404


async def _server_instance(tenant) -> int:
    # The instance is only registered, never started.
    res = await tenant.request("POST", f"/orgs/{tenant.org_id}/server-instances", json={
        "name": f"w-{uuid.uuid4().hex[:8]}", "project_id": tenant.project_id,
    })
    return res.json()["id"]


async def test_cannot_change_foreign_server_instance(alice, bob, db):
    instance = await _server_instance(alice)
    await bob.request("PUT", f"/orgs/{bob.org_id}/server-instances/{instance}", json={"worker_group": "hijacked"})
    assert await db.fetchval("SELECT worker_group FROM flw_server_instances WHERE id = $1", instance) == "default"


async def test_cannot_delete_foreign_server_instance(alice, bob, db):
    instance = await _server_instance(alice)
    await bob.request("DELETE", f"/orgs/{bob.org_id}/server-instances/{instance}")
    assert await db.fetchval("SELECT COUNT(*) FROM flw_server_instances WHERE id = $1", instance) == 1


# --- shared registries -------------------------------------------------------

async def test_global_variables_are_private(alice, bob):
    name = f"var_{uuid.uuid4().hex[:8]}"
    await alice.request("POST", "/api/variables", json={"name": name, "currentValue": "alice-only"})
    assert name not in (await bob.request("GET", "/api/variables")).text


async def test_embedding_models_are_private(alice, bob):
    model_id = f"private/{uuid.uuid4().hex}"
    res = await alice.request("POST", "/api/models", json={"name": "Private", "model_id": model_id, "dimensions": 384})
    if res.status_code != 201:
        pytest.fail(f"setup: {res.text}", pytrace=False)
    assert model_id not in (await bob.request("GET", "/api/models")).text


async def test_state_templates_are_private(alice, bob):
    name = f"tpl-{uuid.uuid4().hex}"
    await alice.request("POST", "/state-templates", json={"name": name})
    assert name not in (await bob.request("GET", "/state-templates")).text


async def test_webhook_secret_is_private(alice, bob):
    slug, secret = f"hook-{uuid.uuid4().hex[:8]}", f"whsec_{uuid.uuid4().hex}"
    await alice.create_flow("Hooked", states=[{"id": "t", "type": "trigger-webhook", "data": {
        "nodeType": "trigger-webhook",
        "config": {"api_slug": slug, "auth_type": "Bearer Token", "auth_secret": secret},
    }}])
    assert secret not in json.dumps((await bob.request("GET", f"/custom-apis/webhook_{slug}")).json())
