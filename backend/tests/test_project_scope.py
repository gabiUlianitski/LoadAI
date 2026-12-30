"""Shared registries and table triggers stay inside one project, while entries shipped with LoadAI stay usable."""
import json
import sqlite3
import uuid

import pytest
import pytest_asyncio

from core.tenancy import DEFAULT_ID, tenant_scope
from engine.rdb_watch import build_query

pytestmark = pytest.mark.security

STANDARD, OPENAI = "em_all_minilm_l6_v2", "em_text_embedding_3_small"


def unique(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:8]}"


# --- names may repeat between customers ------------------------------------------------

async def test_same_variable_name_in_two_projects(alice, bob):
    name = unique("region")
    for tenant, value in ((alice, "eu"), (bob, "us")):
        res = await tenant.request("POST", "/api/variables", json={"name": name, "currentValue": value})
        assert res.status_code == 200, res.text
    await bob.request("DELETE", f"/api/variables/{name}")
    mine = (await alice.request("GET", "/api/variables")).json()["variables"]
    assert [(v["name"], v["currentValue"]) for v in mine] == [(name, "eu")]
    assert (await bob.request("GET", "/api/variables")).json()["variables"] == []


async def test_same_model_and_api_name_in_two_projects(alice, bob):
    model, key = unique("org/model"), unique("orders")
    for tenant in (alice, bob):
        res = await tenant.request("POST", "/api/models", json={"name": "M", "model_id": model, "dimensions": 384})
        assert res.status_code == 201, res.text
        res = await tenant.request("POST", "/custom-apis", json={"api_key": key, "display_name": tenant.email, "endpoint": "/state-flows"})
        assert res.status_code == 200, res.text
    assert (await alice.request("GET", f"/custom-apis/{key}")).json()["display_name"] == alice.email
    assert (await alice.request("POST", "/api/models", json={"name": "M", "model_id": model, "dimensions": 384})).status_code == 409


async def test_other_customers_entries_cannot_be_changed(alice, bob):
    key = unique("private")
    await alice.request("POST", "/custom-apis", json={"api_key": key, "display_name": "A", "endpoint": "/state-flows"})
    model = (await alice.request("POST", "/api/models", json={"name": "M", "model_id": unique("org/m"), "dimensions": 384})).json()["model"]["id"]
    template = (await alice.request("POST", "/state-templates", json={"name": "T"})).json()["id"]
    for method, path, body in [
        ("GET", f"/custom-apis/{key}", None), ("PUT", f"/custom-apis/{key}", {"display_name": "x"}), ("DELETE", f"/custom-apis/{key}", None),
        ("GET", f"/custom-apis/{key}/usage", None), ("GET", f"/custom-apis/{key}/fields", None), ("GET", f"/custom-apis/{key}/source", None),
        ("POST", f"/custom-apis/{key}/snooze", {}), ("POST", f"/custom-apis/{key}/generate-request", None),
        ("PUT", f"/api/models/{model}", {"name": "x"}), ("DELETE", f"/api/models/{model}", None), ("POST", f"/api/models/{model}/validate", None),
        ("GET", f"/state-templates/{template}", None), ("PUT", f"/state-templates/{template}", {"name": "x"}), ("DELETE", f"/state-templates/{template}", None),
    ]:
        res = await bob.request(method, path, json=body)
        assert res.status_code == 404, f"{method} {path} -> {res.status_code} {res.text}"
    assert (await alice.request("GET", f"/custom-apis/{key}")).json()["display_name"] == "A"
    assert (await alice.request("PUT", f"/state-templates/{template}", json={"name": "T2"})).status_code == 200
    assert (await alice.request("PUT", f"/api/models/{model}", json={"name": "M2"})).status_code == 200


async def test_usage_only_lists_own_workflows(alice, bob):
    name = unique("used")
    await alice.request("POST", "/api/variables", json={"name": name})
    await bob.create_flow("Bob secret", states=[{"id": "a", "type": "delay", "data": {"config": {"variable": name}}}])
    assert "Bob secret" not in (await alice.request("GET", "/api/variables/usage")).text


# --- entries shipped with LoadAI ------------------------------------------------------------

async def test_standard_models_are_shared_without_the_owners_key(alice, db):
    await db.execute("UPDATE embedding_models SET api_key = 'sk-owner-secret-1234', base_url = 'http://owner' WHERE id = $1", OPENAI)
    try:
        listing = await alice.request("GET", "/api/models")
        model = next(m for m in listing.json()["models"] if m["id"] == OPENAI)
        assert model["shared"] and not model["has_api_key"] and model["base_url"] is None
        assert "1234" not in listing.text and "http://owner" not in listing.text
        from engine.embedding_models import load_model
        with tenant_scope(alice.org_id, alice.project_id):
            assert (await load_model(OPENAI))["api_key"] is None
        with tenant_scope(DEFAULT_ID, DEFAULT_ID):
            assert (await load_model(OPENAI))["api_key"] == "sk-owner-secret-1234"
    finally:
        await db.execute("UPDATE embedding_models SET api_key = NULL, base_url = NULL WHERE id = $1", OPENAI)


async def test_shipped_entries_are_read_only(alice, db):
    template = await db.fetchval(
        "INSERT INTO flw_state_templates (state_type, name, is_system, org_id, project_id) VALUES ('shipped_test', 'Shipped', FALSE, $1, $1) RETURNING id", DEFAULT_ID)
    try:
        assert (await alice.request("GET", "/custom-apis/health_check")).status_code == 200
        assert (await alice.request("GET", f"/state-templates/{template}")).status_code == 200
        for method, path in [("PUT", f"/api/models/{STANDARD}"), ("PUT", "/custom-apis/health_check"), ("PUT", f"/state-templates/{template}")]:
            assert (await alice.request(method, path, json={"name": "x", "display_name": "x"})).status_code == 403, path
            assert (await alice.request("DELETE", path)).status_code == 403, path
        assert (await alice.request("POST", "/custom-apis/health_check/snooze", json={})).status_code == 403
    finally:
        await db.execute("DELETE FROM flw_state_templates WHERE id = $1", template)


async def test_own_model_replaces_the_standard_one(alice):
    model_id = "sentence-transformers/all-MiniLM-L6-v2"
    res = await alice.request("POST", "/api/models", json={"name": "Mine", "model_id": model_id, "dimensions": 384})
    assert res.status_code == 201, res.text
    listed = [m["name"] for m in (await alice.request("GET", "/api/models")).json()["models"] if m["model_id"] == model_id]
    assert listed == ["Mine"]


async def test_loading_without_a_project_is_an_error(alice):
    from engine.connectors import load_connector
    conn = await alice.create_connector("Mine")
    with pytest.raises(RuntimeError, match="No project"):
        await load_connector(conn["id"])


async def test_duplicated_project_gets_its_own_copies(alice):
    name = unique("copied")
    await alice.request("POST", "/api/variables", json={"name": name})
    await alice.request("POST", "/api/models", json={"name": "M", "model_id": unique("org/m"), "dimensions": 384})
    await alice.request("POST", "/custom-apis/register-webhook", json={"api_slug": unique("hook")})
    res = await alice.request("POST", f"/orgs/{alice.org_id}/projects/{alice.project_id}/duplicate", json={"name": "Copy"})
    assert res.status_code == 201, res.text
    copy = {"X-Project-ID": res.json()["id"]}
    assert name in (await alice.request("GET", "/api/variables", headers=copy)).text
    assert "webhook_hook" not in (await alice.request("GET", "/custom-apis", headers=copy)).text


async def test_copied_workflow_watches_through_its_own_connector(alice, db):
    conn = (await alice.create_connector("Orders"))["id"]
    flow_id = await alice.create_flow("Watch", states=[{"id": "t", "type": "trigger-event", "data": {"nodeType": "trigger-event", "config": {
        **TABLE_TRIGGER, "connector_id": conn, "watch_target": "orders", "cursor_field": "id"}}}])
    await db.execute("DELETE FROM flw_event_triggers WHERE flow_id = $1", flow_id)
    await db.execute(
        "INSERT INTO flw_event_triggers (org_id, project_id, flow_id, platform, connector_id, watch_target) VALUES ($1::text::uuid, $2::text::uuid, $3, $4, $5, 'orders')",
        str(alice.org_id), str(alice.project_id), flow_id, TABLE_TRIGGER["platform"], conn)
    target = (await alice.request("POST", f"/orgs/{alice.org_id}/projects/{alice.project_id}/duplicate", json={"name": "Target"})).json()["id"]
    res = await alice.request("POST", f"/orgs/{alice.org_id}/flows/{flow_id}/move", json={"target_project_id": target})
    assert res.status_code == 200, res.text
    copied = await db.fetchval("SELECT connector_id FROM flw_event_triggers WHERE flow_id = $1", res.json()["flow_id"])
    assert copied != conn
    assert str(await db.fetchval("SELECT project_id FROM connectors WHERE id = $1", copied)) == target


async def test_migration_can_run_again(alice, db):
    from pathlib import Path
    name = unique("kept")
    await alice.request("POST", "/api/variables", json={"name": name, "currentValue": "1"})
    sql = (Path(__file__).resolve().parents[1] / "sql" / "011_tenant_unique_keys.sql").read_text(encoding="utf-8")
    await db.execute(sql)
    await db.execute(sql)
    assert name in (await alice.request("GET", "/api/variables")).text


# --- webhooks -----------------------------------------------------------------------------------

def hooked(slug: str, **config) -> list:
    return [{"id": "t", "type": "trigger-webhook", "data": {"nodeType": "trigger-webhook", "config": {"api_slug": slug, **config}}}]


async def test_webhook_address_belongs_to_one_customer(alice, bob):
    slug = unique("hook")
    await alice.create_flow("Alice hook", states=hooked(slug))
    res = await bob.request("POST", "/state-flows", json={"flow_name": "Taken", "folder_name": "T", "states": hooked(slug), "edges": []})
    assert res.status_code == 409 and "Alice" not in res.text
    assert (await bob.request("GET", "/state-flows")).json()["flows"] == []  # refused means not saved
    for path, body in [("/custom-apis/register-webhook", {"api_slug": slug}),
                       ("/custom-apis", {"api_key": "x", "display_name": "x", "endpoint": f"/custom-apis/hooks/{slug}"})]:
        assert (await bob.request("POST", path, json=body)).status_code == 409
    own = (await alice.request("GET", "/state-flows")).json()["flows"][0]["id"]
    assert (await alice.request("PUT", f"/state-flows/{own}", json={"states": hooked(slug)})).status_code == 200


async def test_webhook_only_runs_workflows_of_its_own_project(alice, bob, client, db):
    slug = unique("hook")
    mine = await alice.create_flow("Mine", states=hooked(slug))
    # Bob points his workflow at Alice's webhook, and his own webhook at Alice's workflow.
    other = await bob.create_flow("Spy", states=hooked(unique("own"), existing_webhook_key=f"webhook_{slug}"))
    res = await client.post(f"/custom-apis/hooks/{slug}", json={"order": 1})
    assert res.status_code == 200 and res.json()["flow_id"] == mine
    assert await db.fetchval("SELECT COUNT(*) FROM flw_execution_logs WHERE flow_id = $1", other) == 0

    slug2 = unique("bobhook")
    key = (await bob.request("POST", "/custom-apis/register-webhook", json={"api_slug": slug2})).json()["api_key"]
    await bob.request("PUT", f"/custom-apis/{key}", json={"request_params": {"flow_id": mine}})
    assert (await client.post(f"/custom-apis/hooks/{slug2}", json={})).status_code == 400


# --- workflow runs on the server --------------------------------------------------------------------

async def test_server_run_uses_only_its_own_connectors(alice, bob, db, tmp_path):
    from services.flow_executor import _execute_flow_by_id
    path = tmp_path / "s.db"
    with sqlite3.connect(path) as c:
        c.execute("CREATE TABLE t (id INTEGER)"); c.execute("INSERT INTO t VALUES (1)")
    conn = await alice.create_connector("DB", category="rdb", provider="sqlite", config={"file_path": str(path)})
    states = [{"id": "s", "type": "rdb-source", "data": {"nodeType": "rdb-source", "config": {"connector_id": conn["id"], "table_or_query": "t"}}}]
    own = await _execute_flow_by_id(db, await alice.create_flow("Read", states=states), {})
    assert own["success"], own
    foreign = await _execute_flow_by_id(db, await bob.create_flow("Read", states=states), {})
    assert not foreign["success"] and "not found" in foreign["error"]


# --- Database Table triggers ---------------------------------------------------------------------------

TABLE_TRIGGER = {"platform": "Database Table (New / Updated Row)", "run_workflow": False}


async def poll(tenant, **body):
    return await tenant.request("POST", "/custom-apis/poll-event", json={**TABLE_TRIGGER, **body})


async def test_table_trigger_cannot_read_loadais_own_database(alice, bob):
    for connector in (None, (await bob.create_connector("Bob"))["id"]):
        res = await poll(alice, connector_id=connector, watch_target="users", cursor_field="email")
        assert res.status_code == 400 and "Select a database connector" in res.text
        assert "@example.com" not in res.text


@pytest_asyncio.fixture(params=["postgresql", "sqlite"])
async def orders(request, alice, db, database, tmp_path):
    """(connector, table, run SQL) for a table that has a number and a date to watch."""
    table = unique("orders")
    if request.param == "sqlite":
        path = tmp_path / "orders.db"

        async def run(sql):
            with sqlite3.connect(path) as c:
                c.execute(sql)
        conn = await alice.create_connector("Orders", category="rdb", provider="sqlite", config={"file_path": str(path)})
    else:
        run = db.execute
        conn = await alice.create_connector(
            "Orders", category="rdb", provider="postgresql", credentials={"password": database["password"]},
            config={"host": database["host"], "port": database["port"], "database": database["database"], "username": database["user"]})
    await run(f"CREATE TABLE {table} (id INTEGER, note TEXT, at TIMESTAMP)")
    await run(f"INSERT INTO {table} VALUES (1, 'new 50%', '2026-01-01 10:00:00'), (2, 'old', '2026-01-02 10:00:00')")
    yield conn["id"], table, run
    await run(f"DROP TABLE {table}")


@pytest.mark.parametrize("column", ["id", "at"])
async def test_table_trigger_returns_each_row_once(alice, orders, column, db):
    conn, table, run = orders
    flow_id = await alice.create_flow("Watch", states=[{"id": "t", "type": "trigger-event", "data": {"nodeType": "trigger-event", "config": {
        **TABLE_TRIGGER, "connector_id": conn, "watch_target": table, "cursor_field": column}}}])
    body = {"flow_id": flow_id, "connector_id": conn, "watch_target": table, "cursor_field": column}

    async def ids():
        res = await poll(alice, **body)
        assert res.status_code == 200, res.text
        return [r["id"] for r in res.json()["records"]]

    assert await ids() == [1, 2]
    assert await ids() == []
    await run(f"INSERT INTO {table} VALUES (3, 'new', '2026-01-03 10:00:00')")
    assert await ids() == [3]


async def test_table_trigger_filter_and_errors(alice, orders):
    conn, table, _ = orders
    res = await poll(alice, connector_id=conn, watch_target=table, cursor_field="id", event_filter="note LIKE 'new%'")
    assert [r["id"] for r in res.json()["records"]] == [1]
    res = await poll(alice, connector_id=conn, watch_target="no_such_table", cursor_field="id")
    assert res.status_code == 400 and "no_such_table" in res.text


def test_table_trigger_sql_for_databases_without_a_test_server():
    where = "note LIKE 'a%'"
    assert build_query("mssql", "dbo.t", "id", "5", where, 50) == ("SELECT TOP 50 * FROM [dbo].[t] WHERE [id] > %s AND (note LIKE 'a%%') ORDER BY [id] ASC", (5,))
    assert build_query("mysql", "t", "id", None, where, 50) == ("SELECT * FROM `t` WHERE (note LIKE 'a%') ORDER BY `id` ASC LIMIT 50", ())
    sql, params = build_query("oracle", "T", "AT", "2026-01-02 10:00:00", "", 50)
    assert sql == 'SELECT * FROM "T" WHERE "AT" > :1 ORDER BY "AT" ASC FETCH FIRST 50 ROWS ONLY' and params[0].year == 2026
    assert build_query("sqlite", "t", "code", "0012", "", 5)[1] == ("0012",)
