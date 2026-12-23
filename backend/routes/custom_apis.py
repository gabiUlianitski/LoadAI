"""
import re
Custom API Registry Routes
"""
from typing import Optional, Dict, Any
from fastapi import APIRouter, HTTPException, Body
from pydantic import BaseModel
from database import get_connection
from config import API_BASE_URL
import json
import inspect
import importlib
import os

router = APIRouter()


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
async def get_apis():
    """Get all APIs in the registry"""
    conn = await get_connection()
    try:
        apis = await conn.fetch("""
            SELECT api_key, name as display_name, method, api_group, endpoint
            FROM flw_api_registry
            WHERE is_active = true
            ORDER BY api_group, name
        """)
        
        # Get unique groups
        groups = await conn.fetch("""
            SELECT DISTINCT api_group 
            FROM flw_api_registry 
            WHERE api_group IS NOT NULL AND api_group != ''
            ORDER BY api_group
        """)
        
        return {
            "apis": [dict(a) for a in apis],
            "groups": [g["api_group"] for g in groups]
        }
    finally:
        await conn.close()


@router.get("/{api_key}")
async def get_api(api_key: str):
    """Get a single API by key"""
    conn = await get_connection()
    try:
        api = await conn.fetchrow("""
            SELECT id, api_key, name as display_name, method, endpoint, description,
                   api_group, params as request_params, response_example, is_active,
                   created_at, updated_at
            FROM flw_api_registry
            WHERE api_key = $1
        """, api_key)
        
        if not api:
            raise HTTPException(status_code=404, detail="API not found")
        
        return dict(api)
    finally:
        await conn.close()


@router.get("/{api_key}/fields")
async def get_api_response_fields(api_key: str):
    """Get response fields by calling the API and extracting field paths"""
    import httpx
    
    conn = await get_connection()
    try:
        api = await conn.fetchrow("""
            SELECT endpoint, method, params
            FROM flw_api_registry
            WHERE api_key = $1 AND is_active = true
        """, api_key)
        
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
        
        
        # Call the API
        async with httpx.AsyncClient(timeout=10.0) as client:
            try:
                if method.upper() == 'GET':
                    response = await client.get(full_url)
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
async def create_api(api: ApiCreate):
    """Create a new API entry"""
    conn = await get_connection()
    try:
        # Check if api_key already exists
        existing = await conn.fetchrow(
            "SELECT id FROM flw_api_registry WHERE api_key = $1",
            api.api_key
        )
        if existing:
            raise HTTPException(status_code=400, detail="API key already exists")
        
        result = await conn.fetchrow("""
            INSERT INTO flw_api_registry (
                api_key, name, method, endpoint, description,
                api_group, params, response_example, is_active, file_path
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'custom')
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
            api.is_active
        )
        
        return {"id": result["id"], "api_key": api.api_key}
    finally:
        await conn.close()


async def _sync_api_registry_to_webhook_flow(conn, api_key: str):
    if not api_key.startswith("webhook_flow_"):
        return
    try:
        flow_id = int(api_key.replace("webhook_flow_", "", 1))
    except ValueError:
        return
    reg = await conn.fetchrow("SELECT method, endpoint, params FROM flw_api_registry WHERE api_key = $1", api_key)
    flow_row = await conn.fetchrow("SELECT states FROM flw_state_machine WHERE id = $1", flow_id)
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
async def update_api(api_key: str, api: ApiUpdate):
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
        
        updates.append("updated_at = CURRENT_TIMESTAMP")
        params.append(api_key)
        
        query = f"""
            UPDATE flw_api_registry
            SET {', '.join(updates)}
            WHERE api_key = ${param_idx}
            RETURNING id
        """
        
        result = await conn.fetchrow(query, *params)
        
        if not result:
            raise HTTPException(status_code=404, detail="API not found")
        await _sync_api_registry_to_webhook_flow(conn, api_key)
        
        return {"updated": True, "id": result["id"]}
    finally:
        await conn.close()


@router.get("/{api_key}/usage")
async def get_api_usage(api_key: str):
    """Return all workflows that reference this API or webhook."""
    conn = await get_connection()
    try:
        api = await conn.fetchrow(
            "SELECT api_key, name, endpoint, params FROM flw_api_registry WHERE api_key = $1",
            api_key,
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
        rows = await conn.fetch("SELECT id, flow_name, states FROM flw_state_machine ORDER BY id ASC")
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
async def snooze_api(api_key: str, payload: dict = Body(default={})):
    """Temporarily pause/snooze an API endpoint without deleting it."""
    minutes = int(payload.get("minutes") or 0)
    conn = await get_connection()
    try:
        row = await conn.fetchrow(
            "SELECT id, name, params FROM flw_api_registry WHERE api_key = $1",
            api_key,
        )
        if not row:
            raise HTTPException(status_code=404, detail="API not found")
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
            "UPDATE flw_api_registry SET is_active = false, params = $1, updated_at = CURRENT_TIMESTAMP WHERE api_key = $2",
            json.dumps(params),
            api_key,
        )
        return {"snoozed": True, "api_key": api_key, "name": row["name"], "minutes": minutes}
    finally:
        await conn.close()

@router.delete("/{api_key}")
async def delete_api(api_key: str):
    """Delete an API"""
    conn = await get_connection()
    try:
        result = await conn.fetchrow(
            "DELETE FROM flw_api_registry WHERE api_key = $1 RETURNING id",
            api_key
        )
        
        if not result:
            raise HTTPException(status_code=404, detail="API not found")
        
        return {"deleted": True, "id": result["id"]}
    finally:
        await conn.close()


@router.get("/{api_key}/source")
async def get_api_source(api_key: str):
    """Get the source code of an API endpoint"""
    conn = await get_connection()
    try:
        api = await conn.fetchrow("""
            SELECT endpoint, method
            FROM flw_api_registry
            WHERE api_key = $1 AND is_active = true
        """, api_key)
        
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
async def generate_api_request(api_key: str):
    """Generate a sample request body for an API"""
    conn = await get_connection()
    try:
        api = await conn.fetchrow("""
            SELECT endpoint, method, params, description
            FROM flw_api_registry
            WHERE api_key = $1 AND is_active = true
        """, api_key)
        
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

def _unwrap_json(val):
    while isinstance(val, str):
        try:
            val = json.loads(val)
        except Exception:
            break
    return val


async def _execute_flow_by_id(conn, flow_id: int, initial_payload: Any, trigger_source: str = "webhook", trigger_detail: str = "") -> Dict[str, Any]:
    """Execute a saved workflow graph on the server starting from its trigger node."""
    import time
    from workflow_components import get_component
    _run_t0 = time.monotonic()

    row = await conn.fetchrow(
        "SELECT id, flow_name, states, edges, COALESCE(properties, '{}'::jsonb) AS properties FROM flw_state_machine WHERE id = $1",
        flow_id
    )
    if not row:
        raise HTTPException(status_code=404, detail=f"Target flow {flow_id} not found")

    states = _unwrap_json(row["states"]) or []
    edges = _unwrap_json(row["edges"]) or []
    wf_props = _unwrap_json(row["properties"]) or {}
    wf_logging = wf_props.get("logging") if isinstance(wf_props, dict) else {}
    wf_logging = wf_logging if isinstance(wf_logging, dict) else {}
    wf_override_mode = wf_logging.get("override_mode", "component")
    wf_override_level = wf_logging.get("level", "normal")

    nodes_by_id = {n["id"]: n for n in states if isinstance(n, dict) and "id" in n}
    adj: Dict[str, list] = {nid: [] for nid in nodes_by_id}
    in_deg: Dict[str, int] = {nid: 0 for nid in nodes_by_id}

    for edge in edges:
        if not isinstance(edge, dict):
            continue
        src = edge.get("source")
        tgt = edge.get("target")
        if src in nodes_by_id and tgt in nodes_by_id:
            adj[src].append(tgt)
            in_deg[tgt] += 1

    queue = [nid for nid, deg in in_deg.items() if deg == 0]
    order = []
    while queue:
        curr = queue.pop(0)
        order.append(curr)
        for nxt in adj.get(curr, []):
            in_deg[nxt] -= 1
            if in_deg[nxt] == 0:
                queue.append(nxt)
    for nid in nodes_by_id:
        if nid not in order:
            order.append(nid)

    log_id = None
    try:
        log_id = await conn.fetchval(
            "INSERT INTO flw_execution_logs (flow_id, flow_name, status, log_level, storage_target, payload) VALUES ($1, $2, 'running', 'normal', 'database', $3::jsonb) RETURNING id",
            flow_id, row["flow_name"], json.dumps({
                "trigger_source": trigger_source, "trigger_detail": trigger_detail,
                "total_duration_ms": 0, "steps_executed": 0,
                "steps": [], "input_payload": initial_payload,
            }, default=str),
        )
    except Exception:
        log_id = None

    node_outputs: Dict[str, Any] = {}
    step_results = []
    consumed_by_loop = set()

    def _collect_inputs(target_nid: str, env_outputs: Dict[str, Any]) -> Dict[str, Any]:
        u_ids = [
            e.get("source") for e in edges
            if isinstance(e, dict) and e.get("target") == target_nid and e.get("source") in env_outputs
        ]
        if not u_ids:
            return {"payload": initial_payload}
        merged: Dict[str, Any] = {}
        recs: List[Any] = []
        for uid in u_ids:
            out = env_outputs[uid]
            if isinstance(out, dict):
                merged.update(out)
                if isinstance(out.get("records"), list):
                    recs.extend(out["records"])
                elif isinstance(out.get("data"), list):
                    recs.extend(out["data"])
                elif isinstance(out.get("payload"), dict):
                    recs.append(out["payload"])
            elif isinstance(out, list):
                recs.extend(out)
        if recs:
            merged["records"] = recs
        return merged

    def _find_loop_end(loop_nid: str) -> Optional[str]:
        for cand in order:
            nd = nodes_by_id[cand]
            dt = nd.get("data") or {}
            ct = dt.get("nodeType") or nd.get("type")
            cf = dt.get("config") or {}
            if ct == "loop_end" and (not cf.get("paired_loop_id") or cf.get("paired_loop_id") == loop_nid):
                return cand
        return None

    for nid in order:
        if nid in consumed_by_loop:
            continue
        node = nodes_by_id[nid]
        data = node.get("data") or {}
        comp_type = data.get("nodeType") or node.get("type")
        cfg = dict(data.get("config") or {})
        if wf_override_mode == "override":
            cfg["log_level"] = wf_override_level

        if comp_type == "loop":
            end_nid = _find_loop_end(nid)
            if end_nid and end_nid in order and order.index(end_nid) > order.index(nid):
                body_ids = order[order.index(nid) + 1 : order.index(end_nid)]
                consumed_by_loop.update(body_ids)
                consumed_by_loop.add(end_nid)
                base_in = _collect_inputs(nid, node_outputs)
                items = list(base_in.get("records") or [])
                loop_mode = str(cfg.get("loop_mode") or "For Each (Container)")
                max_iter = max(1, int(cfg.get("max_iterations") or 1000))
                if loop_mode == "Fixed Range":
                    st = int(cfg.get("range_start") or 0)
                    en = int(cfg.get("range_end") or 0)
                    sp = max(1, int(cfg.get("range_step") or 1))
                    items = [{"index": v} for v in range(st, en, sp)][:max_iter]
                else:
                    items = items[:max_iter]

                aggregated_records: List[Any] = []
                total_items = len(items)
                step_results.append({
                    "node_id": nid, "type": "loop", "success": True,
                    "logs": [f"Loop Start ({loop_mode}, {cfg.get('execution_mode') or 'Sequential'}): {total_items} iteration(s)"],
                })
                for idx, item in enumerate(items):
                    iter_env = dict(node_outputs)
                    iter_rec = item if isinstance(item, dict) else {"value": item}
                    iter_env[nid] = {
                        "records": [iter_rec],
                        "current_item": item,
                        "current_index": idx,
                        "iteration": idx + 1,
                        "total_iterations": total_items,
                    }
                    last_body_out: Dict[str, Any] = iter_env[nid]
                    for b_nid in body_ids:
                        b_node = nodes_by_id[b_nid]
                        b_data = b_node.get("data") or {}
                        b_type = b_data.get("nodeType") or b_node.get("type")
                        b_cfg = dict(b_data.get("config") or {})
                        if wf_override_mode == "override":
                            b_cfg["log_level"] = wf_override_level
                        b_cls = get_component(b_type)
                        if not b_cls:
                            continue
                        b_in = _collect_inputs(b_nid, iter_env)
                        b_res = await b_cls().execute(b_in, b_cfg)
                        iter_env[b_nid] = b_res.data
                        last_body_out = b_res.data
                        step_results.append({
                            "node_id": b_nid,
                            "type": b_type,
                            "iteration": f"{idx + 1}/{total_items}",
                            "success": b_res.success,
                            "error": b_res.error,
                            "logs": [f"[Iter {idx + 1}/{total_items}] {lg}" for lg in (b_res.logs or [])],
                        })
                        if not b_res.success:
                            raise RuntimeError(f"Loop iteration {idx + 1} failed at {b_nid}: {b_res.error}")
                    if isinstance(last_body_out, dict) and isinstance(last_body_out.get("records"), list):
                        aggregated_records.extend(last_body_out["records"])
                    else:
                        aggregated_records.append(iter_rec)

                node_outputs[end_nid] = {
                    "records": aggregated_records,
                    "iterations_completed": total_items,
                    "loop_completed": True,
                }
                step_results.append({
                    "node_id": end_nid, "type": "loop_end", "success": True,
                    "logs": [f"Loop End: completed {total_items} sequential iteration(s), aggregated {len(aggregated_records)} record(s)"],
                })
                continue
        node = nodes_by_id[nid]
        data = node.get("data") or {}
        comp_type = data.get("nodeType") or node.get("type")
        cfg = dict(data.get("config") or {})
        if wf_override_mode == "override":
            cfg["log_level"] = wf_override_level

        upstream_ids = [
            e.get("source") for e in edges
            if isinstance(e, dict) and e.get("target") == nid and e.get("source") in node_outputs
        ]

        if comp_type == "trigger-webhook":
            inputs = {"payload": initial_payload}
        elif upstream_ids:
            merged: Dict[str, Any] = {}
            records = []
            for uid in upstream_ids:
                out = node_outputs[uid]
                if isinstance(out, dict):
                    merged.update(out)
                    if isinstance(out.get("records"), list):
                        records.extend(out["records"])
                    elif isinstance(out.get("data"), list):
                        records.extend(out["data"])
                    elif isinstance(out.get("payload"), dict):
                        records.append(out["payload"])
                elif isinstance(out, list):
                    records.extend(out)
            if records and "records" not in merged:
                merged["records"] = records
            inputs = merged
        else:
            inputs = {"payload": initial_payload}

        comp_cls = get_component(comp_type)
        if not comp_cls:
            recs = (
                initial_payload if isinstance(initial_payload, list)
                else (initial_payload.get("records") if isinstance(initial_payload, dict) and isinstance(initial_payload.get("records"), list)
                      else ([initial_payload] if isinstance(initial_payload, dict) and initial_payload else []))
            )
            pass_out: Dict[str, Any] = {"records": recs, "items": recs, "payload": initial_payload}
            if isinstance(initial_payload, dict):
                pass_out.update(initial_payload)
            node_outputs[nid] = pass_out
            step_results.append({"node_id": nid, "type": comp_type, "passed_through": True, "records_count": len(recs)})
            continue

        comp = comp_cls()
        res = await comp.execute(inputs, cfg)
        node_outputs[nid] = res.data
        step_results.append({
            "node_id": nid,
            "type": comp_type,
            "success": res.success,
            "error": res.error,
            "logs": res.logs,
        })
        if not res.success:
            total_ms = int((time.monotonic() - _run_t0) * 1000)
            fail_payload = json.dumps({
                "trigger_source": trigger_source, "trigger_detail": trigger_detail,
                "total_duration_ms": total_ms, "steps_executed": len(step_results),
                "failed_node": nid, "error": res.error, "steps": step_results, "input_payload": initial_payload,
            }, default=str)
            try:
                if log_id is not None:
                    await conn.execute(
                        "UPDATE flw_execution_logs SET status = 'failed', payload = $1::jsonb WHERE id = $2",
                        fail_payload, log_id,
                    )
                else:
                    await conn.execute(
                        "INSERT INTO flw_execution_logs (flow_id, flow_name, status, log_level, storage_target, payload) VALUES ($1, $2, 'failed', 'normal', 'database', $3::jsonb)",
                        flow_id, row["flow_name"], fail_payload,
                    )
            except Exception:
                pass
            return {
                "success": False,
                "flow_id": flow_id,
                "flow_name": row["flow_name"],
                "failed_node": nid,
                "error": res.error,
                "steps": step_results,
            }

        if log_id is not None:
            try:
                await conn.execute(
                    "UPDATE flw_execution_logs SET payload = $1::jsonb WHERE id = $2",
                    json.dumps({
                        "trigger_source": trigger_source, "trigger_detail": trigger_detail,
                        "total_duration_ms": int((time.monotonic() - _run_t0) * 1000),
                        "steps_executed": len(step_results),
                        "steps": step_results, "input_payload": initial_payload,
                    }, default=str),
                    log_id,
                )
            except Exception:
                pass

    total_ms = int((time.monotonic() - _run_t0) * 1000)
    done_payload = json.dumps({
        "trigger_source": trigger_source, "trigger_detail": trigger_detail,
        "total_duration_ms": total_ms, "steps_executed": len(step_results),
        "steps": step_results, "input_payload": initial_payload,
    }, default=str)
    try:
        if log_id is not None:
            await conn.execute(
                "UPDATE flw_execution_logs SET status = 'completed', payload = $1::jsonb WHERE id = $2",
                done_payload, log_id,
            )
        else:
            await conn.execute(
                "INSERT INTO flw_execution_logs (flow_id, flow_name, status, log_level, storage_target, payload) VALUES ($1, $2, 'completed', 'normal', 'database', $3::jsonb)",
                flow_id, row["flow_name"], done_payload,
            )
    except Exception:
        pass
    return {
        "success": True,
        "flow_id": flow_id,
        "flow_name": row["flow_name"],
        "steps_executed": len(step_results),
        "steps": step_results,
    }

@router.api_route("/hooks/{hook_slug}", methods=["GET", "POST", "PUT"])
async def invoke_webhook_hook(hook_slug: str, request: Request):
    """Receive an incoming HTTP webhook request and execute the linked workflow."""
    endpoint_path = f"/custom-apis/hooks/{hook_slug}"
    conn = await get_connection()
    try:
        api = await conn.fetchrow("""
            SELECT api_key, name, method, params, is_active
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

        target_flow_ids = []
        if params.get("flow_id"):
            target_flow_ids.append(int(params["flow_id"]))

        all_flows = await conn.fetch("SELECT id, states FROM flw_state_machine ORDER BY id ASC")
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
async def register_webhook_api(req: WebhookRegisterRequest):
    """Create or update a Webhook API in flw_api_registry and return all populated config fields."""
    import re, secrets
    conn = await get_connection()
    try:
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

        dup_ep = await conn.fetchrow(
            "SELECT api_key, name FROM flw_api_registry WHERE endpoint = $1 AND api_key <> $2 AND is_active = true",
            endpoint, api_key
        )
        if dup_ep:
            raise HTTPException(
                status_code=409,
                detail=f"Slug '{slug}' is already in use by '{dup_ep['name']}' ({dup_ep['api_key']}). Choose a unique slug or select it from Existing Registry."
            )

        existing = await conn.fetchrow("SELECT id FROM flw_api_registry WHERE api_key = $1", api_key)
        if existing:
            await conn.execute("""
                UPDATE flw_api_registry
                SET name = $1, method = $2, endpoint = $3, description = $4,
                    api_group = 'webhooks', params = $5, response_example = $6,
                    is_active = true, updated_at = CURRENT_TIMESTAMP
                WHERE api_key = $7
            """, display_name, method, endpoint, f"Webhook trigger endpoint for {flow_name or slug}",
                 json.dumps(params_payload), response_example, api_key)
        else:
            row_ctx = await conn.fetchrow("SELECT org_id, project_id FROM flw_state_machine WHERE id = $1", flow_id) if flow_id else None
            org_id = row_ctx["org_id"] if row_ctx and row_ctx["org_id"] else await conn.fetchval("SELECT id FROM organizations ORDER BY id LIMIT 1")
            project_id = row_ctx["project_id"] if row_ctx and row_ctx["project_id"] else await conn.fetchval("SELECT id FROM projects WHERE org_id = $1 ORDER BY id LIMIT 1", org_id)
            await conn.execute("""
                INSERT INTO flw_api_registry (
                    api_key, name, method, endpoint, description,
                    api_group, params, response_example, is_active, file_path, org_id, project_id
                )
                VALUES ($1, $2, $3, $4, $5, 'webhooks', $6, $7, true, 'webhook', $8, $9)
            """, api_key, display_name, method, endpoint, f"Webhook trigger endpoint for {flow_name or slug}",
                 json.dumps(params_payload), response_example, org_id, project_id)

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


@router.post("/poll-event")
async def poll_event_source(req: EventPollRequest):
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
            target_dir = req.watch_target.strip()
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

            tbl_only = table_name.split(".")[-1]
            sch_only = table_name.split(".")[0] if "." in table_name else "public"
            col_type = await conn.fetchval(
                "SELECT data_type FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 AND column_name = $3",
                sch_only, tbl_only, cursor_col,
            )
            where_clauses = []
            params = []
            if last_cursor is not None and str(last_cursor).strip() != "":
                raw_cur = str(last_cursor).strip()
                if col_type in ("smallint", "integer", "bigint"):
                    try:
                        params.append(int(raw_cur))
                        where_clauses.append(f"{cursor_col} > $1")
                    except ValueError:
                        pass  # Ignore stale non-integer cursor (e.g. previous folder mtime)
                elif col_type in ("numeric", "decimal", "real", "double precision"):
                    try:
                        params.append(float(raw_cur))
                        where_clauses.append(f"{cursor_col} > $1")
                    except ValueError:
                        pass
                else:
                    params.append(raw_cur)
                    where_clauses.append(f"{cursor_col} > $1")
            if req.event_filter and req.event_filter.strip():
                where_clauses.append(f"({req.event_filter.strip()})")

            where_sql = ("WHERE " + " AND ".join(where_clauses)) if where_clauses else ""
            query = f"SELECT * FROM {table_name} {where_sql} ORDER BY {cursor_col} ASC LIMIT 50"
            rows = await conn.fetch(query, *params)
            for r in rows:
                rec = {k: (str(v) if not isinstance(v, (int, float, bool, type(None))) else v) for k, v in dict(r).items()}
                new_records.append(rec)
            if new_records and cursor_col in new_records[-1]:
                new_cursor = str(new_records[-1][cursor_col])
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
            if not exec_result or exec_result.get("success", True) or req.delete_on_failure:
                for rec in new_records:
                    fp = rec.get("file_path")
                    if fp and os.path.isfile(fp):
                        try:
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

async def run_event_tick_for_project(project_id, org_id=None, force: bool = False) -> dict:
    import time
    from routes.org_admin import ensure_daemon_tables
    t0 = time.monotonic()
    conn = await get_connection()
    checked = 0
    triggered = 0
    status = "completed"
    details = ""
    due_rows = []
    try:
        await ensure_daemon_tables(conn)
        cfg = await conn.fetchrow("SELECT enabled, poll_seconds, last_tick_at FROM flw_project_daemons WHERE project_id = $1 AND daemon_name = 'events'", project_id)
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
        await conn.execute("INSERT INTO flw_project_daemons (org_id, project_id, daemon_name, enabled, poll_seconds, last_tick_at) VALUES (COALESCE($1, (SELECT org_id FROM projects WHERE id = $2)), $2, 'events', TRUE, 5, CURRENT_TIMESTAMP) ON CONFLICT (project_id, daemon_name) DO UPDATE SET last_tick_at = CURRENT_TIMESTAMP", org_id, project_id)
    finally:
        await conn.close()

    for r in due_rows:
        fid = int(r["flow_id"])
        try:
            res = await poll_event_source(EventPollRequest(flow_id=fid, platform=str(r["platform"] or "Local Folder (New File)"), connector_id=str(r["connector_id"] or ""), watch_target=str(r["watch_target"]), cursor_field=str(r["cursor_field"] or "mtime"), event_filter=str(r["event_filter"] or ""), run_workflow=True, delete_after_execution=bool(r.get("delete_after_execution", False)), delete_on_failure=bool(r.get("delete_on_failure", False))))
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
            await conn2.execute("INSERT INTO flw_daemon_logs (org_id, project_id, daemon_name, status, items_checked, items_triggered, duration_ms, details) VALUES (COALESCE($1, (SELECT org_id FROM projects WHERE id = $2)), $2, 'events', $3, $4, $5, $6, $7)", org_id, project_id, status, checked, triggered, dur_ms, details)
        finally:
            await conn2.close()
    return {"status": status, "checked": checked, "triggered": triggered, "duration_ms": dur_ms, "details": details}


async def event_watcher_loop(stop_event, poll_seconds: int = 5):
    import asyncio
    while not stop_event.is_set():
        try:
            conn = await get_connection()
            try:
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
