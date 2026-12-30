from typing import Any, Dict
import json
import re
from typing import Any, Optional

from fastapi import APIRouter, Body, Depends, HTTPException
from pydantic import BaseModel

from core.auth import ProjectContext, require_permission
from core.database import get_connection
from core.scheduler import compute_next_run
from services.webhook_registry import ensure_webhook_address_free

router = APIRouter()


def _parse_json_field(val):
    while isinstance(val, str):
        try:
            val = json.loads(val)
        except Exception:
            break
    return val


async def _sync_event_trigger_registry(conn, ctx: ProjectContext, flow_id: int, flow_name: Optional[str], states_raw: Any):
    states = _parse_json_field(states_raw)
    if not isinstance(states, list):
        return
    ev_cfg = None
    for node in states:
        if isinstance(node, dict):
            data = node.get("data") or {}
            if (data.get("nodeType") or node.get("type")) == "trigger-event":
                ev_cfg = data.get("config") or {}
                break
    if not ev_cfg or not ev_cfg.get("watch_target"):
        await conn.execute("DELETE FROM flw_event_triggers WHERE flow_id = $1 AND org_id = $2 AND project_id = $3", flow_id, ctx.org_id, ctx.project_id)
        return
    is_enabled = ev_cfg.get("is_enabled", True) is not False
    del_after = bool(ev_cfg.get("delete_after_execution", False))
    del_fail = bool(ev_cfg.get("delete_on_failure", False))
    await conn.execute("ALTER TABLE flw_event_triggers ADD COLUMN IF NOT EXISTS next_poll_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP")
    await conn.execute("ALTER TABLE flw_event_triggers ADD COLUMN IF NOT EXISTS delete_after_execution BOOLEAN DEFAULT FALSE")
    await conn.execute("ALTER TABLE flw_event_triggers ADD COLUMN IF NOT EXISTS delete_on_failure BOOLEAN DEFAULT FALSE")
    await conn.execute("""
        INSERT INTO flw_event_triggers (
            org_id, project_id, flow_id, flow_name, platform, connector_id, watch_target,
            cursor_field, event_filter, polling_interval, is_enabled, delete_after_execution, delete_on_failure, next_poll_at, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        ON CONFLICT (flow_id) DO UPDATE SET
            org_id = EXCLUDED.org_id, project_id = EXCLUDED.project_id,
            flow_name = EXCLUDED.flow_name, platform = EXCLUDED.platform,
            connector_id = EXCLUDED.connector_id, watch_target = EXCLUDED.watch_target,
            cursor_field = EXCLUDED.cursor_field, event_filter = EXCLUDED.event_filter,
            polling_interval = EXCLUDED.polling_interval, is_enabled = EXCLUDED.is_enabled,
            delete_after_execution = EXCLUDED.delete_after_execution,
            delete_on_failure = EXCLUDED.delete_on_failure,
            next_poll_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
    """,
        ctx.org_id, ctx.project_id, flow_id, flow_name or f"Flow {flow_id}",
        ev_cfg.get("platform", "Local Folder (New File)"), str(ev_cfg.get("connector_id") or ""),
        str(ev_cfg.get("watch_target") or ""), str(ev_cfg.get("cursor_field") or "id"),
        str(ev_cfg.get("event_filter") or ""), str(ev_cfg.get("polling_interval") or "5 minutes"),
        is_enabled, del_after, del_fail,
    )

async def _sync_scheduled_task(conn, ctx: ProjectContext, flow_id: int, flow_name: Optional[str], states_raw: Any):
    states = states_raw
    while isinstance(states, str):
        states = json.loads(states)
    states = states or []
    sched_cfg = None
    for node in states:
        if isinstance(node, dict):
            data = node.get("data") or {}
            if (data.get("nodeType") or node.get("type")) == "trigger-manual":
                sched_cfg = data.get("config") or node.get("config") or {}
                break
    if not sched_cfg or not sched_cfg.get("schedule_enabled"):
        await conn.execute("DELETE FROM flw_scheduled_tasks WHERE flow_id = $1", flow_id)
        return
    freq = str(sched_cfg.get("schedule_frequency") or "daily").lower()
    dow = str(sched_cfg.get("schedule_day_of_week") or "Monday") if freq == "weekly" else None
    hour = int(sched_cfg.get("schedule_hour") if sched_cfg.get("schedule_hour") is not None else 9) if freq in ("weekly", "daily") else None
    minute = int(sched_cfg.get("schedule_minute") if sched_cfg.get("schedule_minute") is not None else 0) if freq != "minutely" else None
    cron_expr = str(sched_cfg.get("schedule_cron") or f"{minute} {hour} * * *")
    tz_name = str(sched_cfg.get("schedule_timezone") or "Asia/Jerusalem")
    next_run = compute_next_run(freq, dow, hour, minute, tz_name, schedule_config=sched_cfg)
    await conn.execute(
        """
        INSERT INTO flw_scheduled_tasks
            (flow_id, org_id, project_id, flow_name, enabled, frequency, day_of_week, hour, minute, cron_expr, timezone, schedule_config, next_run_at, updated_at)
        VALUES ($1, $2, $3, $4, TRUE, $5, $6, $7, $8, $9, $10, $12::jsonb, $11, NOW())
        ON CONFLICT (flow_id) DO UPDATE SET
            org_id = EXCLUDED.org_id,
            project_id = EXCLUDED.project_id,
            flow_name = EXCLUDED.flow_name,
            enabled = TRUE,
            frequency = EXCLUDED.frequency,
            day_of_week = EXCLUDED.day_of_week,
            hour = EXCLUDED.hour,
            minute = EXCLUDED.minute,
            cron_expr = EXCLUDED.cron_expr,
            timezone = EXCLUDED.timezone,
            schedule_config = EXCLUDED.schedule_config,
            next_run_at = EXCLUDED.next_run_at,
            updated_at = NOW()
        """,
        flow_id, ctx.org_id, ctx.project_id, flow_name or "", freq, dow, hour, minute, cron_expr, tz_name, next_run, json.dumps(sched_cfg),
    )


async def _sync_webhook_api_registry(conn, ctx: ProjectContext, flow_id: int, flow_name: Optional[str], states_raw: Any):
    states = _parse_json_field(states_raw)
    if not isinstance(states, list):
        return
    webhook_cfg = None
    for node in states:
        if isinstance(node, dict):
            data = node.get("data") or {}
            if (data.get("nodeType") or node.get("type")) == "trigger-webhook":
                webhook_cfg = data.get("config") or {}
                break
    if not webhook_cfg or webhook_cfg.get("register_api") is False:
        return
    raw_slug = str(webhook_cfg.get("api_slug") or "").strip()
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", raw_slug).strip("-") if raw_slug else f"flow_{flow_id}"
    api_key = str(webhook_cfg.get("existing_webhook_key") or "").strip() or f"webhook_{slug}"
    endpoint = f"/custom-apis/hooks/{slug}"
    allowed = webhook_cfg.get("allowed_methods", "POST only")
    method = "GET" if allowed == "POST and GET" else "POST"
    if not flow_name:
        row = await conn.fetchrow("SELECT flow_name FROM flw_state_machine WHERE id = $1 AND org_id = $2 AND project_id = $3", flow_id, ctx.org_id, ctx.project_id)
        flow_name = row["flow_name"] if row else f"Flow {flow_id}"
    params_payload = {
        "flow_id": flow_id, "slug": slug, "auth_type": webhook_cfg.get("auth_type", "None"),
        "auth_header": webhook_cfg.get("auth_header") or "X-API-Key", "auth_secret": webhook_cfg.get("auth_secret") or "",
        "allowed_methods": allowed, "payload_schema": webhook_cfg.get("payload_schema") or "{}",
    }
    response_example = json.dumps({"success": True, "flow_id": flow_id, "steps_executed": 1}, indent=2)
    draft_key = str(webhook_cfg.get("existing_webhook_key") or "").strip()
    if draft_key and draft_key != api_key and draft_key.startswith("webhook_"):
        await conn.execute(
            "DELETE FROM flw_api_registry WHERE api_key = $1 AND endpoint = $2 AND org_id = $3 AND project_id = $4",
            draft_key, endpoint, ctx.org_id, ctx.project_id,
        )
    await conn.execute(
        "DELETE FROM flw_api_registry WHERE endpoint = $1 AND api_key <> $2 AND api_key = $3 AND org_id = $4 AND project_id = $5",
        endpoint, api_key, f"webhook_{slug}", ctx.org_id, ctx.project_id,
    )

    await ensure_webhook_address_free(conn, ctx, endpoint, api_key)
    existing = await conn.fetchrow("SELECT id FROM flw_api_registry WHERE api_key = $1 AND org_id = $2 AND project_id = $3", api_key, ctx.org_id, ctx.project_id)
    if existing:
        await conn.execute("""
            UPDATE flw_api_registry SET name = $1, method = $2, endpoint = $3, description = $4,
                api_group = 'webhooks', params = $5, response_example = $6, is_active = true, updated_at = CURRENT_TIMESTAMP
            WHERE id = $7
        """, f"{raw_slug or flow_name} (Webhook)", method, endpoint, f"Auto-generated webhook trigger for flow '{flow_name}' (ID {flow_id})", json.dumps(params_payload), response_example, existing["id"])
    else:
        await conn.execute("""
            INSERT INTO flw_api_registry (org_id, project_id, api_key, name, method, endpoint, description, api_group, params, response_example, is_active, file_path)
            VALUES ($1, $2, $3, $4, $5, $6, $7, 'webhooks', $8, $9, true, 'webhook')
        """, ctx.org_id, ctx.project_id, api_key, f"{raw_slug or flow_name} (Webhook)", method, endpoint, f"Auto-generated webhook trigger for flow '{flow_name}' (ID {flow_id})", json.dumps(params_payload), response_example)


class FlowCreate(BaseModel):
    flow_name: str
    folder_name: Optional[str] = ''
    description: Optional[str] = None
    is_main: bool = False
    states: Optional[Any] = []
    edges: Optional[Any] = []
    variables: Optional[Any] = []
    properties: Optional[Any] = {}


class FlowUpdate(BaseModel):
    flow_name: Optional[str] = None
    folder_name: Optional[str] = None
    description: Optional[str] = None
    is_main: Optional[bool] = None
    states: Optional[Any] = None
    edges: Optional[Any] = None
    variables: Optional[Any] = None
    properties: Optional[Any] = None


async def _ensure_flow_folders_schema(conn):
    await conn.execute("ALTER TABLE flw_state_machine ADD COLUMN IF NOT EXISTS folder_name TEXT DEFAULT ''")
    await conn.execute("""
        CREATE TABLE IF NOT EXISTS flw_flow_folders (
            id SERIAL PRIMARY KEY,
            org_id UUID NOT NULL,
            project_id UUID NOT NULL,
            name TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE (org_id, project_id, name)
        )
    """)


@router.get("/folders")
async def list_flow_folders(ctx: ProjectContext = Depends(require_permission("flows:read"))):
    conn = await get_connection()
    try:
        await _ensure_flow_folders_schema(conn)
        rows = await conn.fetch(
            """
            SELECT DISTINCT name FROM (
                SELECT name FROM flw_flow_folders WHERE org_id = $1 AND project_id = $2
                UNION
                SELECT TRIM(folder_name) AS name FROM flw_state_machine
                WHERE org_id = $1 AND project_id = $2 AND COALESCE(TRIM(folder_name), '') <> ''
            ) t
            ORDER BY name ASC
            """,
            ctx.org_id, ctx.project_id,
        )
        return {"folders": [r["name"] for r in rows]}
    finally:
        await conn.close()


@router.post("/folders")
async def create_flow_folder(body: Dict[str, Any] = Body(...), ctx: ProjectContext = Depends(require_permission("flows:write"))):
    name = str(body.get("name") or "").strip()
    if not name:
        raise HTTPException(status_code=400, detail="Folder name is required")
    conn = await get_connection()
    try:
        await _ensure_flow_folders_schema(conn)
        await conn.execute(
            "INSERT INTO flw_flow_folders (org_id, project_id, name) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
            ctx.org_id, ctx.project_id, name,
        )
        return {"created": True, "name": name}
    finally:
        await conn.close()


@router.put("/folders")
async def rename_flow_folder(body: Dict[str, Any] = Body(...), ctx: ProjectContext = Depends(require_permission("flows:write"))):
    old_name = str(body.get("old_name") or "").strip()
    new_name = str(body.get("new_name") or "").strip()
    if not old_name or not new_name:
        raise HTTPException(status_code=400, detail="Both old_name and new_name are required")
    conn = await get_connection()
    try:
        await _ensure_flow_folders_schema(conn)
        await conn.execute(
            "DELETE FROM flw_flow_folders WHERE org_id = $1 AND project_id = $2 AND name = $3",
            ctx.org_id, ctx.project_id, old_name,
        )
        await conn.execute(
            "INSERT INTO flw_flow_folders (org_id, project_id, name) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
            ctx.org_id, ctx.project_id, new_name,
        )
        await conn.execute(
            "UPDATE flw_state_machine SET folder_name = $1 WHERE org_id = $2 AND project_id = $3 AND COALESCE(TRIM(folder_name), '') = $4",
            new_name, ctx.org_id, ctx.project_id, old_name,
        )
        return {"renamed": True, "old_name": old_name, "new_name": new_name}
    finally:
        await conn.close()


@router.delete("/folders/{folder_name}")
async def delete_flow_folder(folder_name: str, ctx: ProjectContext = Depends(require_permission("flows:write"))):
    target = (folder_name or "").strip()
    conn = await get_connection()
    try:
        await _ensure_flow_folders_schema(conn)
        await conn.execute(
            "DELETE FROM flw_flow_folders WHERE org_id = $1 AND project_id = $2 AND name = $3",
            ctx.org_id, ctx.project_id, target,
        )
        await conn.execute(
            "UPDATE flw_state_machine SET folder_name = '' WHERE org_id = $1 AND project_id = $2 AND COALESCE(TRIM(folder_name), '') = $3",
            ctx.org_id, ctx.project_id, target,
        )
        return {"deleted": True, "name": target}
    finally:
        await conn.close()


@router.get("")
async def get_flows(ctx: ProjectContext = Depends(require_permission("flows:read"))):
    conn = await get_connection()
    try:
        await _ensure_flow_folders_schema(conn)
        rows = await conn.fetch(
            "SELECT id, flow_name, COALESCE(folder_name, '') AS folder_name, description, is_main, states, edges, variables, COALESCE(properties, '{}'::jsonb) AS properties, created_at, updated_at FROM flw_state_machine WHERE org_id = $1 AND project_id = $2 ORDER BY is_main DESC, flow_name",
            ctx.org_id, ctx.project_id,
        )
        flows = []
        for row in rows:
            flow = dict(row)
            for field in ["states", "edges", "variables", "properties"]:
                if flow[field] and isinstance(flow[field], str):
                    try:
                        flow[field] = json.loads(flow[field])
                    except Exception:
                        flow[field] = []
            flows.append(flow)
        return {"flows": flows}
    finally:
        await conn.close()

@router.get("/executions")
async def list_org_workflow_executions(
    project_id: Optional[int] = None,
    flow_id: Optional[int] = None,
    status: Optional[str] = None,
    trigger: Optional[str] = None,
    search: Optional[str] = None,
    limit: int = 100,
    ctx: ProjectContext = Depends(require_permission("flows:read")),
):
    conn = await get_connection()
    try:
        where = ["sm.org_id = $1"]
        params: list = [ctx.org_id]
        idx = 2

        if project_id:
            where.append(f"sm.project_id = ${idx}")
            params.append(project_id)
            idx += 1
        if flow_id:
            where.append(f"el.flow_id = ${idx}")
            params.append(flow_id)
            idx += 1
        if status and status.lower() != "all":
            where.append(f"LOWER(el.status) = LOWER(${idx})")
            params.append(status)
            idx += 1
        if trigger and trigger.lower() != "all":
            where.append(f"LOWER(COALESCE(el.payload->>'trigger_source', 'manual')) = LOWER(${idx})")
            params.append(trigger)
            idx += 1
        if search and search.strip():
            where.append(f"(el.flow_name ILIKE ${idx} OR CAST(el.id AS TEXT) = ${idx + 1} OR CAST(el.payload AS TEXT) ILIKE ${idx})")
            params.extend([f"%{search.strip()}%", search.strip()])
            idx += 2

        where_sql = " AND ".join(where)
        rows = await conn.fetch(f"""
            SELECT el.id, el.flow_id, el.flow_name, el.status, el.log_level, el.storage_target,
                   COALESCE(el.payload->>'trigger_source', 'manual') AS trigger_source,
                   COALESCE(el.payload->>'trigger_detail', '') AS trigger_detail,
                   NULLIF(el.payload->>'total_duration_ms', '')::bigint AS total_duration_ms,
                   COALESCE(NULLIF(el.payload->>'steps_executed', '')::int, 0) AS steps_executed,
                   COALESCE(el.payload->>'error', '') AS err_msg,
                   el.created_at, sm.project_id, COALESCE(p.name, 'Default Project') AS project_name
            FROM flw_execution_logs el
            JOIN flw_state_machine sm ON sm.id = el.flow_id
            LEFT JOIN projects p ON p.id = sm.project_id
            WHERE {where_sql}
            ORDER BY el.created_at DESC, el.id DESC
            LIMIT ${idx}
        """, *params, min(max(limit, 1), 60))

        projects = await conn.fetch("SELECT id, name FROM projects WHERE org_id = $1 ORDER BY name", ctx.org_id)
        flows_list = await conn.fetch("SELECT id, flow_name, project_id FROM flw_state_machine WHERE org_id = $1 ORDER BY flow_name", ctx.org_id)

        executions = []
        total_dur = 0
        dur_count = 0
        completed_cnt = 0
        failed_cnt = 0

        for r in rows:
            dur = r["total_duration_ms"]
            if isinstance(dur, (int, float)) and dur >= 0:
                total_dur += int(dur)
                dur_count += 1
            st_low = str(r["status"] or "").lower()
            if st_low in ("completed", "success"):
                completed_cnt += 1
            elif st_low in ("failed", "error"):
                failed_cnt += 1
            executions.append({
                "id": r["id"],
                "flow_id": r["flow_id"],
                "flow_name": r["flow_name"],
                "project_id": r["project_id"],
                "project_name": r["project_name"],
                "status": r["status"],
                "trigger_source": r["trigger_source"] or "manual",
                "trigger_detail": r["trigger_detail"] or "",
                "log_level": r["log_level"],
                "steps_executed": int(r["steps_executed"] or 0),
                "duration_ms": dur,
                "error": r["err_msg"] or "",
                "payload": {},
                "created_at": r["created_at"].isoformat() if r["created_at"] else None,
            })

        return {
            "summary": {
                "total": len(executions),
                "completed": completed_cnt,
                "failed": failed_cnt,
                "success_rate": round((completed_cnt / len(executions)) * 100, 1) if executions else 0,
                "avg_duration_ms": round(total_dur / dur_count) if dur_count else 0,
            },
            "projects": [{"id": p["id"], "name": p["name"]} for p in projects],
            "flows": [{"id": f["id"], "flow_name": f["flow_name"], "project_id": f["project_id"]} for f in flows_list],
            "executions": executions,
        }
    finally:
        await conn.close()




@router.get("/executions/{log_id}")
async def get_workflow_execution_detail(log_id: int, ctx: ProjectContext = Depends(require_permission("flows:read"))):
    conn = await get_connection()
    try:
        r = await conn.fetchrow("""
            SELECT el.id, el.flow_id, el.flow_name, el.status, el.log_level, el.storage_target,
                   el.payload, el.created_at, sm.project_id, COALESCE(p.name, 'Default Project') AS project_name
            FROM flw_execution_logs el
            JOIN flw_state_machine sm ON sm.id = el.flow_id
            LEFT JOIN projects p ON p.id = sm.project_id
            WHERE el.id = $1 AND sm.org_id = $2
        """, log_id, ctx.org_id)
        if not r:
            raise HTTPException(status_code=404, detail="Execution log not found")
        pl = r["payload"] if isinstance(r["payload"], dict) else json.loads(r["payload"] or "{}")
        steps = pl.get("steps") if isinstance(pl.get("steps"), list) else []
        return {
            "id": r["id"],
            "flow_id": r["flow_id"],
            "flow_name": r["flow_name"],
            "project_id": r["project_id"],
            "project_name": r["project_name"],
            "status": r["status"],
            "trigger_source": pl.get("trigger_source") or "manual",
            "trigger_detail": pl.get("trigger_detail") or "",
            "log_level": r["log_level"],
            "steps_executed": pl.get("steps_executed") or len(steps),
            "duration_ms": pl.get("total_duration_ms"),
            "error": pl.get("error") or "",
            "payload": pl,
            "created_at": r["created_at"].isoformat() if r["created_at"] else None,
        }
    finally:
        await conn.close()



@router.get("/workers")
async def list_worker_nodes(ctx: ProjectContext = Depends(require_permission("flows:read"))):
    from services.job_dispatcher import ensure_queue_tables, get_current_worker_id
    conn = await get_connection()
    try:
        await ensure_queue_tables(conn)
        await conn.execute("DELETE FROM flw_worker_nodes WHERE worker_id NOT IN (SELECT name FROM flw_server_instances)")
        rows = await conn.fetch("""
            SELECT s.name AS worker_id,
                   s.host AS hostname,
                   s.worker_group,
                   COALESCE(w.cpu_percent, 0) AS cpu_percent,
                   COALESCE(w.memory_percent, 0) AS memory_percent,
                   COALESCE(w.active_jobs, 0) AS active_jobs,
                   s.max_concurrent_jobs,
                   CASE WHEN w.status = 'online' AND w.last_heartbeat >= NOW() - INTERVAL '15 seconds' THEN 'online' ELSE 'offline' END AS status,
                   w.last_heartbeat,
                   w.started_at
            FROM flw_server_instances s
            LEFT JOIN flw_worker_nodes w ON w.worker_id = s.name
            WHERE s.project_id = $1 OR s.project_id IS NULL
            ORDER BY CASE WHEN w.status = 'online' AND w.last_heartbeat >= NOW() - INTERVAL '15 seconds' THEN 0 ELSE 1 END,
                     COALESCE(w.active_jobs, 0) ASC,
                     s.name ASC
        """, str(ctx.project_id))
        return {
            "current_worker_id": get_current_worker_id(),
            "workers": [
                {
                    **dict(r),
                    "last_heartbeat": r["last_heartbeat"].isoformat() if r["last_heartbeat"] else None,
                    "started_at": r["started_at"].isoformat() if r["started_at"] else None,
                }
                for r in rows
            ],
        }
    finally:
        await conn.close()


@router.get("/queue")
async def list_queued_jobs(ctx: ProjectContext = Depends(require_permission("flows:read"))):
    from services.job_dispatcher import ensure_queue_tables
    conn = await get_connection()
    try:
        await ensure_queue_tables(conn)
        rows = await conn.fetch("""
            SELECT id, flow_id, flow_name, project_id, trigger_source, trigger_detail,
                   target_worker, assigned_worker, priority, status, created_at, assigned_at, started_at
            FROM flw_job_queue
            WHERE org_id = $1
            ORDER BY priority ASC, created_at ASC
            LIMIT 100
        """, str(ctx.org_id))
        return {
            "jobs": [
                {
                    **dict(r),
                    "created_at": r["created_at"].isoformat() if r["created_at"] else None,
                    "assigned_at": r["assigned_at"].isoformat() if r["assigned_at"] else None,
                    "started_at": r["started_at"].isoformat() if r["started_at"] else None,
                }
                for r in rows
            ]
        }
    finally:
        await conn.close()


async def _require_own_flow(conn, ctx: ProjectContext, flow_id: int) -> None:
    if not await conn.fetchval("SELECT 1 FROM flw_state_machine WHERE id = $1 AND org_id = $2 AND project_id = $3", flow_id, ctx.org_id, ctx.project_id):
        raise HTTPException(status_code=404, detail="Flow not found")


@router.post("/{flow_id}/enqueue")
async def enqueue_flow_run(
    flow_id: int,
    payload: Dict[str, Any] = Body(default={}),
    ctx: ProjectContext = Depends(require_permission("flows:run")),
):
    from services.job_dispatcher import enqueue_workflow_job
    conn = await get_connection()
    try:
        await _require_own_flow(conn, ctx, flow_id)
    finally:
        await conn.close()
    target_worker = str(payload.get("target_worker") or "").strip() or None
    trigger_detail = str(payload.get("trigger_detail") or "").strip()
    in_payload = payload.get("input_payload") if isinstance(payload.get("input_payload"), dict) else {}
    res = await enqueue_workflow_job(
        flow_id=flow_id,
        trigger_source="manual",
        trigger_detail=trigger_detail,
        input_payload=in_payload,
        target_worker=target_worker,
        priority=int(payload.get("priority") or 3),
    )
    return res


@router.post("/executions/{log_id}/kill")
async def kill_execution_run(log_id: int, ctx: ProjectContext = Depends(require_permission("flows:run"))):
    conn = await get_connection()
    try:
        flow_id = await conn.fetchval("SELECT flow_id FROM flw_execution_logs WHERE id = $1", log_id)
        await _require_own_flow(conn, ctx, flow_id)
        await conn.execute("""
            UPDATE flw_execution_logs
            SET status = 'killed',
                payload = COALESCE(payload, '{}'::jsonb) || '{"error": "Stopped manually by user"}'::jsonb
            WHERE id = $1 AND status = 'running'
        """, log_id)
        return {"killed": True, "id": log_id}
    finally:
        await conn.close()


@router.get("/{flow_id}")
async def get_flow(flow_id: int, ctx: ProjectContext = Depends(require_permission("flows:read"))):
    conn = await get_connection()
    try:
        row = await conn.fetchrow(
            "SELECT id, flow_name, COALESCE(folder_name, '') AS folder_name, description, is_main, states, edges, variables, COALESCE(properties, '{}'::jsonb) AS properties, created_at, updated_at FROM flw_state_machine WHERE id = $1 AND org_id = $2 AND project_id = $3",
            flow_id, ctx.org_id, ctx.project_id,
        )
        if not row:
            raise HTTPException(status_code=404, detail="Flow not found")
        flow = dict(row)
        for field in ["states", "edges", "variables", "properties"]:
            if flow[field] and isinstance(flow[field], str):
                try:
                    flow[field] = json.loads(flow[field])
                except Exception:
                    flow[field] = []
        return flow
    finally:
        await conn.close()


@router.post("")
async def create_flow(flow: FlowCreate, ctx: ProjectContext = Depends(require_permission("flows:write"))):
    clean_name = (flow.flow_name or "").strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Flow name is required")
    folder_clean = (flow.folder_name or "").strip()
    if not folder_clean:
        raise HTTPException(status_code=400, detail="Please select or create a folder before saving the flow")
    conn = await get_connection()
    try:
        await _ensure_flow_folders_schema(conn)
        await conn.execute(
            "INSERT INTO flw_flow_folders (org_id, project_id, name) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
            ctx.org_id, ctx.project_id, folder_clean,
        )
        dup = await conn.fetchrow(
            "SELECT id FROM flw_state_machine WHERE org_id = $1 AND project_id = $2 AND LOWER(TRIM(flow_name)) = LOWER($3)",
            ctx.org_id, ctx.project_id, clean_name,
        )
        if dup:
            raise HTTPException(status_code=409, detail=f"A flow named '{clean_name}' already exists in this project")
        flow.flow_name = clean_name
        async with conn.transaction():
            result = await conn.fetchrow(
                "INSERT INTO flw_state_machine (org_id, project_id, flow_name, folder_name, description, is_main, states, edges, variables, properties) VALUES ($1, $2, $3, $10, $4, $5, $6, $7, $8, $9::jsonb) RETURNING id",
                ctx.org_id, ctx.project_id, flow.flow_name, flow.description, flow.is_main,
                json.dumps(flow.states) if flow.states else "[]",
                json.dumps(flow.edges) if flow.edges else "[]",
                json.dumps(flow.variables) if flow.variables else "[]", json.dumps(flow.properties) if flow.properties else "{}", (flow.folder_name or "").strip(),
            )
            await _sync_webhook_api_registry(conn, ctx, result["id"], flow.flow_name, flow.states)
            await _sync_scheduled_task(conn, ctx, result["id"], flow.flow_name, flow.states)
            await _sync_event_trigger_registry(conn, ctx, result["id"], flow.flow_name, flow.states)
        return {"id": result["id"], "flow_name": flow.flow_name}
    finally:
        await conn.close()


@router.post("/{flow_id}/sync-schedule")
async def sync_flow_schedule_endpoint(flow_id: int, body: dict, ctx: ProjectContext = Depends(require_permission("flows:write"))):
    conn = await get_connection()
    try:
        row = await conn.fetchrow(
            "SELECT flow_name FROM flw_state_machine WHERE id = $1 AND org_id = $2 AND project_id = $3",
            flow_id, ctx.org_id, ctx.project_id,
        )
        if not row:
            raise HTTPException(status_code=404, detail="Flow not found")
        fake_states = [{"type": "trigger-manual", "data": {"nodeType": "trigger-manual", "config": body or {}}}]
        await _sync_scheduled_task(conn, ctx, flow_id, row["flow_name"], fake_states)
        return {"synced": True}
    finally:
        await conn.close()

@router.put("/{flow_id}")
async def update_flow(flow_id: int, flow: FlowUpdate, ctx: ProjectContext = Depends(require_permission("flows:write"))):
    conn = await get_connection()
    try:
        if flow.flow_name is not None:
            clean_name = flow.flow_name.strip()
            if not clean_name:
                raise HTTPException(status_code=400, detail="Flow name cannot be empty")
            dup = await conn.fetchrow(
                "SELECT id FROM flw_state_machine WHERE org_id = $1 AND project_id = $2 AND LOWER(TRIM(flow_name)) = LOWER($3) AND id <> $4",
                ctx.org_id, ctx.project_id, clean_name, flow_id,
            )
            if dup:
                raise HTTPException(status_code=409, detail=f"A flow named '{clean_name}' already exists in this project")
            flow.flow_name = clean_name
        updates, params, idx = [], [], 1
        for col, val, is_json in [
            ("flow_name", flow.flow_name, False), ("folder_name", flow.folder_name.strip() if flow.folder_name is not None else None, False), ("description", flow.description, False),
            ("is_main", flow.is_main, False), ("states", flow.states, True),
            ("edges", flow.edges, True), ("variables", flow.variables, True), ("properties", flow.properties, True),
        ]:
            if val is not None:
                updates.append(f"{col} = ${idx}")
                params.append(json.dumps(val) if is_json else val)
                idx += 1
        if not updates:
            return {"updated": False}
        updates.append("updated_at = CURRENT_TIMESTAMP")
        params.extend([flow_id, ctx.org_id, ctx.project_id])
        async with conn.transaction():
            result = await conn.fetchrow(
                f"UPDATE flw_state_machine SET {', '.join(updates)} WHERE id = ${idx} AND org_id = ${idx+1} AND project_id = ${idx+2} RETURNING id, flow_name",
                *params,
            )
            if not result:
                raise HTTPException(status_code=404, detail="Flow not found")
            if flow.states is not None:
                await _sync_webhook_api_registry(conn, ctx, result["id"], result["flow_name"], flow.states)
                await _sync_scheduled_task(conn, ctx, result["id"], result["flow_name"], flow.states)
            await _sync_event_trigger_registry(conn, ctx, result["id"], flow.flow_name, flow.states)
        return {"updated": True, "id": result["id"]}
    finally:
        await conn.close()


@router.delete("/{flow_id}")
async def delete_flow(flow_id: int, ctx: ProjectContext = Depends(require_permission("flows:delete"))):
    conn = await get_connection()
    try:
        result = await conn.fetchrow(
            "DELETE FROM flw_state_machine WHERE id = $1 AND org_id = $2 AND project_id = $3 RETURNING id",
            flow_id, ctx.org_id, ctx.project_id,
        )
        if not result:
            raise HTTPException(status_code=404, detail="Flow not found")
        await conn.execute("DELETE FROM flw_api_registry WHERE api_key = $1 AND org_id = $2 AND project_id = $3", f"webhook_flow_{flow_id}", ctx.org_id, ctx.project_id)
        await conn.execute("DELETE FROM flw_scheduled_tasks WHERE flow_id = $1", flow_id)
        await conn.execute("DELETE FROM flw_event_triggers WHERE flow_id = $1 AND org_id = $2 AND project_id = $3", flow_id, ctx.org_id, ctx.project_id)
        return {"deleted": True}
    finally:
        await conn.close()


class FlowLogCreate(BaseModel):
    status: str = "completed"
    payload: Optional[Any] = {}


@router.put("/{flow_id}/logs/{log_id}")
async def update_flow_execution_log(flow_id: int, log_id: int, body: dict, ctx: ProjectContext = Depends(require_permission("flows:run"))):
    conn = await get_connection()
    try:
        await _require_own_flow(conn, ctx, flow_id)
        status = str(body.get("status") or "completed")
        payload = body.get("payload") if isinstance(body.get("payload"), dict) else {}
        await conn.execute(
            "UPDATE flw_execution_logs SET status = $1, payload = $2::jsonb WHERE id = $3 AND flow_id = $4",
            status, json.dumps(payload), log_id, flow_id,
        )
        return {"id": log_id, "updated": True}
    finally:
        await conn.close()


@router.post("/{flow_id}/logs")
async def record_flow_execution_log(flow_id: int, body: FlowLogCreate, ctx: ProjectContext = Depends(require_permission("flows:run"))):
    import os
    conn = await get_connection()
    try:
        row = await conn.fetchrow(
            "SELECT flow_name, COALESCE(properties, '{}'::jsonb) AS properties FROM flw_state_machine WHERE id = $1 AND org_id = $2 AND project_id = $3",
            flow_id, ctx.org_id, ctx.project_id,
        )
        if not row:
            raise HTTPException(status_code=404, detail="Flow not found")
        props = row["properties"] if isinstance(row["properties"], dict) else json.loads(row["properties"] or "{}")
        logging_cfg = props.get("logging") if isinstance(props.get("logging"), dict) else {}
        storage_target = logging_cfg.get("storage_target", "database")
        override_mode = logging_cfg.get("override_mode", "component")
        effective_level = logging_cfg.get("level", "normal") if override_mode == "override" else "component"
        if effective_level == "off" or storage_target == "none":
            return {"logged": False, "reason": "disabled"}

        record = {
            "flow_id": flow_id,
            "flow_name": row["flow_name"],
            "status": body.status,
            "log_level": effective_level,
            "storage_target": storage_target,
            "payload": body.payload or {},
        }
        log_id = None
        if storage_target in ("database", "both"):
            log_id = await conn.fetchval(
                "INSERT INTO flw_execution_logs (flow_id, flow_name, status, log_level, storage_target, payload) VALUES ($1, $2, $3, $4, $5, $6::jsonb) RETURNING id",
                flow_id, row["flow_name"], body.status, effective_level, storage_target, json.dumps(record["payload"], default=str),
            )
        if storage_target in ("file", "both") and logging_cfg.get("file_path"):
            from pathlib import Path
            from services.storage_provider import StorageProvider
            raw_fp = str(logging_cfg["file_path"]).strip()
            sp = StorageProvider(ctx)
            log_path = sp.resolve_path(raw_fp) if sp.mode == "saas" else Path(raw_fp)
            if log_path.parent:
                log_path.parent.mkdir(parents=True, exist_ok=True)
            with open(log_path, "a", encoding="utf-8") as lf:
                lf.write(json.dumps(record, default=str) + "\n")
        return {"id": log_id, "logged": True, "storage_target": storage_target, "log_level": effective_level}
    finally:
        await conn.close()