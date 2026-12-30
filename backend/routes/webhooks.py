import json, os
from typing import Any, Optional
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from core.auth import ProjectContext, require_permission
from core.database import get_connection
from services.webhook_registry import ensure_webhook_address_free
from services.flow_executor import _unwrap_json, _execute_flow_by_id

router = APIRouter()

@router.api_route("/hooks/{hook_slug}", methods=["GET", "POST", "PUT"])
async def invoke_webhook_hook(hook_slug: str, request: Request):
    """Receive an incoming HTTP webhook request and execute the linked workflow."""
    endpoint_path = f"/custom-apis/hooks/{hook_slug}"
    conn = await get_connection()
    try:
        api = await conn.fetchrow("""
            SELECT api_key, name, method, params, is_active, org_id, project_id
            FROM flw_api_registry
            WHERE endpoint = $1 AND is_active = true
        """, endpoint_path)

        if not api:
            raise HTTPException(status_code=404, detail=f"Active webhook '{hook_slug}' not found")

        params = _unwrap_json(api["params"]) or {}
        allowed = params.get("allowed_methods", "POST only")
        req_method = request.method.upper()
        if allowed == "POST only" and req_method != "POST":
            raise HTTPException(status_code=405, detail="Method not allowed (POST only)")
        if allowed == "POST and GET" and req_method not in ("POST", "GET"):
            raise HTTPException(status_code=405, detail="Method not allowed (POST and GET only)")

        auth_type = params.get("auth_type", "None")
        auth_secret = str(params.get("auth_secret") or "")
        if auth_type == "API Key (Header)" and auth_secret:
            header_name = params.get("auth_header") or "X-API-Key"
            if request.headers.get(header_name, "") != auth_secret:
                raise HTTPException(status_code=401, detail="Invalid API key")
        elif auth_type == "Bearer Token" and auth_secret:
            if request.headers.get("Authorization", "") != f"Bearer {auth_secret}":
                raise HTTPException(status_code=401, detail="Invalid Bearer token")

        payload: Any = {}
        if req_method in ("POST", "PUT"):
            try:
                payload = await request.json()
            except Exception:
                payload = dict(request.query_params)
        else:
            payload = dict(request.query_params)

        if (not payload or payload == {}) and isinstance(params, dict) and params.get("payload_schema"):
            raw_ps = params.get("payload_schema")
            while isinstance(raw_ps, str):
                try:
                    raw_ps = json.loads(raw_ps)
                except Exception:
                    break
            if isinstance(raw_ps, (dict, list)) and raw_ps:
                payload = raw_ps

        # Only workflows of the project that owns this webhook may run.
        all_flows = await conn.fetch(
            "SELECT id, states FROM flw_state_machine WHERE org_id = $1 AND project_id = $2 ORDER BY id ASC",
            api["org_id"], api["project_id"],
        )
        target_flow_ids = [int(f["id"]) for f in all_flows if str(f["id"]) == str(params.get("flow_id"))]
        for frow in all_flows:
            fid = int(frow["id"])
            if fid in target_flow_ids:
                continue
            st_list = _unwrap_json(frow["states"]) or []
            if not isinstance(st_list, list):
                continue
            for nd in st_list:
                if not isinstance(nd, dict):
                    continue
                ndata = nd.get("data") or {}
                ntype = ndata.get("nodeType") or nd.get("type")
                ncfg = ndata.get("config") or nd.get("config") or {}
                if ntype == "trigger-webhook":
                    if (
                        ncfg.get("existing_webhook_key") == api["api_key"]
                        or ncfg.get("api_slug") == hook_slug
                        or endpoint_path in str(ncfg.get("webhook_url", ""))
                    ):
                        target_flow_ids.append(fid)
                        break

        if not target_flow_ids:
            raise HTTPException(status_code=400, detail=f"No workflows are subscribed to webhook '{hook_slug}'")

        results = []
        for fid in target_flow_ids:
            res = await _execute_flow_by_id(conn, fid, payload, trigger_source="webhook", trigger_detail=endpoint_path)
            results.append(res)

        if len(results) == 1:
            return results[0]
        return {
            "success": all(r.get("success") for r in results),
            "workflows_triggered": len(results),
            "executions": results,
        }
    finally:
        await conn.close()


class WebhookRegisterRequest(BaseModel):
    existing_api_key: Optional[str] = None
    flow_id: Optional[int] = None
    flow_name: Optional[str] = None
    api_slug: Optional[str] = None
    payload_schema: Optional[str] = None
    auth_type: str = "None"
    auth_header: Optional[str] = None
    auth_secret: Optional[str] = None
    allowed_methods: str = "POST only"


@router.post("/register-webhook")
async def register_webhook_api(req: WebhookRegisterRequest, ctx: ProjectContext = Depends(require_permission("custom_apis:write"))):
    """Create or update a Webhook API in flw_api_registry and return all populated config fields."""
    import re, secrets
    conn = await get_connection()
    try:
        if req.flow_id and not await conn.fetchval(
            "SELECT 1 FROM flw_state_machine WHERE id = $1 AND org_id = $2 AND project_id = $3",
            req.flow_id, ctx.org_id, ctx.project_id,
        ):
            raise HTTPException(status_code=404, detail="Flow not found")
        flow_id = req.flow_id
        flow_name = req.flow_name

        raw_slug = (req.api_slug or "").strip()
        if raw_slug:
            slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", raw_slug).strip("-")
        elif flow_id:
            slug = f"flow_{flow_id}"
        else:
            slug = f"hook_{secrets.token_hex(3)}"

        api_key = (req.existing_api_key or "").strip() or f"webhook_{slug}"
        endpoint = f"/custom-apis/hooks/{slug}"
        base_url = os.getenv("API_BASE_URL", "http://localhost:8000").rstrip("/")
        full_url = f"{base_url}{endpoint}"
        method = "GET" if req.allowed_methods == "POST and GET" else "POST"

        auth_header = (req.auth_header or "").strip() or ("X-API-Key" if req.auth_type == "API Key (Header)" else "")
        auth_secret = (req.auth_secret or "").strip()
        if req.auth_type in ("API Key (Header)", "Bearer Token", "HMAC Signature") and not auth_secret:
            auth_secret = f"whsec_{secrets.token_hex(12)}"

        display_name = f"{raw_slug or flow_name or slug} (Webhook)"
        params_payload = {
            "flow_id": flow_id,
            "slug": slug,
            "auth_type": req.auth_type,
            "auth_header": auth_header,
            "auth_secret": auth_secret,
            "allowed_methods": req.allowed_methods,
            "payload_schema": req.payload_schema or "{}",
        }
        response_example = json.dumps({"success": True, "flow_id": flow_id, "steps_executed": 1}, indent=2)

        await ensure_webhook_address_free(conn, ctx, endpoint, api_key)

        existing = await conn.fetchrow("SELECT id FROM flw_api_registry WHERE api_key = $1 AND org_id = $2 AND project_id = $3", api_key, ctx.org_id, ctx.project_id)
        if existing:
            await conn.execute("""
                UPDATE flw_api_registry
                SET name = $1, method = $2, endpoint = $3, description = $4,
                    api_group = 'webhooks', params = $5, response_example = $6,
                    is_active = true, updated_at = CURRENT_TIMESTAMP
                WHERE id = $7
            """, display_name, method, endpoint, f"Webhook trigger endpoint for {flow_name or slug}",
                 json.dumps(params_payload), response_example, existing["id"])
        else:
            await conn.execute("""
                INSERT INTO flw_api_registry (
                    api_key, name, method, endpoint, description,
                    api_group, params, response_example, is_active, file_path, org_id, project_id
                )
                VALUES ($1, $2, $3, $4, $5, 'webhooks', $6, $7, true, 'webhook', $8, $9)
            """, api_key, display_name, method, endpoint, f"Webhook trigger endpoint for {flow_name or slug}",
                 json.dumps(params_payload), response_example, ctx.org_id, ctx.project_id)

        return {
            "success": True,
            "api_key": api_key,
            "api_slug": slug,
            "webhook_url": full_url,
            "auth_header": auth_header,
            "auth_secret": auth_secret,
            "flow_id": flow_id,
        }
    finally:
        await conn.close()
