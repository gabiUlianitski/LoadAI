"""
State Flow Management Routes
"""
from typing import Optional, List, Any
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from database import get_connection
import json

router = APIRouter()

def _parse_json_field(val):
    while isinstance(val, str):
        try:
            val = json.loads(val)
        except Exception:
            break
    return val




async def _sync_event_trigger_registry(conn, flow_id: int, flow_name: Optional[str], states_raw: Any):
    """Create, update, or disable rows in flw_event_triggers when a flow with trigger-event is saved."""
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
    states = _parse_json_field(states_raw)
    if not isinstance(states, list):
        return

    ev_cfg = None
    for node in states:
        if not isinstance(node, dict):
            continue
        data = node.get("data") or {}
        ntype = data.get("nodeType") or node.get("type")
        if ntype == "trigger-event":
            ev_cfg = data.get("config") or {}
            break

    if not ev_cfg or not ev_cfg.get("watch_target"):
        await conn.execute("DELETE FROM flw_event_triggers WHERE flow_id = $1", flow_id)
        return

    is_enabled = ev_cfg.get("is_enabled", True) is not False
    await conn.execute("""
        INSERT INTO flw_event_triggers (
            flow_id, flow_name, platform, connector_id, watch_target,
            cursor_field, event_filter, polling_interval, is_enabled, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CURRENT_TIMESTAMP)
        ON CONFLICT (flow_id) DO UPDATE SET
            flow_name = EXCLUDED.flow_name,
            platform = EXCLUDED.platform,
            connector_id = EXCLUDED.connector_id,
            watch_target = EXCLUDED.watch_target,
            cursor_field = EXCLUDED.cursor_field,
            event_filter = EXCLUDED.event_filter,
            polling_interval = EXCLUDED.polling_interval,
            is_enabled = EXCLUDED.is_enabled,
            updated_at = CURRENT_TIMESTAMP
    """,
        flow_id,
        flow_name or f"Flow {flow_id}",
        ev_cfg.get("platform", "Local Folder (New File)"),
        str(ev_cfg.get("connector_id") or ""),
        str(ev_cfg.get("watch_target") or ""),
        str(ev_cfg.get("cursor_field") or "id"),
        str(ev_cfg.get("event_filter") or ""),
        str(ev_cfg.get("polling_interval") or "5 minutes"),
        is_enabled,
    )


async def _sync_webhook_api_registry(conn, flow_id: int, flow_name: Optional[str], states_raw: Any):
    """Automatically create, update, or remove a Webhook API entry in flw_api_registry for this flow."""
    import re
    api_key = f"webhook_flow_{flow_id}"
    states = _parse_json_field(states_raw)
    if not isinstance(states, list):
        return

    webhook_cfg = None
    for node in states:
        if not isinstance(node, dict):
            continue
        data = node.get("data") or {}
        ntype = data.get("nodeType") or node.get("type")
        if ntype == "trigger-webhook":
            webhook_cfg = data.get("config") or {}
            break

    if not webhook_cfg or webhook_cfg.get("register_api") is False:
        await conn.execute("DELETE FROM flw_api_registry WHERE api_key = $1", api_key)
        return

    raw_slug = str(webhook_cfg.get("api_slug") or "").strip()
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", raw_slug).strip("-") if raw_slug else f"flow_{flow_id}"
    endpoint = f"/custom-apis/hooks/{slug}"
    allowed = webhook_cfg.get("allowed_methods", "POST only")
    method = "GET" if allowed == "POST and GET" else "POST"

    if not flow_name:
        row = await conn.fetchrow("SELECT flow_name FROM flw_state_machine WHERE id = $1", flow_id)
        flow_name = row["flow_name"] if row else f"Flow {flow_id}"

    params_payload = {
        "flow_id": flow_id,
        "slug": slug,
        "auth_type": webhook_cfg.get("auth_type", "None"),
        "auth_header": webhook_cfg.get("auth_header") or "X-API-Key",
        "auth_secret": webhook_cfg.get("auth_secret") or "",
        "allowed_methods": allowed,
        "payload_schema": webhook_cfg.get("payload_schema") or "{}",
    }
    response_example = json.dumps({"success": True, "flow_id": flow_id, "steps_executed": 1}, indent=2)

    existing = await conn.fetchrow("SELECT id FROM flw_api_registry WHERE api_key = $1", api_key)
    if existing:
        await conn.execute("""
            UPDATE flw_api_registry
            SET name = $1, method = $2, endpoint = $3, description = $4,
                api_group = 'webhooks', params = $5, response_example = $6,
                is_active = true, updated_at = CURRENT_TIMESTAMP
            WHERE api_key = $7
        """,
            f"{flow_name} (Webhook)", method, endpoint,
            f"Auto-generated webhook trigger for flow '{flow_name}' (ID {flow_id})",
            json.dumps(params_payload), response_example, api_key,
        )
    else:
        await conn.execute("""
            INSERT INTO flw_api_registry (
                api_key, name, method, endpoint, description,
                api_group, params, response_example, is_active, file_path
            )
            VALUES ($1, $2, $3, $4, $5, 'webhooks', $6, $7, true, 'webhook')
        """,
            api_key, f"{flow_name} (Webhook)", method, endpoint,
            f"Auto-generated webhook trigger for flow '{flow_name}' (ID {flow_id})",
            json.dumps(params_payload), response_example,
        )



class FlowCreate(BaseModel):
    flow_name: str
    description: Optional[str] = None
    is_main: bool = False
    states: Optional[Any] = []
    edges: Optional[Any] = []
    variables: Optional[Any] = []


class FlowUpdate(BaseModel):
    flow_name: Optional[str] = None
    description: Optional[str] = None
    is_main: Optional[bool] = None
    states: Optional[Any] = None
    edges: Optional[Any] = None
    variables: Optional[Any] = None


@router.get("")
async def get_flows():
    """Get all flows"""
    conn = await get_connection()
    try:
        rows = await conn.fetch("""
            SELECT id, flow_name, description, is_main, states, edges, variables, created_at, updated_at
            FROM flw_state_machine
            ORDER BY is_main DESC, flow_name
        """)
        
        flows = []
        for row in rows:
            flow = dict(row)
            # Parse JSON fields
            for field in ['states', 'edges', 'variables']:
                if flow[field] and isinstance(flow[field], str):
                    try:
                        flow[field] = json.loads(flow[field])
                    except:
                        flow[field] = []
            flows.append(flow)
        
        return {"flows": flows}
    except Exception as e:
        print(f"Error fetching flows: {e}")
        return {"flows": []}
    finally:
        await conn.close()


@router.get("/{flow_id}")
async def get_flow(flow_id: int):
    """Get a single flow by ID"""
    conn = await get_connection()
    try:
        row = await conn.fetchrow("""
            SELECT id, flow_name, description, is_main, states, edges, variables, created_at, updated_at
            FROM flw_state_machine
            WHERE id = $1
        """, flow_id)
        
        if not row:
            raise HTTPException(status_code=404, detail="Flow not found")
        
        flow = dict(row)
        # Parse JSON fields
        for field in ['states', 'edges', 'variables']:
            if flow[field] and isinstance(flow[field], str):
                try:
                    flow[field] = json.loads(flow[field])
                except:
                    flow[field] = []
        
        return flow
    finally:
        await conn.close()


@router.post("")
async def create_flow(flow: FlowCreate):
    """Create a new flow"""
    conn = await get_connection()
    try:
        result = await conn.fetchrow("""
            INSERT INTO flw_state_machine (flow_name, description, is_main, states, edges, variables)
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING id
        """,
            flow.flow_name,
            flow.description,
            flow.is_main,
            json.dumps(flow.states) if flow.states else '[]',
            json.dumps(flow.edges) if flow.edges else '[]',
            json.dumps(flow.variables) if flow.variables else '[]'
        )
        await _sync_webhook_api_registry(conn, result["id"], flow.flow_name, flow.states)
        await _sync_event_trigger_registry(conn, result["id"], flow.flow_name, flow.states)
        return {"id": result["id"], "flow_name": flow.flow_name}
    finally:
        await conn.close()


@router.put("/{flow_id}")
async def update_flow(flow_id: int, flow: FlowUpdate):
    """Update a flow"""
    conn = await get_connection()
    try:
        updates = []
        params = []
        param_idx = 1
        
        if flow.flow_name is not None:
            updates.append(f"flow_name = ${param_idx}")
            params.append(flow.flow_name)
            param_idx += 1
        
        if flow.description is not None:
            updates.append(f"description = ${param_idx}")
            params.append(flow.description)
            param_idx += 1
        
        if flow.is_main is not None:
            updates.append(f"is_main = ${param_idx}")
            params.append(flow.is_main)
            param_idx += 1
        
        if flow.states is not None:
            updates.append(f"states = ${param_idx}")
            params.append(json.dumps(flow.states))
            param_idx += 1
        
        if flow.edges is not None:
            updates.append(f"edges = ${param_idx}")
            params.append(json.dumps(flow.edges))
            param_idx += 1
        
        if flow.variables is not None:
            updates.append(f"variables = ${param_idx}")
            params.append(json.dumps(flow.variables))
            param_idx += 1
        
        if not updates:
            return {"updated": False}
        
        updates.append("updated_at = CURRENT_TIMESTAMP")
        params.append(flow_id)
        
        query = f"""
            UPDATE flw_state_machine
            SET {', '.join(updates)}
            WHERE id = ${param_idx}
            RETURNING id
        """
        
        result = await conn.fetchrow(query, *params)
        if not result:
            raise HTTPException(status_code=404, detail="Flow not found")
        
        if flow.states is not None:
            await _sync_webhook_api_registry(conn, result["id"], flow.flow_name, flow.states)
        await _sync_event_trigger_registry(conn, result["id"], flow.flow_name, flow.states)
        return {"updated": True, "id": result["id"]}
    finally:
        await conn.close()


@router.delete("/{flow_id}")
async def delete_flow(flow_id: int):
    """Delete a flow"""
    conn = await get_connection()
    try:
        result = await conn.fetchrow(
            "DELETE FROM flw_state_machine WHERE id = $1 RETURNING id",
            flow_id
        )
        if not result:
            raise HTTPException(status_code=404, detail="Flow not found")
        await conn.execute("DELETE FROM flw_api_registry WHERE api_key = $1", f"webhook_flow_{flow_id}")
        await conn.execute("DELETE FROM flw_event_triggers WHERE flow_id = $1", flow_id)
        return {"deleted": True}
    finally:
        await conn.close()
