"""
import re
Custom API Registry Routes
"""
from typing import Optional, Dict, Any
from fastapi import APIRouter, Body, Depends, HTTPException, Request
from pydantic import BaseModel
from core.auth import ProjectContext, require_permission
from core.database import get_connection
from core.config import API_BASE_URL
from core.tenancy import OWN_FIRST, VISIBLE_APIS
from services.webhook_registry import ensure_webhook_address_free
import json
import inspect
import importlib
import os

router = APIRouter()


async def _not_editable(conn, ctx: ProjectContext, api_key: str) -> HTTPException:
    """403 for an entry shipped with LoadAI, 404 for one that does not exist or belongs to someone else."""
    if await conn.fetchval(f"SELECT 1 FROM flw_api_registry WHERE {VISIBLE_APIS} AND api_key = $3", ctx.org_id, ctx.project_id, api_key):
        return HTTPException(status_code=403, detail="This API is built in and shared by all projects, so it cannot be changed")
    return HTTPException(status_code=404, detail="API not found")


class ApiCreate(BaseModel):
    api_key: str
    display_name: str
    method: str = "GET"
    endpoint: str
    description: Optional[str] = None
    api_group: Optional[str] = None
    request_params: Optional[Dict[str, Any]] = None
    response_example: Optional[str] = None
    is_active: bool = True


class ApiUpdate(BaseModel):
    display_name: Optional[str] = None
    method: Optional[str] = None
    endpoint: Optional[str] = None
    description: Optional[str] = None
    api_group: Optional[str] = None
    request_params: Optional[Dict[str, Any]] = None
    response_example: Optional[str] = None
    is_active: Optional[bool] = None


@router.get("")
async def get_apis(ctx: ProjectContext = Depends(require_permission("custom_apis:read"))):
    """Get all APIs in the registry"""
    conn = await get_connection()
    try:
        apis = await conn.fetch(f"""
            SELECT api_key, name as display_name, method, api_group, endpoint
            FROM flw_api_registry
            WHERE {VISIBLE_APIS} AND is_active = true
            ORDER BY api_group, name
        """, ctx.org_id, ctx.project_id)
        
        # Get unique groups
        groups = await conn.fetch(f"""
            SELECT DISTINCT api_group 
            FROM flw_api_registry 
            WHERE {VISIBLE_APIS} AND api_group IS NOT NULL AND api_group != ''
            ORDER BY api_group
        """, ctx.org_id, ctx.project_id)
        
        return {
            "apis": [dict(a) for a in apis],
            "groups": [g["api_group"] for g in groups]
        }
    finally:
        await conn.close()


@router.get("/{api_key}")
async def get_api(api_key: str, ctx: ProjectContext = Depends(require_permission("custom_apis:read"))):
    """Get a single API by key"""
    conn = await get_connection()
    try:
        api = await conn.fetchrow(f"""
            SELECT id, api_key, name as display_name, method, endpoint, description,
                   api_group, params as request_params, response_example, is_active,
                   created_at, updated_at
            FROM flw_api_registry
            WHERE {VISIBLE_APIS} AND api_key = $3
            ORDER BY {OWN_FIRST} LIMIT 1
        """, ctx.org_id, ctx.project_id, api_key)
        
        if not api:
            raise HTTPException(status_code=404, detail="API not found")
        
        return dict(api)
    finally:
        await conn.close()


@router.get("/{api_key}/fields")
async def get_api_response_fields(api_key: str, request: Request, ctx: ProjectContext = Depends(require_permission("custom_apis:read"))):
    """Get response fields by calling the API and extracting field paths"""
    import httpx
    
    conn = await get_connection()
    try:
        api = await conn.fetchrow(f"""
            SELECT endpoint, method, params
            FROM flw_api_registry
            WHERE {VISIBLE_APIS} AND api_key = $3 AND is_active = true
            ORDER BY {OWN_FIRST} LIMIT 1
        """, ctx.org_id, ctx.project_id, api_key)
        
        if not api:
            raise HTTPException(status_code=404, detail="API not found")
        
        endpoint = api['endpoint']
        method = api['method'] or 'GET'
        
        # Replace path parameters with sample values for testing
        import re
        test_endpoint = endpoint
        # Replace {param} with sample value (101 for IDs - more likely to exist)
        test_endpoint = re.sub(r'\{[^}]+\}', '101', test_endpoint)
        
        # Build the full URL (assuming local API)
        if not test_endpoint.startswith('http'):
            base_url = API_BASE_URL
            full_url = f"{base_url}{test_endpoint}"
        else:
            full_url = test_endpoint
        
        
        # Our own routes need the caller's login. It is never sent to another host, and never with a
        # request that could change data.
        headers = {}
        if test_endpoint.startswith('/') and method.upper() == 'GET':
            headers = {k: request.headers[k] for k in ("authorization", "x-org-id", "x-project-id") if k in request.headers}

        # Call the API
        async with httpx.AsyncClient(timeout=10.0) as client:
            try:
                if method.upper() == 'GET':
                    response = await client.get(full_url, headers=headers)
                else:
                    response = await client.request(method.upper(), full_url)
                
                if response.status_code == 200:
                    data = response.json()
                    
                    # Extract field paths from response
                    def extract_fields(obj, prefix='', max_depth=3, current_depth=0):
                        fields = []
                        if current_depth >= max_depth:
                            return fields
                        
                        if isinstance(obj, dict):
                            for key, value in obj.items():
                                path = f"{prefix}.{key}" if prefix else key
                                fields.append(path)
                                if isinstance(value, (dict, list)) and current_depth < max_depth - 1:
                                    fields.extend(extract_fields(value, path, max_depth, current_depth + 1))
                        elif isinstance(obj, list) and len(obj) > 0:
                            # Use first item as sample
                            sample = obj[0]
                            if isinstance(sample, dict):
                                for key, value in sample.items():
                                    path = f"{prefix}[].{key}" if prefix else f"[].{key}"
                                    fields.append(path)
                                    if isinstance(value, (dict, list)) and current_depth < max_depth - 1:
                                        fields.extend(extract_fields(value, path, max_depth, current_depth + 1))
                        
                        return fields
                    
                    fields = extract_fields(data)
                    # Remove duplicates and sort
                    fields = sorted(list(set(fields)))
                    
                    return {"api_key": api_key, "fields": fields}
                else:
                    return {"api_key": api_key, "fields": [], "error": f"API returned status {response.status_code}"}
            except Exception as e:
                return {"api_key": api_key, "fields": [], "error": str(e)}
    finally:
        await conn.close()


@router.post("")
async def create_api(api: ApiCreate, ctx: ProjectContext = Depends(require_permission("custom_apis:write"))):
    """Create a new API entry"""
    conn = await get_connection()
    try:
        # Check if api_key already exists
        existing = await conn.fetchrow(
            f"SELECT id FROM flw_api_registry WHERE {VISIBLE_APIS} AND api_key = $3",
            ctx.org_id, ctx.project_id, api.api_key
        )
        if existing:
            raise HTTPException(status_code=400, detail="API key already exists")
        await ensure_webhook_address_free(conn, ctx, api.endpoint, api.api_key)
        
        result = await conn.fetchrow("""
            INSERT INTO flw_api_registry (
                api_key, name, method, endpoint, description,
                api_group, params, response_example, is_active, file_path, org_id, project_id
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'custom', $10, $11)
            RETURNING id
        """,
            api.api_key,
            api.display_name,
            api.method,
            api.endpoint,
            api.description,
            api.api_group,
            json.dumps(api.request_params) if api.request_params else None,
            api.response_example,
            api.is_active,
            ctx.org_id, ctx.project_id
        )
        
        return {"id": result["id"], "api_key": api.api_key}
    finally:
        await conn.close()


async def _sync_api_registry_to_webhook_flow(conn, ctx: ProjectContext, api_key: str):
    if not api_key.startswith("webhook_flow_"):
        return
    try:
        flow_id = int(api_key.replace("webhook_flow_", "", 1))
    except ValueError:
        return
    reg = await conn.fetchrow("SELECT method, endpoint, params FROM flw_api_registry WHERE api_key = $1 AND org_id = $2 AND project_id = $3", api_key, ctx.org_id, ctx.project_id)
    flow_row = await conn.fetchrow("SELECT states FROM flw_state_machine WHERE id = $1 AND org_id = $2 AND project_id = $3", flow_id, ctx.org_id, ctx.project_id)
    if not reg or not flow_row:
        return
    states = json.loads(flow_row["states"]) if isinstance(flow_row["states"], str) else (flow_row["states"] or [])
    if not isinstance(states, list):
        return
    raw_params = reg["params"]
    parsed = json.loads(raw_params) if isinstance(raw_params, str) else (raw_params or {})
    if isinstance(parsed, dict) and {"flow_id", "payload_schema"} <= set(parsed.keys()):
        sv = parsed.get("payload_schema")
        schema_str = sv if isinstance(sv, str) else json.dumps(sv or {}, indent=2)
    else:
        schema_str = json.dumps(parsed or {}, indent=2)
    ep = str(reg["endpoint"] or "")
    slug = ep.split("/custom-apis/hooks/", 1)[1].strip("/") if "/custom-apis/hooks/" in ep else ""
    for node in states:
        if isinstance(node, dict) and ((node.get("data") or {}).get("nodeType") or node.get("type")) == "trigger-webhook":
            data = node.get("data") or {}
            cfg = dict(data.get("config") or {})
            cfg["payload_schema"] = schema_str
            if slug:
                cfg["api_slug"] = slug
            if reg["method"] == "GET":
                cfg["allowed_methods"] = "POST and GET"
            elif reg["method"] == "POST" and cfg.get("allowed_methods") == "POST and GET":
                cfg["allowed_methods"] = "POST only"
            if isinstance(parsed, dict):
                for k in ("auth_type", "auth_header", "auth_secret"):
                    if k in parsed:
                        cfg[k] = parsed[k]
            data["config"] = cfg
            node["data"] = data
            await conn.execute("UPDATE flw_state_machine SET states = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2", json.dumps(states), flow_id)
            break


@router.put("/{api_key}")
async def update_api(api_key: str, api: ApiUpdate, ctx: ProjectContext = Depends(require_permission("custom_apis:write"))):
    """Update an existing API"""
    conn = await get_connection()
    try:
        updates = []
        params = []
        param_idx = 1
        
        if api.display_name is not None:
            updates.append(f"name = ${param_idx}")
            params.append(api.display_name)
            param_idx += 1
        
        if api.method is not None:
            updates.append(f"method = ${param_idx}")
            params.append(api.method)
            param_idx += 1
        
        if api.endpoint is not None:
            updates.append(f"endpoint = ${param_idx}")
            params.append(api.endpoint)
            param_idx += 1
        
        if api.description is not None:
            updates.append(f"description = ${param_idx}")
            params.append(api.description)
            param_idx += 1
        
        if api.api_group is not None:
            updates.append(f"api_group = ${param_idx}")
            params.append(api.api_group)
            param_idx += 1
        
        if api.request_params is not None:
            updates.append(f"params = ${param_idx}")
            params.append(json.dumps(api.request_params))
            param_idx += 1
        
        if api.response_example is not None:
            updates.append(f"response_example = ${param_idx}")
            params.append(api.response_example)
            param_idx += 1
        
        if api.is_active is not None:
            updates.append(f"is_active = ${param_idx}")
            params.append(api.is_active)
            param_idx += 1
        
        if not updates:
            return {"updated": False}
        
        if api.endpoint is not None:
            await ensure_webhook_address_free(conn, ctx, api.endpoint, api_key)
        updates.append("updated_at = CURRENT_TIMESTAMP")
        params.extend([api_key, ctx.org_id, ctx.project_id])
        
        query = f"""
            UPDATE flw_api_registry
            SET {', '.join(updates)}
            WHERE api_key = ${param_idx} AND org_id = ${param_idx + 1} AND project_id = ${param_idx + 2}
            RETURNING id
        """
        
        result = await conn.fetchrow(query, *params)
        
        if not result:
            raise await _not_editable(conn, ctx, api_key)
        await _sync_api_registry_to_webhook_flow(conn, ctx, api_key)
        
        return {"updated": True, "id": result["id"]}
    finally:
        await conn.close()


@router.get("/{api_key}/usage")
async def get_api_usage(api_key: str, ctx: ProjectContext = Depends(require_permission("custom_apis:read"))):
    """Return all workflows that reference this API or webhook."""
    conn = await get_connection()
    try:
        api = await conn.fetchrow(
            f"SELECT api_key, name, endpoint, params FROM flw_api_registry WHERE {VISIBLE_APIS} AND api_key = $3 ORDER BY {OWN_FIRST} LIMIT 1",
            ctx.org_id, ctx.project_id, api_key,
        )
        if not api:
            raise HTTPException(status_code=404, detail="API not found")

        endpoint = api["endpoint"] or ""
        slug = endpoint.replace("/custom-apis/hooks/", "") if endpoint.startswith("/custom-apis/hooks/") else ""
        params = api["params"] or {}
        while isinstance(params, str):
            try:
                params = json.loads(params)
            except Exception:
                break
        linked_flow_id = params.get("flow_id") if isinstance(params, dict) else None

        affected = {}
        rows = await conn.fetch("SELECT id, flow_name, states FROM flw_state_machine WHERE org_id = $1 AND project_id = $2 ORDER BY id ASC", ctx.org_id, ctx.project_id)
        for r in rows:
            fid = r["id"]
            fname = r["flow_name"] or f"Flow #{fid}"
            reasons = []
            if linked_flow_id and str(fid) == str(linked_flow_id):
                reasons.append("Primary Webhook Target")

            states = r["states"] or []
            if isinstance(states, str):
                try:
                    states = json.loads(states)
                except Exception:
                    states = []
            nodes = states.values() if isinstance(states, dict) else (states if isinstance(states, list) else [])
            for n in nodes:
                if not isinstance(n, dict):
                    continue
                ntype = n.get("type", "")
                cfg = n.get("config") or {}
                if ntype == "trigger-webhook":
                    if (
                        cfg.get("existing_webhook_key") == api_key
                        or (slug and cfg.get("api_slug") == slug)
                        or (endpoint and endpoint in str(cfg.get("webhook_url", "")))
                    ):
                        reasons.append("Webhook Trigger Node")
                elif ntype == "api-request":
                    if (
                        cfg.get("internal_api_key") == api_key
                        or (endpoint and endpoint == cfg.get("internal_api_endpoint"))
                    ):
                        reasons.append("API Request Node")

            if reasons:
                affected[fid] = {
                    "flow_id": fid,
                    "flow_name": fname,
                    "roles": sorted(set(reasons)),
                }

        return {
            "api_key": api_key,
            "name": api["name"],
            "endpoint": endpoint,
            "affected_workflows": list(affected.values()),
        }
    finally:
        await conn.close()


@router.post("/{api_key}/snooze")
async def snooze_api(api_key: str, payload: dict = Body(default={}), ctx: ProjectContext = Depends(require_permission("custom_apis:write"))):
    """Temporarily pause/snooze an API endpoint without deleting it."""
    minutes = int(payload.get("minutes") or 0)
    conn = await get_connection()
    try:
        row = await conn.fetchrow(
            "SELECT id, name, params FROM flw_api_registry WHERE api_key = $1 AND org_id = $2 AND project_id = $3",
            api_key, ctx.org_id, ctx.project_id,
        )
        if not row:
            raise await _not_editable(conn, ctx, api_key)
        params = row["params"] or {}
        while isinstance(params, str):
            try:
                params = json.loads(params)
            except Exception:
                params = {}
        if not isinstance(params, dict):
            params = {}
        params["snoozed"] = True
        params["snooze_minutes"] = minutes
        await conn.execute(
            "UPDATE flw_api_registry SET is_active = false, params = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2",
            json.dumps(params),
            row["id"],
        )
        return {"snoozed": True, "api_key": api_key, "name": row["name"], "minutes": minutes}
    finally:
        await conn.close()

@router.delete("/{api_key}")
async def delete_api(api_key: str, ctx: ProjectContext = Depends(require_permission("custom_apis:write"))):
    """Delete an API"""
    conn = await get_connection()
    try:
        result = await conn.fetchrow(
            "DELETE FROM flw_api_registry WHERE api_key = $1 AND org_id = $2 AND project_id = $3 RETURNING id",
            api_key, ctx.org_id, ctx.project_id
        )
        
        if not result:
            raise await _not_editable(conn, ctx, api_key)
        
        return {"deleted": True, "id": result["id"]}
    finally:
        await conn.close()


@router.get("/{api_key}/source")
async def get_api_source(api_key: str, ctx: ProjectContext = Depends(require_permission("custom_apis:read"))):
    """Get the source code of an API endpoint"""
    conn = await get_connection()
    try:
        api = await conn.fetchrow(f"""
            SELECT endpoint, method
            FROM flw_api_registry
            WHERE {VISIBLE_APIS} AND api_key = $3 AND is_active = true
            ORDER BY {OWN_FIRST} LIMIT 1
        """, ctx.org_id, ctx.project_id, api_key)
        
        if not api:
            raise HTTPException(status_code=404, detail="API not found")
        
        endpoint = api['endpoint']
        method = api['method'].lower()
        
        source_code = None
        file_path = None
        
        # Define route file mappings (prefix -> route file)
        route_mappings = {
            '/state-flows': ('routes/flows.py', ''),
            '/state-templates': ('routes/templates.py', ''),
            '/custom-apis': ('routes/custom_apis.py', ''),
            '/workflow-components': ('routes/workflow_components.py', ''),
        }
        
        def find_function_in_file(full_path: str, relative_path: str, decorator_pattern: str, route_suffix: str = None) -> tuple:
            """Helper to find function source in a file"""
            try:
                with open(full_path, 'r', encoding='utf-8') as f:
                    content = f.read()
                
                lines = content.split('\n')
                
                # Determine what to search for in the decorator
                search_patterns = []
                if route_suffix is not None:
                    # For routed files, look for the suffix (e.g., "" or "/{id}")
                    search_patterns.append(f'("{route_suffix}")')
                    search_patterns.append(f"('{route_suffix}')")
                    if route_suffix == '':
                        search_patterns.append('("")')
                        search_patterns.append("('')")
                # Also try full endpoint
                search_patterns.append(f'("{endpoint}")')
                search_patterns.append(f"('{endpoint}')")
                search_patterns.append(endpoint)
                
                for i, line in enumerate(lines):
                    # Look for route decorator
                    line_lower = line.lower()
                    if not (decorator_pattern in line_lower or '@app.' in line_lower or '@router.' in line_lower):
                        continue
                    
                    # Check if any of our patterns match
                    matches = any(pattern in line for pattern in search_patterns)
                    if not matches:
                        continue
                    
                    function_lines = [line]
                    k = i + 1
                    
                    # Collect additional decorators until we hit 'def' or 'async def'
                    while k < len(lines):
                        ln = lines[k]
                        if ln.strip().startswith('def ') or ln.strip().startswith('async def '):
                            break
                        elif ln.strip().startswith('@'):
                            function_lines.append(ln)
                        k += 1
                    
                    if k >= len(lines):
                        continue
                    
                    # Now we're at the function definition line
                    # Collect the entire function signature (may span multiple lines)
                    signature_complete = False
                    paren_count = 0
                    
                    while k < len(lines) and not signature_complete:
                        ln = lines[k]
                        function_lines.append(ln)
                        
                        # Count parentheses to handle multi-line signatures
                        paren_count += ln.count('(') - ln.count(')')
                        
                        # Signature is complete when we see ):
                        if '):' in ln or (paren_count <= 0 and ':' in ln):
                            signature_complete = True
                        
                        k += 1
                    
                    if not signature_complete:
                        continue
                    
                    # Now capture the function body
                    # Skip empty lines and find base indentation
                    while k < len(lines) and lines[k].strip() == '':
                        k += 1
                    
                    if k >= len(lines):
                        return '\n'.join(function_lines), relative_path
                    
                    base_indent = len(lines[k]) - len(lines[k].lstrip())
                    if base_indent == 0:
                        base_indent = 4  # Default
                    
                    while k < len(lines):
                        ln = lines[k]
                        
                        # Empty lines are OK (part of the function)
                        if ln.strip() == '':
                            function_lines.append(ln)
                            k += 1
                            continue
                        
                        current_indent = len(ln) - len(ln.lstrip())
                        
                        # Stop if we hit a line at column 0 that starts a new definition
                        if current_indent == 0:
                            stripped = ln.strip()
                            if stripped.startswith('@') or stripped.startswith('def ') or \
                               stripped.startswith('async def ') or stripped.startswith('class ') or \
                               stripped.startswith('from ') or stripped.startswith('import '):
                                break
                        
                        # Stop if indentation is less than base (back to module level)
                        if current_indent < base_indent and ln.strip():
                            break
                        
                        function_lines.append(ln)
                        k += 1
                    
                    # Remove trailing empty lines
                    while function_lines and function_lines[-1].strip() == '':
                        function_lines.pop()
                    
                    return '\n'.join(function_lines), relative_path
                
                return None, None
            except Exception as e:
                return None, None
        
        # First, try to find using route mappings
        routes_dir = os.path.dirname(__file__)
        base_dir = os.path.dirname(routes_dir)  # Parent of routes folder
        
        for prefix, (route_file, _) in route_mappings.items():
            if endpoint.startswith(prefix):
                # Calculate the suffix after the prefix
                route_suffix = endpoint[len(prefix):]
                
                # Normalize suffix for decorator matching
                if route_suffix == '':
                    route_suffix = ''  # Will match ("")
                elif not route_suffix.startswith('/'):
                    route_suffix = '/' + route_suffix
                
                full_path = os.path.join(base_dir, route_file)
                if os.path.exists(full_path):
                    source_code, file_path = find_function_in_file(
                        full_path, route_file, f'@router.{method}', route_suffix
                    )
                    if source_code:
                        break
        
        # If not found via mapping, try scanning all route files
        if not source_code:
            for filename in os.listdir(routes_dir):
                if not filename.endswith('.py') or filename.startswith('__'):
                    continue
                
                full_path = os.path.join(routes_dir, filename)
                source_code, file_path = find_function_in_file(full_path, f"routes/{filename}", f'@router.{method}')
                if source_code:
                    break
        
        # If still not found, try main.py
        if not source_code:
            main_path = os.path.join(os.path.dirname(__file__), '..', 'main.py')
            if os.path.exists(main_path):
                source_code, file_path = find_function_in_file(main_path, "main.py", f'@app.{method}')
        
        if not source_code:
            # Return a placeholder
            source_code = f"""# API: {api_key}
# Endpoint: {endpoint}
# Method: {method.upper()}

# Source code not found - this might be a dynamically registered API
# or the endpoint pattern doesn't match the registry entry."""
            file_path = "unknown"
        
        return {
            "api_key": api_key,
            "source": source_code,
            "file_path": file_path,
            "endpoint": endpoint,
            "method": method.upper()
        }
    finally:
        await conn.close()


@router.post("/{api_key}/generate-request")
async def generate_api_request(api_key: str, ctx: ProjectContext = Depends(require_permission("custom_apis:read"))):
    """Generate a sample request body for an API"""
    conn = await get_connection()
    try:
        api = await conn.fetchrow(f"""
            SELECT endpoint, method, params, description
            FROM flw_api_registry
            WHERE {VISIBLE_APIS} AND api_key = $3 AND is_active = true
            ORDER BY {OWN_FIRST} LIMIT 1
        """, ctx.org_id, ctx.project_id, api_key)
        
        if not api:
            raise HTTPException(status_code=404, detail="API not found")
        
        endpoint = api['endpoint']
        method = api['method']
        params = json.loads(api['params']) if api['params'] else {}
        if isinstance(params, dict) and "payload_schema" in params:
            raw_ps = params.get("payload_schema")
            while isinstance(raw_ps, str):
                try:
                    raw_ps = json.loads(raw_ps)
                except Exception:
                    break
            params = raw_ps if isinstance(raw_ps, (dict, list)) else {}
        
        # Generate sample request based on method and params
        sample_request = {}
        
        if method in ['POST', 'PUT', 'PATCH']:
            # Unwrap webhook payload_schema if stored inside params metadata
            if isinstance(params, dict) and "payload_schema" in params:
                raw_ps = params.get("payload_schema")
                while isinstance(raw_ps, str):
                    try:
                        raw_ps = json.loads(raw_ps)
                    except Exception:
                        break
                body_source = raw_ps if isinstance(raw_ps, (dict, list)) else {}
            else:
                body_source = params

            # Generate body from params or smart defaults
            if body_source:
                # Handle both dict and list formats for params
                if isinstance(body_source, dict):
                    params = body_source
                    for key, value in params.items():
                        if isinstance(value, dict):
                            if 'type' in value:
                                if value['type'] == 'string':
                                    sample_request[key] = f"example_{key}"
                                elif value['type'] in ['integer', 'number']:
                                    sample_request[key] = 1
                                elif value['type'] == 'boolean':
                                    sample_request[key] = True
                                elif value['type'] == 'array':
                                    sample_request[key] = []
                                elif value['type'] == 'object':
                                    sample_request[key] = {}
                            else:
                                sample_request[key] = value
                        elif value == 'string':
                            sample_request[key] = f"example_{key}"
                        elif value in ('number', 'integer'):
                            sample_request[key] = 1
                        elif value == 'boolean':
                            sample_request[key] = True
                        elif value == 'array':
                            sample_request[key] = []
                        elif value == 'object':
                            sample_request[key] = {}
                        elif value == 'string':
                            sample_request[key] = f"example_{key}"
                        elif value in ('number', 'integer'):
                            sample_request[key] = 1
                        elif value == 'boolean':
                            sample_request[key] = True
                        elif value == 'array':
                            sample_request[key] = []
                        elif value == 'object':
                            sample_request[key] = {}
                        else:
                            sample_request[key] = value
                elif isinstance(params, list):
                    for param in params:
                        if isinstance(param, dict) and 'name' in param:
                            param_name = param['name']
                            param_type = param.get('type', 'string')
                            if param_type == 'string':
                                sample_request[param_name] = f"example_{param_name}"
                            elif param_type in ['integer', 'number']:
                                sample_request[param_name] = 1
                            elif param_type == 'boolean':
                                sample_request[param_name] = True
                            elif param_type == 'array':
                                sample_request[param_name] = []
                            elif param_type == 'object':
                                sample_request[param_name] = {}
        
        # Generate path parameters
        path_params = {}
        import re
        path_param_matches = re.findall(r'\{(\w+)\}', endpoint)
        for param in path_param_matches:
            if 'id' in param.lower():
                path_params[param] = 1
            else:
                path_params[param] = f"example_{param}"
        
        # Generate query parameters for GET (exclude path params)
        # Only include required params, skip optional ones so API returns all results
        query_params = {}
        if method == 'GET' and params:
            if isinstance(params, dict):
                for key, value in params.items():
                    if key in path_params:
                        continue
                    # Only add if required
                    if isinstance(value, dict) and value.get('required', False):
                        if value.get('type') == 'string':
                            query_params[key] = f"example_{key}"
                        elif value.get('type') in ['integer', 'number']:
                            query_params[key] = 1
            elif isinstance(params, list):
                for param in params:
                    if isinstance(param, dict) and 'name' in param:
                        param_name = param['name']
                        param_in = param.get('in', 'query')
                        if param_in == 'path' or param_name in path_params:
                            continue
                        # Only add required params
                        if param.get('required', False):
                            param_type = param.get('type', 'string')
                            if param_type == 'string':
                                query_params[param_name] = f"example_{param_name}"
                            elif param_type in ['integer', 'number']:
                                query_params[param_name] = 1
        
        # Build full URL
        sample_url = endpoint
        for param, value in path_params.items():
            sample_url = sample_url.replace(f"{{{param}}}", str(value))
        
        if query_params:
            query_string = "&".join([f"{k}={v}" for k, v in query_params.items()])
            sample_url = f"{sample_url}?{query_string}"
        
        # Generate cURL command
        curl_command = f"curl -X {method} '{API_BASE_URL}{sample_url}'"
        if method in ['POST', 'PUT', 'PATCH'] and sample_request:
            curl_command += f" \\\n  -H 'Content-Type: application/json' \\\n  -d '{json.dumps(sample_request, ensure_ascii=False)}'"
        
        # Generate fetch code
        fetch_code = f"""fetch('{API_BASE_URL}{sample_url}', {{
  method: '{method}',
  headers: {{ 'Content-Type': 'application/json' }}"""
        if method in ['POST', 'PUT', 'PATCH'] and sample_request:
            fetch_code += f""",
  body: JSON.stringify({json.dumps(sample_request, ensure_ascii=False, indent=2)})"""
        fetch_code += "\n})"
        
        return {
                "api_key": api_key,
            "method": method,
            "endpoint": endpoint,
            "sample_url": sample_url,
            "path_params": path_params,
            "query_params": query_params,
            "body": sample_request if method in ['POST', 'PUT', 'PATCH'] else None,
            "curl": curl_command,
            "fetch": fetch_code
        }
    finally:
        await conn.close()


from fastapi import Request
