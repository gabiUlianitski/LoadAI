"""Rows must never disappear silently: steps with several inputs, Merge Data and database loads."""
import json
import sqlite3

import pytest

from workflow_components.base import ExecutionResult


def node(node_id, node_type, **config):
    return {"id": node_id, "data": {"nodeType": node_type, "config": config}}


def edge(source, target):
    return {"source": source, "target": target}


@pytest.fixture
def run_flow(alice, db, monkeypatch):
    """Save a workflow and run it through the server executor. Returns (result, inputs seen by each sink)."""
    import workflow_components as registry
    from services.flow_executor import execute_flow_by_id

    seen = {}
    real_get = registry.get_component

    class StubSource:
        async def execute(self, inputs, config):
            return ExecutionResult(success=True, data=config["output"], logs=[])

    class StubSink:
        async def execute(self, inputs, config):
            seen.setdefault(config["tag"], []).append(inputs.get("records"))
            return ExecutionResult(success=True, data={"records": inputs.get("records") or []}, logs=[])

    stubs = {"stub-source": StubSource, "stub-sink": StubSink}
    monkeypatch.setattr(registry, "get_component", lambda t: stubs.get(t) or real_get(t))

    async def _run(nodes, edges):
        flow_id = await alice.create_flow("Integrity")
        await db.execute(
            "UPDATE flw_state_machine SET states = $1::jsonb, edges = $2::jsonb WHERE id = $3",
            json.dumps(nodes), json.dumps(edges), flow_id,
        )
        return await execute_flow_by_id(db, flow_id, {}), seen

    return _run


def source(node_id, *rows):
    return node(node_id, "stub-source", output={"records": list(rows)})


async def test_step_with_two_sources_receives_all_rows(run_flow):
    result, seen = await run_flow(
        [source("a", {"id": 1}, {"id": 2}), source("b", {"id": 3}), node("k", "stub-sink", tag="k")],
        [edge("a", "k"), edge("b", "k")],
    )
    assert result["success"], result
    assert seen["k"] == [[{"id": 1}, {"id": 2}, {"id": 3}]]


async def test_payload_is_not_added_as_a_row_next_to_real_rows(run_flow):
    _, seen = await run_flow(
        [node("t", "stub-source", output={"payload": {"x": 1}}), source("a", {"id": 1}), node("k", "stub-sink", tag="k")],
        [edge("t", "k"), edge("a", "k")],
    )
    assert seen["k"] == [[{"id": 1}]]


async def test_merge_appends_rows_of_all_sources(run_flow):
    result, seen = await run_flow(
        [source("a", {"id": 1}, {"id": 2}), source("b", {"id": 3}),
         node("m", "merge", strategy="Array Concat", source1="{{a.output}}", source2="{{b.output}}"),
         node("k", "stub-sink", tag="k")],
        [edge("a", "m"), edge("b", "m"), edge("m", "k")],
    )
    assert result["success"], result
    assert seen["k"] == [[{"id": 1}, {"id": 2}, {"id": 3}]]


async def test_merge_uses_the_configured_source_order(run_flow):
    _, seen = await run_flow(
        [source("a", {"v": "a"}), source("b", {"v": "b"}),
         node("m", "merge", strategy="Array Concat", source1="{{b.output}}", source2="{{a.output}}"),
         node("k", "stub-sink", tag="k")],
        [edge("a", "m"), edge("b", "m"), edge("m", "k")],
    )
    assert seen["k"] == [[{"v": "b"}, {"v": "a"}]]


async def test_merge_works_inside_a_loop(run_flow):
    result, seen = await run_flow(
        [node("l", "loop", loop_mode="Fixed Range", range_start=0, range_end=2), source("b", {"b": 1}),
         node("m", "merge", strategy="Shallow Merge", source1="{{l.output}}", source2="{{b.output}}"),
         node("k", "stub-sink", tag="k"), node("x", "loop_end", paired_loop_id="l")],
        [edge("l", "b"), edge("l", "m"), edge("b", "m"), edge("m", "k"), edge("k", "x")],
    )
    assert result["success"], result
    assert seen["k"] == [[{"index": 0, "b": 1}], [{"index": 1, "b": 1}]]


async def test_shallow_merge_refuses_several_rows_instead_of_dropping_them(run_flow):
    result, seen = await run_flow(
        [source("a", {"id": 1}, {"id": 2}), source("b", {"id": 3}),
         node("m", "merge", strategy="Shallow Merge"), node("k", "stub-sink", tag="k")],
        [edge("a", "m"), edge("b", "m"), edge("m", "k")],
    )
    assert not result["success"]
    assert "Array Concat" in result["error"]
    assert "k" not in seen


@pytest.mark.parametrize("join_type, expected", [
    ("Inner Join", [("Dana", 10), ("Dana", 11)]),
    ("Left Join", [("Dana", 10), ("Dana", 11), ("Omer", None)]),
    ("Full Outer Join", [("Dana", 10), ("Dana", 11), ("Omer", None), (None, 12)]),
])
async def test_join_keeps_every_matching_row(join_type, expected):
    from workflow_components.standard.merge import MergeComponent

    res = await MergeComponent().execute(
        {
            "source1": [{"id": 1, "name": "Dana"}, {"id": 2, "name": "Omer"}],
            "source2": [{"customer": 1, "order": 10}, {"customer": 1, "order": 11}, {"customer": 9, "order": 12}],
        },
        {"strategy": "Custom Key", "join_type": join_type, "merge_key_1": "id", "merge_key_2": "customer"},
    )
    assert res.success, res.error
    assert [(r.get("name"), r.get("order")) for r in res.data["records"]] == expected


async def test_merge_without_inputs_fails():
    from workflow_components.standard.merge import MergeComponent

    res = await MergeComponent().execute({}, {"strategy": "Array Concat"})
    assert not res.success


# --- Loads into databases other than PostgreSQL (SQLite stands in for all of them) ---

@pytest.fixture
def sqlite_table(tmp_path):
    path = tmp_path / "target.db"
    con = sqlite3.connect(path)
    con.execute("CREATE TABLE t (id INTEGER PRIMARY KEY)")
    con.executemany("INSERT INTO t VALUES (?)", [(100,), (101,), (102,)])
    con.commit()
    con.close()

    def ids():
        c = sqlite3.connect(path)
        try:
            return [r[0] for r in c.execute("SELECT id FROM t ORDER BY id")]
        finally:
            c.close()

    return {"provider": "sqlite", "config": {"file_path": str(path)}}, ids


async def load(connector, mode, *batches, log_id=None):
    from engine.rdb_multi import write_non_pg_records

    chunks = [[{"id": i} for i in b] for b in batches]
    rows = [r for c in chunks for r in c]
    await write_non_pg_records(connector, "t", rows, ["id"], ["id"], mode, "id", chunks, False, [], {}, None, log_id)


async def test_replace_writes_all_batches(sqlite_table):
    connector, ids = sqlite_table
    await load(connector, "replace", [1, 2], [3])
    assert ids() == [1, 2, 3]


@pytest.mark.parametrize("mode", ["replace", "append"])
async def test_failed_load_leaves_the_table_unchanged(sqlite_table, mode):
    connector, ids = sqlite_table
    with pytest.raises(sqlite3.IntegrityError):
        await load(connector, mode, [1, 2], [1])
    assert ids() == [100, 101, 102]


async def test_killed_load_leaves_the_table_unchanged(sqlite_table, alice, db):
    connector, ids = sqlite_table
    flow_id = await alice.create_flow("Killed load")
    log_id = await db.fetchval(
        "INSERT INTO flw_execution_logs (flow_id, flow_name, status) VALUES ($1, 'x', 'killed') RETURNING id", flow_id
    )
    with pytest.raises(RuntimeError, match="Killed"):
        await load(connector, "replace", [1, 2], [3], log_id=log_id)
    assert ids() == [100, 101, 102]


class RecordingConnection:
    """Stands in for a driver connection and records the statements it is given."""

    def __init__(self):
        self.log = []

    def cursor(self):
        return self

    def execute(self, sql):
        self.log.append(sql)

    def executemany(self, sql, params):
        self.log.append(sql.split(" ")[0])

    def commit(self):
        self.log.append("COMMIT")

    def rollback(self):
        self.log.append("ROLLBACK")

    def close(self):
        pass


@pytest.mark.parametrize("provider, clear", [
    ("mssql", "TRUNCATE TABLE [t]"),
    # TRUNCATE commits immediately on these two, so it must not be used.
    ("oracle", 'DELETE FROM "T"'),
    ("mysql", "DELETE FROM `t`"),
])
async def test_replace_commits_once_on_every_database(monkeypatch, provider, clear):
    import engine.rdb_multi as rdb

    conn = RecordingConnection()
    monkeypatch.setattr(rdb, "_open_blocking_conn", lambda *a, **k: conn)
    await load({"provider": provider, "config": {}}, "replace", [1], [2])
    assert conn.log == [clear, "INSERT", "INSERT", "COMMIT"]


# --- D4: no silent hash vectors by default ---

def test_hash_fallback_is_off_by_default(monkeypatch):
    import builtins
    import engine.embeddings as emb

    monkeypatch.delenv("EMBEDDING_ALLOW_HASH_FALLBACK", raising=False)
    monkeypatch.setattr(emb, "_embed_fastembed_sync", lambda *a, **k: None)
    real_import = builtins.__import__

    def no_st(name, *args, **kwargs):
        if name == "sentence_transformers":
            raise ImportError("no sentence_transformers")
        return real_import(name, *args, **kwargs)

    monkeypatch.setattr(builtins, "__import__", no_st)
    with pytest.raises(RuntimeError, match="No lightweight embedding runtime available"):
        emb.embed_texts_sync("sentence-transformers/all-MiniLM-L6-v2", ["hello"], dimensions=384)


# --- D6: RDB target keeps columns that appear only in later rows ---

async def test_rdb_target_keeps_columns_from_later_rows(alice, tmp_path):
    from core.tenancy import tenant_scope
    from workflow_components.vector.data_io import RelationalDBTargetComponent

    db_path = tmp_path / "later_cols.db"
    conn = await alice.create_connector("SQLiteLater", category="rdb", provider="sqlite", config={"file_path": str(db_path)})
    rows = [{"id": 1, "name": "first"}, {"id": 2, "name": "second", "extra": "kept"}]
    with tenant_scope(alice.org_id, alice.project_id):
        res = await RelationalDBTargetComponent().execute(
            {"records": rows},
            {"connector_id": conn["id"], "table_name": "items", "auto_create_table": True, "write_mode": "append"},
        )
    assert res.success, res.error
    with sqlite3.connect(db_path) as c:
        got = c.execute("SELECT id, name, extra FROM items ORDER BY id").fetchall()
    assert got == [("1", "first", None), ("2", "second", "kept")]


# --- D7: PUT /api/variables bulk replace works and stays inside one project ---

async def test_put_global_variables_updates_and_isolates_projects(alice, bob):
    await bob.request("POST", "/api/variables", json={"name": "bob_var", "currentValue": "keep"})
    res = await alice.request("PUT", "/api/variables", json={"variables": [
        {"name": "alpha", "currentValue": "1"},
        {"name": "beta", "currentValue": "2"},
    ]})
    assert res.status_code == 200, res.text
    assert sorted(v["name"] for v in (await alice.request("GET", "/api/variables")).json()["variables"]) == ["alpha", "beta"]

    res2 = await alice.request("PUT", "/api/variables", json={"variables": [{"name": "alpha", "currentValue": "99"}]})
    assert res2.status_code == 200, res2.text
    alice_vars = (await alice.request("GET", "/api/variables")).json()["variables"]
    assert [(v["name"], v["currentValue"]) for v in alice_vars] == [("alpha", "99")]
    bob_vars = (await bob.request("GET", "/api/variables")).json()["variables"]
    assert [(v["name"], v["currentValue"]) for v in bob_vars] == [("bob_var", "keep")]
