"""Accounts, servers, daemons and runs can be changed only by the organization that owns them."""
import uuid
from pathlib import Path

import pytest

from conftest import PASSWORD

pytestmark = pytest.mark.security

SQL = Path(__file__).resolve().parents[1] / "sql" / "012_account_owner.sql"


async def signs_in(client, email: str, password: str) -> bool:
    return (await client.post("/auth/login", json={"email": email, "password": password})).status_code == 200


# --- accounts -----------------------------------------------------------------------------

@pytest.mark.parametrize("change", [
    {"password": "Hijacked-1"}, {"email": "taken@example.com"}, {"full_name": "Renamed"}, {"is_active": False},
])
async def test_admin_cannot_change_an_outside_account(alice, bob, client, change):
    added = await bob.request("POST", f"/orgs/{bob.org_id}/members", json={"email": alice.email, "role": "viewer"})
    assert added.status_code == 200, added.text
    url = f"/orgs/{bob.org_id}/members/{added.json()['member_id']}"
    assert (await bob.request("PATCH", url, json=change)).status_code == 403
    assert await signs_in(client, alice.email, PASSWORD)
    assert (await bob.request("PATCH", url, json={"role": "developer"})).status_code == 200


async def test_account_stays_protected_after_leaving_its_own_organization(alice, bob, client, db):
    """Being the last organization left must not hand the account over, even if the migration runs again."""
    member = await alice.add_member("developer")
    added = (await bob.request("POST", f"/orgs/{bob.org_id}/members", json={"email": member.email, "role": "viewer"})).json()["member_id"]
    assert (await alice.request("DELETE", f"/orgs/{alice.org_id}/members/{member.extra['member_id']}")).status_code == 200
    await db.execute(SQL.read_text(encoding="utf-8"))
    res = await bob.request("PATCH", f"/orgs/{bob.org_id}/members/{added}", json={"password": "Hijacked-1"})
    assert res.status_code == 403
    assert not await signs_in(client, member.email, "Hijacked-1")


async def test_admin_still_manages_accounts_of_the_organization(alice, client):
    member = await alice.add_member("developer")
    url = f"/orgs/{alice.org_id}/members/{member.extra['member_id']}"
    assert (await alice.request("PATCH", url, json={"password": "Changed-123", "full_name": "New"})).status_code == 200
    assert await signs_in(client, member.email, "Changed-123")
    assert (await alice.request("PATCH", url, json={"is_active": False})).status_code == 200
    assert not await signs_in(client, member.email, "Changed-123")


async def test_refused_change_saves_nothing(alice, bob, db):
    added = (await bob.request("POST", f"/orgs/{bob.org_id}/members", json={"email": alice.email, "role": "viewer"})).json()["member_id"]
    await bob.request("PATCH", f"/orgs/{bob.org_id}/members/{added}", json={"role": "admin", "password": "Hijacked-1"})
    assert await db.fetchval("SELECT role FROM organization_members WHERE id = $1::text::uuid", added) == "viewer"


# --- server instances ------------------------------------------------------------------------

async def server(tenant, **extra):
    return await tenant.request("POST", f"/orgs/{tenant.org_id}/server-instances", json={"name": f"w-{uuid.uuid4().hex[:8]}", "project_id": tenant.project_id, **extra})


@pytest.fixture
def no_processes(monkeypatch):
    """Fails the test if a refused request still reaches the code that controls processes."""
    import services.server_manager as sm

    async def reached(*args, **kwargs):
        raise AssertionError("a refused request reached the server")
    for name in ("start_server_instance", "stop_server_instance", "provision_server_instance"):
        monkeypatch.setattr(sm, name, reached)


SERVER_ROUTES = [("POST", "/start"), ("POST", "/stop"), ("POST", "/provision"), ("DELETE", ""), ("PUT", ""), ("GET", "/logs"), ("POST", "/jobs/1/cancel"), ("POST", "/purge-stuck")]


@pytest.mark.parametrize("method, action", SERVER_ROUTES)
async def test_only_the_owning_admin_controls_a_server(alice, bob, no_processes, method, action):
    path = f"/server-instances/{(await server(alice)).json()['id']}{action}"
    body = {"json": {}} if method == "PUT" else {}
    assert (await bob.request(method, f"/orgs/{bob.org_id}{path}", **body)).status_code == 404
    for role in ("viewer", "developer"):
        member = await alice.add_member(role)
        assert (await member.request(method, f"/orgs/{alice.org_id}{path}", **body)).status_code == 403


async def test_owner_can_edit_list_and_delete_a_server(alice, bob):
    instance = (await server(alice)).json()["id"]
    url = f"/orgs/{alice.org_id}/server-instances"
    assert (await alice.request("PUT", f"{url}/{instance}", json={"worker_group": "fast"})).status_code == 200
    assert [s["worker_group"] for s in (await alice.request("GET", url)).json()["instances"]] == ["fast"]
    assert (await alice.request("GET", f"{url}/{instance}/telemetry")).status_code == 200
    assert (await bob.request("GET", f"/orgs/{bob.org_id}/server-instances")).json()["instances"] == []
    assert (await bob.request("GET", f"/orgs/{bob.org_id}/server-instances/{instance}/telemetry")).status_code == 400
    assert (await alice.request("DELETE", f"{url}/{instance}")).status_code == 200


async def test_server_cannot_be_given_a_foreign_project(alice, bob, db):
    assert (await server(bob, project_id=alice.project_id)).status_code == 404
    instance = (await server(bob)).json()["id"]
    res = await bob.request("PUT", f"/orgs/{bob.org_id}/server-instances/{instance}", json={"project_id": alice.project_id})
    assert res.status_code == 404
    assert await db.fetchval("SELECT project_id FROM flw_server_instances WHERE id = $1", instance) == bob.project_id


async def test_server_log_cannot_be_another_file(alice, db, tmp_path):
    secret = tmp_path / "secret.env"
    secret.write_text("TOP-SECRET=1", encoding="utf-8")
    instance = (await server(alice)).json()["id"]
    url = f"/orgs/{alice.org_id}/server-instances/{instance}"
    assert (await alice.request("PUT", url, json={"log_file_path": str(secret)})).status_code == 400
    # A path saved before this rule existed is ignored too.
    await db.execute("UPDATE flw_server_instances SET log_file_path = $1 WHERE id = $2", str(secret), instance)
    assert "TOP-SECRET" not in (await alice.request("GET", f"{url}/logs")).text


@pytest.mark.parametrize("name", ["../../evil", "--privileged", "a/b", "a\\b"])
async def test_server_name_cannot_be_a_path_or_option(alice, name):
    assert (await server(alice, name=name)).status_code == 400


async def test_jobs_of_other_customers_on_a_shared_server(alice, bob, db):
    """Workers are shared, so a customer's server can be running someone else's job."""
    created = (await server(bob)).json()
    log_id = await db.fetchval("INSERT INTO flw_execution_logs (flow_id, flow_name, status, payload) VALUES ($1, 'Alice secret', 'running', '{}') RETURNING id", await alice.create_flow("Alice secret"))
    job = await db.fetchval(
        "INSERT INTO flw_job_queue (flow_id, flow_name, org_id, project_id, assigned_worker, status, started_at, execution_log_id) VALUES (1, 'Alice secret', $1, $2, $3, 'started', NOW(), $4) RETURNING id",
        alice.org_id, alice.project_id, created["name"], log_id)
    await db.execute("INSERT INTO flw_worker_nodes (worker_id, hostname, status, last_heartbeat) VALUES ($1, 'h', 'online', NOW())", created["name"])
    url = f"/orgs/{bob.org_id}/server-instances/{created['id']}"
    try:
        shown = await bob.request("GET", f"{url}/telemetry")
        assert "Alice secret" not in shown.text and len(shown.json()["active_jobs"]) == 1
        assert (await bob.request("POST", f"{url}/jobs/{job}/cancel")).status_code == 400
        assert (await bob.request("POST", f"{url}/purge-stuck")).status_code == 200
        assert await db.fetchval("SELECT status FROM flw_job_queue WHERE id = $1", job) == "started"
        assert await db.fetchval("SELECT status FROM flw_execution_logs WHERE id = $1", log_id) == "running"
        assert "Alice secret" in (await alice.request("GET", "/state-flows/queue")).text
        assert "Alice secret" not in (await bob.request("GET", "/state-flows/queue")).text
    finally:
        await db.execute("DELETE FROM flw_job_queue WHERE id = $1", job)
        await db.execute("DELETE FROM flw_worker_nodes WHERE worker_id = $1", created["name"])


# --- daemons -------------------------------------------------------------------------------------

@pytest.mark.parametrize("method, action, body", [
    ("PUT", "/scheduler", {"enabled": False}), ("POST", "/scheduler/run-now", None), ("POST", "/events/run-now", None), ("DELETE", "/scheduler/logs", None),
])
async def test_daemons_of_a_foreign_project(alice, bob, method, action, body):
    path = f"/projects/{alice.project_id}/daemons{action}"
    assert (await bob.request(method, f"/orgs/{bob.org_id}{path}", json=body)).status_code == 404
    assert (await alice.request(method, f"/orgs/{alice.org_id}{path}", json=body)).status_code == 200


# --- runs --------------------------------------------------------------------------------------------

async def test_foreign_runs_are_not_found_and_own_runs_work(alice, bob, db):
    flow_id = await alice.create_flow("Private")
    log_id = (await alice.request("POST", f"/state-flows/{flow_id}/logs", json={"status": "running"})).json()["id"]
    for method, path, body in [
        ("POST", f"/state-flows/{flow_id}/enqueue", {}), ("POST", f"/state-flows/executions/{log_id}/kill", None),
        ("PUT", f"/state-flows/{flow_id}/logs/{log_id}", {"status": "forged"}),
    ]:
        assert (await bob.request(method, path, json=body)).status_code == 404, path
    viewer = await alice.add_member("viewer")
    assert (await viewer.request("PUT", f"/state-flows/{flow_id}/logs/{log_id}", json={"status": "forged"})).status_code == 403
    assert (await alice.request("POST", f"/state-flows/executions/{log_id}/kill")).status_code == 200
    assert await db.fetchval("SELECT status FROM flw_execution_logs WHERE id = $1", log_id) == "killed"
    queued = await alice.request("POST", f"/state-flows/{flow_id}/enqueue", json={})
    assert queued.status_code == 200, queued.text
    await db.execute("DELETE FROM flw_job_queue WHERE flow_id = $1", flow_id)


# --- copying workflows ----------------------------------------------------------------------------------

async def test_copy_needs_access_to_both_projects(alice, bob):
    flow_id = await alice.create_flow("Movable")
    target = (await alice.request("POST", f"/orgs/{alice.org_id}/projects", json={"name": "Target"})).json()["id"]
    url, body = f"/orgs/{alice.org_id}/flows/{flow_id}/move", {"target_project_id": target}
    for allowed in ([alice.project_id], [target]):
        limited = await alice.add_member("developer", allowed_project_ids=allowed)
        assert (await limited.request("POST", url, json=body)).status_code == 404
    assert (await alice.request("POST", url, json={"target_project_id": bob.project_id})).status_code == 404
    assert (await alice.request("POST", url, json={"target_project_id": "nonsense"})).status_code == 400
    developer = await alice.add_member("developer")
    assert (await developer.request("POST", url, json=body)).status_code == 200


# --- S13: jobs stay on the owning customer's worker; SaaS blocks host process controls ---

async def test_dispatcher_never_assigns_job_to_another_orgs_worker(alice, bob, db):
    from services.job_dispatcher import dispatch_pending_jobs

    bob_srv = (await server(bob)).json()["name"]
    flow_id = await alice.create_flow("AliceJob")
    await db.execute(
        "INSERT INTO flw_worker_nodes (worker_id, hostname, worker_group, status, last_heartbeat, max_concurrent_jobs) VALUES ($1, 'h', 'default', 'online', NOW(), 4)",
        bob_srv,
    )
    job_id = await db.fetchval(
        "INSERT INTO flw_job_queue (flow_id, flow_name, org_id, project_id, status) VALUES ($1, 'AliceJob', $2, $3, 'pending') RETURNING id",
        flow_id, alice.org_id, alice.project_id,
    )
    try:
        await dispatch_pending_jobs()
        row = await db.fetchrow("SELECT status, assigned_worker FROM flw_job_queue WHERE id = $1", job_id)
        assert row["status"] == "pending" and row["assigned_worker"] is None
    finally:
        await db.execute("DELETE FROM flw_job_queue WHERE id = $1", job_id)
        await db.execute("DELETE FROM flw_worker_nodes WHERE worker_id = $1", bob_srv)


async def test_saas_blocks_server_start_stop_and_provision(alice, no_processes):
    inst_id = (await server(alice)).json()["id"]
    for action in ("start", "stop", "provision"):
        res = await alice.request("POST", f"/orgs/{alice.org_id}/server-instances/{inst_id}/{action}")
        assert res.status_code == 403, f"{action} -> {res.status_code} {res.text}"
