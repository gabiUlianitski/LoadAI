from typing import Any, Dict
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from core.auth import ProjectContext, require_permission
from core.tenancy import tenant_scope
from workflow_components.integrations.mcp_source import fetch_mcp_records, open_mcp_session, resolve_mcp_config

router = APIRouter()


class MCPConfigPayload(BaseModel):
    config: Dict[str, Any]


@router.post("/discover")
async def discover_mcp_server(payload: MCPConfigPayload, ctx: ProjectContext = Depends(require_permission("connectors:write"))):
    try:
        with tenant_scope(ctx.org_id, ctx.project_id):
            config = await resolve_mcp_config(payload.config)
        async with open_mcp_session({**config, "connector_id": None}) as session:
            tools_res = await session.list_tools()
            tools = [{"name": t.name, "description": getattr(t, "description", "") or "", "inputSchema": getattr(t, "inputSchema", None) or {}} for t in (getattr(tools_res, "tools", []) or [])]
            try:
                res_list = await session.list_resources()
                resources = [{"uri": str(r.uri), "name": getattr(r, "name", "") or str(r.uri), "description": getattr(r, "description", "") or ""} for r in (getattr(res_list, "resources", []) or [])]
            except Exception:
                resources = []
            return {"status": "ok", "tools": tools, "resources": resources}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"MCP discovery failed: {exc}")


@router.post("/preview")
async def preview_mcp_source(payload: MCPConfigPayload, ctx: ProjectContext = Depends(require_permission("connectors:write"))):
    try:
        with tenant_scope(ctx.org_id, ctx.project_id):
            records, logs = await fetch_mcp_records(payload.config, limit_override=5)
        return {"status": "ok", "records": records, "fields": list(records[0].keys()) if records else [], "logs": logs}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"MCP preview failed: {exc}")
