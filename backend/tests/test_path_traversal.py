"""In SaaS mode, file access must stay inside the project's own storage folder."""
import pytest

pytestmark = pytest.mark.security

REJECTED = {400, 403, 404}
ESCAPES = ["..", "../..", "docs/../../..", "..\\..", "/", "/etc", "C:\\Windows", "\\\\server\\share"]


async def _upload(tenant, name="data.csv", folder="docs", content=b"id,note\n1,tenant-data\n"):
    return await tenant.request("POST", "/api/filesystem/upload", data={"folder": folder}, files={"file": (name, content)})


@pytest.fixture
def outside(tmp_path):
    """A server folder that belongs to no tenant."""
    (tmp_path / "server.csv").write_text("id,note\n1,server-secret\n", encoding="utf-8")
    (tmp_path / "server.json").write_text('[{"id": 1, "note": "server-secret"}]', encoding="utf-8")
    return tmp_path


async def test_upload_and_browse_inside_own_storage(alice, storage_root):
    res = await _upload(alice)
    assert res.status_code == 200, res.text
    assert res.json()["path"] == "docs/data.csv"
    assert (storage_root / "orgs" / alice.org_id / "projects" / alice.project_id / "docs" / "data.csv").is_file()
    listing = (await alice.request("GET", "/api/filesystem/browse", params={"path": "docs"})).json()
    assert [f["name"] for f in listing["files"]] == ["data.csv"]


async def test_files_are_not_visible_to_another_tenant(alice, bob):
    await _upload(alice)
    root = (await bob.request("GET", "/api/filesystem/browse")).json()
    assert root["folders"] == [] and root["files"] == []


@pytest.mark.parametrize("path", ESCAPES)
async def test_browse_cannot_escape(alice, path):
    assert (await alice.request("GET", "/api/filesystem/browse", params={"path": path})).status_code in REJECTED


async def test_browse_cannot_reach_another_tenant(alice, bob):
    await _upload(alice)
    path = f"../../../{alice.org_id}/projects/{alice.project_id}/docs"
    assert (await bob.request("GET", "/api/filesystem/browse", params={"path": path})).status_code == 403


@pytest.mark.parametrize("path", ["..", "../..", "docs/../../.."])
async def test_mkdir_and_upload_cannot_escape(alice, path):
    mkdir = await alice.request("POST", "/api/filesystem/mkdir", json={"parent_path": path, "folder_name": "x"})
    assert mkdir.status_code == 403
    assert (await _upload(alice, folder=path)).status_code == 403


async def test_upload_filename_cannot_contain_a_path(alice, storage_root):
    res = await _upload(alice, name="../../evil.csv")
    assert res.status_code == 200, res.text
    assert res.json()["path"] == "docs/evil.csv"
    assert len(list(storage_root.rglob("evil.csv"))) == 1


async def test_upload_rejects_executable_types(alice):
    assert (await _upload(alice, name="run.py", content=b"print(1)")).status_code == 400


@pytest.mark.parametrize("url", [
    pytest.param(url, id=url.split("/")[3])
    for url in [
        "/api/filesystem/connector-preview/{id}",
        "/api/filesystem/connector-files/{id}",
        "/api/filesystem/json-structure/{id}?file_name=server.json",
    ]
])
async def test_connector_cannot_read_server_folders(alice, outside, url):
    conn = await alice.create_connector("Outside", config={"directory": str(outside)})
    res = await alice.request("GET", url.format(id=conn["id"]))
    assert res.status_code in REJECTED
    assert "server-secret" not in res.text and "server.csv" not in res.text


async def test_folder_event_trigger_cannot_read_or_delete_outside_storage(alice, outside):
    target = outside / "server.csv"
    res = await alice.request("POST", "/custom-apis/poll-event", json={
        "platform": "Local Folder (New File)",
        "watch_target": str(outside),
        "event_filter": "*.csv",
        "run_workflow": False,
        "delete_after_execution": True,
    })
    assert res.status_code in REJECTED
    assert target.is_file()


async def test_workflow_log_file_cannot_write_outside_storage(alice, outside, storage_root):
    outside_log = outside / "pwned.jsonl"
    flow_id = await alice.create_flow("LogEscape", properties={
        "logging": {"storage_target": "file", "override_mode": "override", "level": "normal", "file_path": str(outside_log)},
    })
    res = await alice.request("POST", f"/state-flows/{flow_id}/logs", json={"status": "completed", "payload": {"x": 1}})
    assert res.status_code in REJECTED
    assert not outside_log.exists()

    safe_flow = await alice.create_flow("LogInside", properties={
        "logging": {"storage_target": "file", "override_mode": "override", "level": "normal", "file_path": "logs/run.jsonl"},
    })
    ok = await alice.request("POST", f"/state-flows/{safe_flow}/logs", json={"status": "completed", "payload": {"x": 1}})
    assert ok.status_code == 200, ok.text
    assert (storage_root / "orgs" / alice.org_id / "projects" / alice.project_id / "logs" / "run.jsonl").is_file()


async def test_self_hosted_mode_keeps_local_folder_access(alice, outside, monkeypatch):
    monkeypatch.setenv("DEPLOYMENT_MODE", "self_hosted")
    conn = await alice.create_connector("LocalFolder", config={"directory": str(outside)})
    res = await alice.request("GET", f"/api/filesystem/connector-files/{conn['id']}")
    assert res.status_code == 200, res.text
    assert "server.csv" in res.json()["files"]
