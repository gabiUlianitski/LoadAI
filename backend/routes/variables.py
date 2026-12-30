from typing import Optional, Any
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from core.auth import ProjectContext, require_permission
from core.database import get_connection

router = APIRouter()

class GlobalVariableIn(BaseModel):
    name: str
    type: str = "string"
    defaultValue: Optional[Any] = ""
    currentValue: Optional[Any] = ""
    description: Optional[str] = ""

def _row_to_dict(row) -> dict:
    d = dict(row)
    return {
        "id": d["id"], "name": d["name"], "type": d.get("var_type") or "string",
        "defaultValue": d.get("default_value") or "",
        "currentValue": d.get("current_value") or "",
        "description": d.get("description") or "", "scope": "global",
    }

async def fetch_global_variables_map(org_id, project_id) -> dict:
    conn = await get_connection()
    try:
        rows = await conn.fetch("SELECT name, default_value, current_value FROM flw_global_variables WHERE org_id = $1 AND project_id = $2 ORDER BY name", org_id, project_id)
        return {r["name"]: (r["current_value"] if r["current_value"] not in (None, "") else (r["default_value"] or "")) for r in rows}
    finally:
        await conn.close()

@router.get("")
async def list_global_variables(ctx: ProjectContext = Depends(require_permission("flows:read"))):
    conn = await get_connection()
    try:
        rows = await conn.fetch("SELECT * FROM flw_global_variables WHERE org_id = $1 AND project_id = $2 ORDER BY name", ctx.org_id, ctx.project_id)
        return {"variables": [_row_to_dict(r) for r in rows]}
    finally:
        await conn.close()

@router.post("")
async def upsert_global_variable(payload: GlobalVariableIn, ctx: ProjectContext = Depends(require_permission("flows:write"))):
    clean = payload.name.strip()
    if not clean:
        raise HTTPException(status_code=400, detail="Variable name is required")
    dv = "" if payload.defaultValue is None else str(payload.defaultValue)
    cv = dv if payload.currentValue is None else str(payload.currentValue)
    conn = await get_connection()
    try:
        row = await conn.fetchrow("""
            INSERT INTO flw_global_variables (name, var_type, default_value, current_value, description, org_id, project_id, updated_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP)
            ON CONFLICT (org_id, project_id, name) DO UPDATE SET
                var_type = EXCLUDED.var_type, default_value = EXCLUDED.default_value,
                current_value = EXCLUDED.current_value, description = EXCLUDED.description, updated_at = CURRENT_TIMESTAMP
            RETURNING *
        """, clean, payload.type or "string", dv, cv, payload.description or "", ctx.org_id, ctx.project_id)
        return {"variable": _row_to_dict(row)}
    finally:
        await conn.close()

class GlobalVariablesBulkIn(BaseModel):
    variables: list[GlobalVariableIn] = []


@router.put("")
async def replace_global_variables(payload: GlobalVariablesBulkIn, ctx: ProjectContext = Depends(require_permission("flows:write"))):
    conn = await get_connection()
    try:
        async with conn.transaction():
            kept_names: list[str] = []
            saved = []
            for item in payload.variables:
                clean = item.name.strip()
                if not clean:
                    continue
                kept_names.append(clean)
                dv = "" if item.defaultValue is None else str(item.defaultValue)
                cv = dv if item.currentValue is None else str(item.currentValue)
                row = await conn.fetchrow("""
                    INSERT INTO flw_global_variables (name, var_type, default_value, current_value, description, org_id, project_id, updated_at)
                    VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP)
                    ON CONFLICT (org_id, project_id, name) DO UPDATE SET
                        var_type = EXCLUDED.var_type, default_value = EXCLUDED.default_value,
                        current_value = EXCLUDED.current_value, description = EXCLUDED.description, updated_at = CURRENT_TIMESTAMP
                    RETURNING *
                """, clean, item.type or "string", dv, cv, item.description or "", ctx.org_id, ctx.project_id)
                saved.append(_row_to_dict(row))
            if kept_names:
                await conn.execute(
                    "DELETE FROM flw_global_variables WHERE org_id = $1 AND project_id = $2 AND NOT (name = ANY($3::text[]))",
                    ctx.org_id, ctx.project_id, kept_names,
                )
            else:
                await conn.execute(
                    "DELETE FROM flw_global_variables WHERE org_id = $1 AND project_id = $2",
                    ctx.org_id, ctx.project_id,
                )
        return {"variables": saved}
    finally:
        await conn.close()


@router.delete("/{var_name}")
async def delete_global_variable(var_name: str, ctx: ProjectContext = Depends(require_permission("flows:write"))):
    conn = await get_connection()
    try:
        await conn.execute("DELETE FROM flw_global_variables WHERE name = $1 AND org_id = $2 AND project_id = $3", var_name, ctx.org_id, ctx.project_id)
        return {"deleted": True, "name": var_name}
    finally:
        await conn.close()


import json
import re


def _extract_node_label(node: dict) -> str:
    data = node.get("data") or {}
    return str(data.get("label") or data.get("nodeType") or node.get("type") or node.get("id") or "Node")


def _node_uses_var(node: dict, var_name: str) -> bool:
    blob = json.dumps(node, ensure_ascii=False)
    esc = re.escape(var_name)
    patterns = [
        rf"\bglobal\.{esc}\b",
        rf"\bvars\.{esc}\b",
        rf"\{{\{{\s*(?:global\.|vars\.)?{esc}\s*\}}\}}",
        rf'"(?:output_variable|external_output_variable|conditionVariable|loop_variable|index_variable|cursor_variable|variable|name)"\s*:\s*"{esc}"',
    ]
    return any(re.search(pat, blob) for pat in patterns)


@router.get("/usage")
async def get_variable_usage(ctx: ProjectContext = Depends(require_permission("flows:read"))):
    conn = await get_connection()
    try:
        g_rows = await conn.fetch("SELECT name FROM flw_global_variables WHERE org_id = $1 AND project_id = $2", ctx.org_id, ctx.project_id)
        f_rows = await conn.fetch("SELECT id, flow_name, states, variables FROM flw_state_machine WHERE org_id = $1 AND project_id = $2 ORDER BY flow_name", ctx.org_id, ctx.project_id)

        all_names = {r["name"] for r in g_rows if r["name"]}
        parsed_flows = []
        for fr in f_rows:
            states = fr["states"]
            while isinstance(states, str):
                try:
                    states = json.loads(states)
                except Exception:
                    states = []
            if not isinstance(states, list):
                states = []

            fvars = fr["variables"]
            while isinstance(fvars, str):
                try:
                    fvars = json.loads(fvars)
                except Exception:
                    fvars = []
            if isinstance(fvars, list):
                for v in fvars:
                    if isinstance(v, dict) and v.get("name"):
                        all_names.add(str(v["name"]))

            parsed_flows.append({
                "flow_id": fr["id"],
                "flow_name": fr["flow_name"] or f"Flow {fr['id']}",
                "states": states,
            })

        usage: dict[str, list[dict]] = {name: [] for name in sorted(all_names)}
        for name in usage:
            for fl in parsed_flows:
                matched_nodes = []
                for nd in fl["states"]:
                    if isinstance(nd, dict) and _node_uses_var(nd, name):
                        lbl = _extract_node_label(nd)
                        if lbl not in matched_nodes:
                            matched_nodes.append(lbl)
                if matched_nodes:
                    usage[name].append({
                        "flow_id": fl["flow_id"],
                        "flow_name": fl["flow_name"],
                        "nodes": matched_nodes,
                    })
        return {"usage": usage}
    finally:
        await conn.close()
