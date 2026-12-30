import os
import re
from typing import Optional
from fastapi import HTTPException
from pydantic import BaseModel
from core.database import get_connection
from engine.connectors import load_connector
from engine.rdb_watch import read_new_rows
from services.flow_executor import _execute_flow_by_id

class EventPollRequest(BaseModel):
    flow_id: Optional[int] = None
    platform: str = "Local Folder (New File)"
    connector_id: Optional[str] = None
    watch_target: str
    cursor_field: Optional[str] = "id"
    event_filter: Optional[str] = ""
    run_workflow: bool = True
    delete_after_execution: bool = False
    delete_on_failure: bool = False


async def poll_event_source(req: EventPollRequest, org_id, project_id):
    """Poll a local folder or database table for new events since last cursor, and optionally trigger the flow."""
    import glob, os
    conn = await get_connection()
    try:
        await conn.execute("""
            CREATE TABLE IF NOT EXISTS flw_event_triggers (
                id SERIAL PRIMARY KEY,
                flow_id INTEGER UNIQUE NOT NULL,
                flow_name VARCHAR(255),
                platform VARCHAR(100),
                connector_id VARCHAR(100),
                watch_target TEXT,
                cursor_field VARCHAR(100) DEFAULT 'id',
                last_cursor_value TEXT,
                event_filter TEXT,
                polling_interval VARCHAR(50) DEFAULT '5 minutes',
                is_enabled BOOLEAN DEFAULT TRUE,
                last_polled_at TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """)

        last_cursor = None
        if req.flow_id:
            row = await conn.fetchrow("SELECT last_cursor_value FROM flw_event_triggers WHERE flow_id = $1", req.flow_id)
            if row:
                last_cursor = row["last_cursor_value"]

        new_records = []
        new_cursor = last_cursor

        if req.platform.startswith("Local Folder"):
            from pathlib import Path
            from services.storage_provider import is_saas_mode, resolve_project_path, ensure_in_project_storage
            raw_target = req.watch_target.strip()
            if is_saas_mode():
                target_dir = str(resolve_project_path(raw_target, org_id, project_id))
            else:
                target_dir = raw_target
            if os.path.isfile(target_dir):
                req.event_filter = os.path.basename(target_dir)
                target_dir = os.path.dirname(target_dir)
            elif not os.path.isdir(target_dir):
                parent_dir = os.path.dirname(target_dir)
                leaf_name = os.path.basename(target_dir)
                has_mask = any(ch in leaf_name for ch in ('*', '?', '[', ']')) or leaf_name.startswith(('regex:', '^', '/'))
                if parent_dir and os.path.isdir(parent_dir) and has_mask:
                    req.event_filter = leaf_name
                    target_dir = parent_dir
                elif parent_dir and os.path.isdir(parent_dir) and os.path.splitext(leaf_name)[1]:
                    if req.flow_id:
                        await conn.execute(
                            "UPDATE flw_event_triggers SET last_polled_at = CURRENT_TIMESTAMP WHERE flow_id = $1",
                            int(req.flow_id),
                        )
                    return {"new_events_count": 0, "records": [], "cursor_value": last_cursor, "status": "waiting_for_file"}
            if not os.path.isdir(target_dir):
                raise HTTPException(status_code=400, detail=f"Directory not found: {target_dir}")
            pattern = (req.event_filter or "*").strip() or "*"
            rx_obj = None
            if pattern.startswith('regex:'):
                rx_obj = re.compile(pattern[6:].strip())
            elif len(pattern) >= 2 and pattern.startswith('/') and (pattern.endswith('/') or pattern.endswith('/i')):
                flags = re.IGNORECASE if pattern.endswith('/i') else 0
                body = pattern[1:-2] if pattern.endswith('/i') else pattern[1:-1]
                rx_obj = re.compile(body, flags)
            elif pattern.startswith('^') or pattern.endswith('$'):
                rx_obj = re.compile(pattern)
            files = sorted(glob.glob(os.path.join(target_dir, pattern)), key=os.path.getmtime)
            last_mtime = float(last_cursor) if last_cursor else 0.0
            max_mtime = last_mtime
            for fpath in files:
                if not os.path.isfile(fpath):
                    continue
                mtime = os.path.getmtime(fpath)
                if mtime > last_mtime:
                    new_records.append({
                        "file_path": fpath,
                        "file_name": os.path.basename(fpath),
                        "size_bytes": os.path.getsize(fpath),
                        "modified_at": mtime,
                    })
                    if mtime > max_mtime:
                        max_mtime = mtime
            if new_records:
                new_cursor = str(max_mtime)

        elif req.platform.startswith("Database Table"):
            table_name = req.watch_target.strip()
            if not all(c.isalnum() or c in "._" for c in table_name):
                raise HTTPException(status_code=400, detail="Invalid table name")
            cursor_col = (req.cursor_field or "id").strip()
            if not all(c.isalnum() or c == "_" for c in cursor_col):
                raise HTTPException(status_code=400, detail="Invalid cursor column")

            # Always through the project's own connector: `conn` is LoadAI's own database.
            connector = await load_connector(req.connector_id, org_id=org_id, project_id=project_id)
            if not connector:
                raise HTTPException(status_code=400, detail="Select a database connector for this trigger")
            try:
                rows = await read_new_rows(connector, table_name, cursor_col, str(last_cursor or "").strip() or None, (req.event_filter or "").strip())
            except Exception as exc:
                raise HTTPException(status_code=400, detail=f"Could not read '{table_name}': {exc}") from exc
            for r in rows:
                rec = {k: (str(v) if not isinstance(v, (int, float, bool, type(None))) else v) for k, v in dict(r).items()}
                new_records.append(rec)
            if rows:
                position = next((v for k, v in rows[-1].items() if k.lower() == cursor_col.lower()), None)
                new_cursor = last_cursor if position is None else str(position)
        else:
            new_records = [{"source": req.platform, "target": req.watch_target, "filter": req.event_filter}]

        if req.flow_id and new_records:
            await conn.execute("""
                UPDATE flw_event_triggers
                SET last_cursor_value = $1, last_polled_at = CURRENT_TIMESTAMP
                WHERE flow_id = $2
            """, new_cursor, req.flow_id)

        exec_result = None
        if req.run_workflow and req.flow_id and new_records:
            exec_result = await _execute_flow_by_id(conn, int(req.flow_id), {"records": new_records}, trigger_source="event", trigger_detail=req.platform)
        if req.delete_after_execution and req.platform.startswith("Local Folder") and new_records:
            from pathlib import Path
            from services.storage_provider import ensure_in_project_storage
            if not exec_result or exec_result.get("success", True) or req.delete_on_failure:
                for rec in new_records:
                    fp = rec.get("file_path")
                    if fp and os.path.isfile(fp):
                        try:
                            ensure_in_project_storage(Path(fp), org_id, project_id)
                            os.remove(fp)
                        except Exception as rm_err:
                            print(f"[event_watcher] failed to remove {fp}: {rm_err}")

        return {
            "success": True,
            "new_events_count": len(new_records),
            "new_cursor": new_cursor,
            "records": new_records[:10],
            "workflow_execution": exec_result,
        }
    finally:
        await conn.close()


_INTERVAL_SECONDS = {"30 seconds": 30, "1 minute": 60, "5 minutes": 300, "15 minutes": 900, "1 hour": 3600}

async def run_event_tick_for_project(project_id, org_id=None, force: bool = False, worker_id: str | None = None) -> dict:
    import time
    from services.daemon_service import ensure_daemon_tables
    t0 = time.monotonic()
    conn = await get_connection()
    checked = 0
    triggered = 0
    status = "completed"
    details = ""
    due_rows = []
    try:
        org_id = org_id or await conn.fetchval("SELECT org_id FROM projects WHERE id = $1", project_id)
        await ensure_daemon_tables(conn)
        cfg = await conn.fetchrow("SELECT enabled, poll_seconds, last_tick_at FROM flw_project_daemons WHERE project_id = $1 AND worker_id = $2 AND daemon_name = 'events'", project_id, (worker_id or os.getenv('LOADAI_WORKER_ID', 'FirstInstance')))
        if cfg and not cfg["enabled"] and not force:
            return {"skipped": True, "reason": "disabled"}
        poll_sec = int(cfg["poll_seconds"]) if cfg and cfg["poll_seconds"] else 5
        if cfg and cfg["last_tick_at"] and not force:
            elapsed = await conn.fetchval("SELECT EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - $1))", cfg["last_tick_at"])
            if elapsed is not None and float(elapsed) < poll_sec:
                return {"skipped": True, "reason": "interval_not_elapsed"}
        has_tbl = await conn.fetchval("SELECT to_regclass('public.flw_event_triggers')")
        if has_tbl:
            await conn.execute("ALTER TABLE flw_event_triggers ADD COLUMN IF NOT EXISTS next_poll_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP")
            await conn.execute("ALTER TABLE flw_event_triggers ADD COLUMN IF NOT EXISTS delete_after_execution BOOLEAN DEFAULT FALSE")
            await conn.execute("ALTER TABLE flw_event_triggers ADD COLUMN IF NOT EXISTS delete_on_failure BOOLEAN DEFAULT FALSE")
            q = "SELECT flow_id, platform, connector_id, watch_target, cursor_field, event_filter, polling_interval, COALESCE(delete_after_execution, FALSE) AS delete_after_execution, COALESCE(delete_on_failure, FALSE) AS delete_on_failure FROM flw_event_triggers WHERE project_id = $1 AND is_enabled = TRUE AND COALESCE(watch_target, '') <> ''" + ("" if force else " AND (next_poll_at IS NULL OR next_poll_at <= CURRENT_TIMESTAMP)")
            due_rows = await conn.fetch(q, project_id)
            checked = len(due_rows)
            for r in due_rows:
                sec = _INTERVAL_SECONDS.get(str(r["polling_interval"] or "5 minutes"), 300)
                await conn.execute("UPDATE flw_event_triggers SET next_poll_at = CURRENT_TIMESTAMP + ($1 * INTERVAL '1 second') WHERE flow_id = $2", sec, int(r["flow_id"]))
        await conn.execute("INSERT INTO flw_project_daemons (org_id, project_id, worker_id, daemon_name, enabled, poll_seconds, last_tick_at) VALUES (COALESCE($1, (SELECT org_id FROM projects WHERE id = $2)), $2, $3, 'events', TRUE, 5, CURRENT_TIMESTAMP) ON CONFLICT (worker_id, project_id, daemon_name) DO UPDATE SET last_tick_at = CURRENT_TIMESTAMP", org_id, project_id, (worker_id or os.getenv('LOADAI_WORKER_ID', 'FirstInstance')))
    finally:
        await conn.close()

    for r in due_rows:
        fid = int(r["flow_id"])
        try:
            res = await poll_event_source(EventPollRequest(flow_id=fid, platform=str(r["platform"] or "Local Folder (New File)"), connector_id=str(r["connector_id"] or ""), watch_target=str(r["watch_target"]), cursor_field=str(r["cursor_field"] or "mtime"), event_filter=str(r["event_filter"] or ""), run_workflow=True, delete_after_execution=bool(r.get("delete_after_execution", False)), delete_on_failure=bool(r.get("delete_on_failure", False))), org_id, project_id)
            if res.get("new_events_count", 0) > 0:
                triggered += 1
        except Exception as poll_err:
            status = "failed"
            details = f"Flow {fid}: {poll_err}"

    if not details:
        details = f"Checked {checked} watcher(s), triggered {triggered} workflow(s)" if checked else "No event triggers due"
    dur_ms = int((time.monotonic() - t0) * 1000)
    if triggered > 0 or status == "failed" or force:
        conn2 = await get_connection()
        try:
            await conn2.execute("INSERT INTO flw_daemon_logs (org_id, project_id, worker_id, daemon_name, status, items_checked, items_triggered, duration_ms, details) VALUES (COALESCE($1, (SELECT org_id FROM projects WHERE id = $2)), $2, $8, 'events', $3, $4, $5, $6, $7)", org_id, project_id, status, checked, triggered, dur_ms, details, (worker_id or os.getenv('LOADAI_WORKER_ID', 'FirstInstance')))
        finally:
            await conn2.close()
    return {"status": status, "checked": checked, "triggered": triggered, "duration_ms": dur_ms, "details": details}


async def event_watcher_loop(stop_event, poll_seconds: int = 5):
    import asyncio
    while not stop_event.is_set():
        try:
            conn = await get_connection()
            try:
                target_pid = os.getenv("LOADAI_PROJECT_ID", "").strip()
                if target_pid:
                    projs = await conn.fetch("SELECT id, org_id FROM projects WHERE id::text = $1", target_pid)
                else:
                    projs = await conn.fetch("SELECT id, org_id FROM projects")
            finally:
                await conn.close()
            for pr in projs:
                await run_event_tick_for_project(pr["id"], pr["org_id"], force=False)
        except Exception as loop_err:
            print(f"[event_watcher] loop error: {loop_err}")
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=2)
        except asyncio.TimeoutError:
            pass
