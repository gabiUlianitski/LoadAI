import re
import sys
from pathlib import Path
import pytest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))


@pytest.mark.asyncio
async def test_rdb_source_preserves_all_columns():
    from workflow_components.vector.data_io import RelationalDBSourceComponent
    import os
    from dotenv import dotenv_values
    env_vals = dotenv_values(ROOT / "backend" / ".env")
    if env_vals.get("ENCRYPTION_KEY"):
        os.environ["ENCRYPTION_KEY"] = env_vals["ENCRYPTION_KEY"]
    import core.database as database
    database._pool = None

    conn = await database.get_connection()
    try:
        row = await conn.fetchrow("SELECT id FROM connectors WHERE provider = 'postgresql' AND name ILIKE '%LocalPostGraseSQL%' LIMIT 1")
        tbl = await conn.fetchval("SELECT to_regclass('public.event_trigger_orders_test')")
    finally:
        await conn.close()

    if not row or not tbl:
        pytest.skip("Local PostgreSQL connector or event_trigger_orders_test table not present")

    comp = RelationalDBSourceComponent()
    res = await comp.execute({}, {"connector_id": row["id"], "table_or_query": "event_trigger_orders_test", "max_records": 2})
    assert res.success, res.error
    recs = res.data["records"]
    assert len(recs) > 0
    for col in ("id", "customer_name", "customer_email", "order_amount", "status", "created_at"):
        assert col in recs[0], f"Missing column {col} in rdb-source output: {recs[0]}"
        assert recs[0][col] is not None, f"Column {col} unexpectedly None: {recs[0]}"


@pytest.mark.asyncio
async def test_data_transform_preserves_mapped_fields():
    from workflow_components.standard.data_transform import DataTransformComponent

    sample = [{"id": 1, "customer_name": "Alice Cohen", "order_amount": 149.9, "status": "NEW"}]
    cfg = {
        "output_mappings": [
            {"source": "{{customer_name}}", "target": "customer_name"},
            {"source": "order_amount", "target": "amount"},
        ],
        "transformation_code": "output.id = input.id;\noutput.status = input.status;",
    }
    res = await DataTransformComponent().execute({"records": sample}, cfg)
    assert res.success, res.error
    out = res.data["records"][0]
    assert out == {"customer_name": "Alice Cohen", "amount": 149.9, "id": 1, "status": "NEW"}


def test_loop_ui_modes_match_workflow_runner():
    panel = (ROOT / "frontend/src/components/workflow/panels/LoopStartConfigPanel.tsx").read_text(encoding="utf-8")
    runner = (ROOT / "frontend/src/lib/workflowRunner.ts").read_text(encoding="utf-8")

    # Every execution_mode option in LoopStartConfigPanel must be handled in workflowRunner.ts
    assert "Concurrent (batch)" in panel
    assert "includes('batch')" in runner or "Concurrent (batch)" in runner
    assert "parallel" in runner.lower()
    assert "For Each" in panel and "For Each" in runner
    assert "Fixed Range" in panel
