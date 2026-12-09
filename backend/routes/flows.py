import json
import re
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from auth import ProjectContext, require_permission
from database import get_connection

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
    await conn.execute("""
        INSERT INTO flw_event_triggers (
            org_id, project_id, flow_id, flow_name, platform, connector_id, watch_target,
            cursor_field, event_filter, polling_interval, is_enabled, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, CURRENT_TIMESTAMP)
        ON CONFLICT (flow_id) DO UPDATE SET
            org_id = EXCLUDED.org_id, project_id = EXCLUDED.project_id,
            flow_name = EXCLUDED.flow_name, platform = EXCLUDED.platform,
            connector_id = EXCLUDED.connector_id, watch_target = EXCLUDED.watch_target,
            cursor_field = EXCLUDED.cursor_field, event_filter = EXCLUDED.event_filter,
            polling_interval = EXCLUDED.polling_interval, is_enabled = EXCLUDED.is_enabled,
            updated_at = CURRENT_TIMESTAMP
    """,
        ctx.org_id, ctx.project_id, flow_id, flow_name or f"Flow {flow_id}",
        ev_cfg.get("platform", "Local Folder (New File)"), str(ev_cfg.get("connector_id") or ""),
        str(ev_cfg.get("watch_target") or ""), str(ev_cfg.get("cursor_field") or "id"),
        str(ev_cfg.get("event_filter") or ""), str(ev_cfg.get("polling_interval") or "5 minutes"), is_enabled,
    )


async def _sync_webhook_api_registry(conn, ctx: ProjectContext, flow_id: int, flow_name: Optional[str], states_raw: Any):
    api_key = f"webhook_flow_{flow_id}"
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
        await conn.execute("DELETE FROM flw_api_registry WHERE api_key = $1 AND org_id = $2 AND project_id = $3", api_key, ctx.org_id, ctx.project_id)
        return
    raw_slug = str(webhook_cfg.get("api_slug") or "").strip()
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", raw_slug).strip("-") if raw_slug else f"flow_{flow_id}"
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
    existing = await conn.fetchrow("SELECT id FROM flw_api_registry WHERE api_key = $1 AND org_id = $2 AND project_id = $3", api_key, ctx.org_id, ctx.project_id)
    if existing:
        await conn.execute("""
            UPDATE flw_api_registry SET name = $1, method = $2, endpoint = $3, description = $4,
                api_group = 'webhooks', params = $5, response_example = $6, is_active = true, updated_at = CURRENT_TIMESTAMP
            WHERE api_key = $7 AND org_id = $8 AND project_id = $9
        """, f"{flow_name} (Webhook)", method, endpoint, f"Auto-generated webhook trigger for flow '{flow_name}' (ID {flow_id})", json.dumps(params_payload), response_example, api_key, ctx.org_id, ctx.project_id)
    else:
        await conn.execute("""
            INSERT INTO flw_api_registry (org_id, project_id, api_key, name, method, endpoint, description, api_group, params, response_example, is_active, file_path)
            VALUES ($1, $2, $3, $4, $5, $6, $7, 'webhooks', $8, $9, true, 'webhook')
        """, ctx.org_id, ctx.project_id, api_key, f"{flow_name} (Webhook)", method, endpoint, f"Auto-generated webhook trigger for flow '{flow_name}' (ID {flow_id})", json.dumps(params_payload), response_example)


class FlowCreate(BaseModel):
    flow_name: str
    description: Optional[str] = None
    is_main: bool = False
    states: Optional[Any] = []
    edges: Optional[Any] = []
    variables: Optional[Any] = []
    properties: Optional[Any] = {}


class FlowUpdate(BaseModel):
    flow_name: Optional[str] = None
    description: Optional[str] = None
    is_main: Optional[bool] = None
    states: Optional[Any] = None
    edges: Optional[Any] = None
    variables: Optional[Any] = None
    properties: Optional[Any] = None


@router.get("")
async def get_flows(ctx: ProjectContext = Depends(require_permission("flows:read"))):
    conn = await get_connection()
    try:
        rows = await conn.fetch(
            "SELECT id, flow_name, description, is_main, states, edges, variables, COALESCE(properties, '{}'::jsonb) AS properties, created_at, updated_at FROM flw_state_machine WHERE org_id = $1 AND project_id = $2 ORDER BY is_main DESC, flow_name",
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

@router.get("/{flow_id}")
async def get_flow(flow_id: int, ctx: ProjectContext = Depends(require_permission("flows:read"))):
    conn = await get_connection()
    try:
        row = await conn.fetchrow(
            "SELECT id, flow_name, description, is_main, states, edges, variables, COALESCE(properties, '{}'::jsonb) AS properties, created_at, updated_at FROM flw_state_machine WHERE id = $1 AND org_id = $2 AND project_id = $3",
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
    conn = await get_connection()
    try:
        result = await conn.fetchrow(
            "INSERT INTO flw_state_machine (org_id, project_id, flow_name, description, is_main, states, edges, variables, properties) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb) RETURNING id",
            ctx.org_id, ctx.project_id, flow.flow_name, flow.description, flow.is_main,
            json.dumps(flow.states) if flow.states else "[]",
            json.dumps(flow.edges) if flow.edges else "[]",
            json.dumps(flow.variables) if flow.variables else "[]", json.dumps(flow.properties) if flow.properties else "{}",
        )
        await _sync_webhook_api_registry(conn, ctx, result["id"], flow.flow_name, flow.states)
        await _sync_event_trigger_registry(conn, ctx, result["id"], flow.flow_name, flow.states)
        return {"id": result["id"], "flow_name": flow.flow_name}
    finally:
        await conn.close()


@router.put("/{flow_id}")
async def update_flow(flow_id: int, flow: FlowUpdate, ctx: ProjectContext = Depends(require_permission("flows:write"))):
    conn = await get_connection()
    try:
        updates, params, idx = [], [], 1
        for col, val, is_json in [
            ("flow_name", flow.flow_name, False), ("description", flow.description, False),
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
        result = await conn.fetchrow(
            f"UPDATE flw_state_machine SET {', '.join(updates)} WHERE id = ${idx} AND org_id = ${idx+1} AND project_id = ${idx+2} RETURNING id",
            *params,
        )
        if not result:
            raise HTTPException(status_code=404, detail="Flow not found")
        if flow.states is not None:
            await _sync_webhook_api_registry(conn, ctx, result["id"], flow.flow_name, flow.states)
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
        await conn.execute("DELETE FROM flw_event_triggers WHERE flow_id = $1 AND org_id = $2 AND project_id = $3", flow_id, ctx.org_id, ctx.project_id)
        return {"deleted": True}
    finally:
        await conn.close()


class FlowLogCreate(BaseModel):
    status: str = "completed"
    payload: Optional[Any] = {}


@router.post("/{flow_id}/logs")
async def record_flow_execution_log(flow_id: int, body: FlowLogCreate, ctx: ProjectContext = Depends(require_permission("flows:read"))):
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
        if storage_target in ("database", "both"):
            await conn.execute(
                "INSERT INTO flw_execution_logs (flow_id, flow_name, status, log_level, storage_target, payload) VALUES ($1, $2, $3, $4, $5, $6::jsonb)",
                flow_id, row["flow_name"], body.status, effective_level, storage_target, json.dumps(record["payload"], default=str),
            )
        if storage_target in ("file", "both") and logging_cfg.get("file_path"):
            fp = str(logging_cfg["file_path"]).strip()
            if os.path.dirname(fp):
                os.makedirs(os.path.dirname(fp), exist_ok=True)
            with open(fp, "a", encoding="utf-8") as lf:
                lf.write(json.dumps(record, default=str) + "\n")
        return {"logged": True, "storage_target": storage_target, "log_level": effective_level}
    finally:
        await conn.close()