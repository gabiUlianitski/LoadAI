"""
API Request Component
Make HTTP requests to internal system APIs or external endpoints
"""
from typing import Any, Dict
import httpx
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


def _normalize_api_records(data: Any) -> list[dict[str, Any]]:
    if isinstance(data, list):
        return [r if isinstance(r, dict) else {"value": r} for r in data]
    if isinstance(data, dict):
        for key in ("records", "rows", "items", "results", "data"):
            val = data.get(key)
            if isinstance(val, list):
                return [r if isinstance(r, dict) else {"value": r} for r in val]
        return [data]
    if data is not None and str(data).strip():
        return [{"value": data}]
    return []


@register_component
class ApiRequestComponent(BaseComponent):
    component_type = "api-request"
    category = "standard"
    name = "API Request"
    description = "Internal System APIs or External HTTP requests"
    icon = "🌐"
    
    config_tabs = [
        {"id": "mode", "label": "Mode"},
        {"id": "basic", "label": "Basic"},
        {"id": "auth", "label": "Auth"},
        {"id": "advanced", "label": "Advanced"},
    ]
    
    config_fields = [
        # Mode tab - API type selection
        ConfigField(
            name="api_mode",
            label="API Mode",
            type=FieldType.SELECT,
            options=["Internal API", "External API"],
            default="Internal API",
            help_text="Internal = System APIs, External = Custom HTTP requests",
            tab="mode",
        ),
        # Internal API fields
        ConfigField(
            name="internal_api_key",
            label="Select API",
            type=FieldType.SELECT,
            options=[],  # Populated dynamically from /custom-apis
            help_text="Choose from registered system APIs",
            tab="mode",
        ),
        ConfigField(
            name="output_variable",
            label="Output Variable",
            type=FieldType.TEXT,
            placeholder="api_result",
            default="result",
            help_text="Variable name to store API response",
            tab="mode",
        ),
        # Basic tab (External mode)
        ConfigField(
            name="url",
            label="URL",
            type=FieldType.TEXT,
            placeholder="https://api.example.com/data",
            required=False,
            tab="basic",
        ),
        ConfigField(
            name="method",
            label="Method",
            type=FieldType.SELECT,
            options=["GET", "POST", "PUT", "PATCH", "DELETE"],
            default="GET",
            tab="basic",
        ),
        ConfigField(
            name="headers",
            label="Headers (JSON)",
            type=FieldType.JSON,
            default='{\n  "Content-Type": "application/json"\n}',
            tab="basic",
        ),
        ConfigField(
            name="body",
            label="Body (JSON)",
            type=FieldType.JSON,
            placeholder='{\n  "key": "{{input.value}}"\n}',
            help_text="Request body for POST/PUT/PATCH",
            tab="basic",
        ),
        # Auth tab
        ConfigField(
            name="auth_type",
            label="Auth Type",
            type=FieldType.SELECT,
            options=["None", "Bearer Token", "API Key", "Basic Auth"],
            default="None",
            tab="auth",
        ),
        ConfigField(
            name="auth_token",
            label="Token/Key",
            type=FieldType.PASSWORD,
            placeholder="Your API key or token",
            tab="auth",
        ),
        ConfigField(
            name="auth_header",
            label="Auth Header Name",
            type=FieldType.TEXT,
            placeholder="X-API-Key",
            default="Authorization",
            tab="auth",
        ),
        # Advanced tab
        ConfigField(
            name="timeout",
            label="Timeout (seconds)",
            type=FieldType.NUMBER,
            default=30,
            tab="advanced",
        ),
        ConfigField(
            name="retries",
            label="Retries",
            type=FieldType.NUMBER,
            default=3,
            tab="advanced",
        ),
        ConfigField(
            name="follow_redirects",
            label="Follow Redirects",
            type=FieldType.BOOLEAN,
            default=True,
            tab="advanced",
        ),
    ]
    
    def validate_config(self, config: Dict[str, Any]) -> tuple[bool, str | None]:
        mode = str(config.get("api_mode") or "Internal API")
        if mode == "Internal API":
            if not str(config.get("internal_api_key") or "").strip():
                return False, "Select an Internal API first"
            return True, None
        if not str(config.get("url") or "").strip():
            return False, "Field 'URL' is required for External API"
        return True, None

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Execute HTTP request - either Internal or External API"""
        import json
        
        api_mode = config.get("api_mode", "Internal API")
        
        if api_mode == "Internal API":
            return await self._execute_internal_api(inputs, config)
        else:
            return await self._execute_external_api(inputs, config)
    
    async def _execute_internal_api(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Execute internal system API"""
        import json
        
        api_key = config.get("internal_api_key", "")
        output_variable = config.get("output_variable", "result")
        params = config.get("params", {})
        body = config.get("body", "{}")
        
        if not api_key:
            return ExecutionResult(
                success=False,
                error="No API selected",
                logs=["Error: No internal API key specified"]
            )
        
        # Fetch API details from registry
        try:
            # Read directly: server runs have no user login to call the registry route with.
            from core.database import get_connection
            from core.tenancy import OWN_FIRST, VISIBLE_APIS, resolve_tenant
            conn = await get_connection()
            try:
                api_info = await conn.fetchrow(
                    f"SELECT endpoint, method FROM flw_api_registry WHERE {VISIBLE_APIS} AND api_key = $3 ORDER BY {OWN_FIRST} LIMIT 1",
                    *resolve_tenant(), api_key,
                )
            finally:
                await conn.close()
            if not api_info:
                return ExecutionResult(
                    success=False,
                    error=f"API {api_key} not found",
                    logs=[f"Error: API {api_key} not found in registry"]
                )
        except Exception as e:
            return ExecutionResult(
                success=False,
                error=f"Failed to fetch API info: {e}",
                logs=[f"Error fetching API info: {e}"]
            )
        
        # Build URL with params
        endpoint = str(api_info["endpoint"] or "")
        method = str(api_info["method"] or "GET").upper()
        # The user's login is sent with this request, so the address must stay on this server.
        if not endpoint.startswith("/"):
            return ExecutionResult(success=False, error=f"API {api_key}: an internal endpoint must start with '/'. Use External API for other addresses.")
        base_url = "http://localhost:8000"
        
        # Replace path parameters
        for key, value in params.items():
            placeholder = "{" + key + "}"
            if placeholder in endpoint:
                endpoint = endpoint.replace(placeholder, str(value))
        
        url = f"{base_url}{endpoint}"
        
        # Prepare body for POST/PUT
        request_body = None
        if method in ["POST", "PUT", "PATCH"]:
            try:
                if isinstance(body, str):
                    request_body = json.loads(body) if body else {}
                else:
                    request_body = body
            except:
                request_body = {}
        
        internal_headers: Dict[str, str] = {}
        if isinstance(inputs.get("_auth_headers"), dict):
            internal_headers.update({str(k): str(v) for k, v in inputs["_auth_headers"].items() if v})
        if inputs.get("_org_id") and "X-Org-Id" not in internal_headers:
            internal_headers["X-Org-Id"] = str(inputs["_org_id"])
        if inputs.get("_project_id") and "X-Project-Id" not in internal_headers:
            internal_headers["X-Project-Id"] = str(inputs["_project_id"])
        # Execute request
        try:
            async with httpx.AsyncClient(timeout=30) as client:
                response = await client.request(
                    method=method,
                    url=url,
                    headers=internal_headers,
                    json=request_body if request_body else None,
                )
                
                content_type = response.headers.get("content-type", "")
                if "application/json" in content_type:
                    data = response.json()
                else:
                    data = response.text

                if not response.is_success:
                    hint = ""
                    if response.status_code == 401 and "Authorization" not in internal_headers:
                        hint = " This API needs a signed-in user, and scheduled or server runs do not have one."
                    return ExecutionResult(
                        success=False,
                        error=f"Internal API {api_key} returned HTTP {response.status_code}: {str(data)[:240]}{hint}",
                        logs=[f"Internal API {api_key}: {method} {url} -> {response.status_code}"],
                    )

                records = []
                if isinstance(data, list):
                    records = [r if isinstance(r, dict) else {"value": r} for r in data]
                elif isinstance(data, dict):
                    for k in ("records", "items", "components", "apis", "models", "connectors", "results", "data"):
                        if isinstance(data.get(k), list):
                            records = [r if isinstance(r, dict) else {"value": r} for r in data[k]]
                            break
                    if not records:
                        for v in data.values():
                            if isinstance(v, list) and len(v) > 0 and isinstance(v[0], dict):
                                records = v
                                break
                    if not records:
                        records = [data]

                keep_cols = [c for c in (config.get("selected_fields") or config.get("output_fields") or []) if isinstance(c, str) and c.strip()]
                if keep_cols and records:
                    records = [{k: v for k, v in r.items() if k in keep_cols} for r in records]

                return ExecutionResult(
                    success=response.is_success,
                    data={
                        "records": records,
                        "records_count": len(records),
                        output_variable: data,
                        "status_code": response.status_code,
                        "api_key": api_key,
                    },
                    logs=[f"Internal API {api_key}: {method} {url} -> {response.status_code} ({len(records)} record(s))"]
                )
        except Exception as e:
            return ExecutionResult(
                success=False,
                error=str(e),
                logs=[f"Internal API request failed: {e}"]
            )
    
    async def _execute_external_api(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Execute external HTTP API request"""
        import json

        url = str(config.get("url") or "").strip()
        if not url:
            return ExecutionResult(success=False, error="External API URL is empty")
        method = str(config.get("method") or "GET").upper()
        timeout = config.get("timeout", 30)

        headers: Dict[str, str] = {
            "Accept": "application/json",
            "User-Agent": "LoadAI-Workflow/1.0",
        }
        raw_headers = config.get("headers")
        if isinstance(raw_headers, dict):
            headers.update({str(k): str(v) for k, v in raw_headers.items()})
        elif isinstance(raw_headers, str) and raw_headers.strip():
            try:
                parsed_h = json.loads(raw_headers)
                if isinstance(parsed_h, dict):
                    headers.update({str(k): str(v) for k, v in parsed_h.items()})
            except Exception:
                pass

        auth_type = config.get("auth_type", "None")
        if auth_type == "Bearer Token" and config.get("auth_token"):
            headers["Authorization"] = f"Bearer {config.get('auth_token', '')}"
        elif auth_type == "API Key" and config.get("auth_token"):
            headers[config.get("auth_header", "X-API-Key")] = config.get("auth_token", "")

        body = None
        raw_body = config.get("body") if config.get("body") not in (None, "") else config.get("external_body")
        if method in ["POST", "PUT", "PATCH"] and raw_body not in (None, ""):
            if isinstance(raw_body, (dict, list)):
                body = raw_body
            else:
                try:
                    body = json.loads(str(raw_body))
                except Exception:
                    body = str(raw_body)

        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                response = await client.request(
                    method=method,
                    url=url,
                    headers=headers,
                    json=body if isinstance(body, (dict, list)) else None,
                    content=body if body is not None and not isinstance(body, (dict, list)) else None,
                    follow_redirects=config.get("follow_redirects", True),
                )

                content_type = response.headers.get("content-type", "")
                if "application/json" in content_type:
                    data = response.json()
                else:
                    try:
                        data = json.loads(response.text)
                    except Exception:
                        data = response.text

                if not response.is_success:
                    return ExecutionResult(
                        success=False,
                        error=f"HTTP {response.status_code}: {str(data)[:240]}",
                        logs=[f"External API failed: {method} {url} -> {response.status_code}"],
                    )

                records = _normalize_api_records(data)
                out_var = str(config.get("external_output_variable") or "ExternalApiResult")
                return ExecutionResult(
                    success=True,
                    data={
                        "records": records,
                        "records_read": len(records),
                        out_var: data,
                        "status_code": response.status_code,
                        "data": data,
                        "sample": records[:3],
                    },
                    logs=[f"External API: {method} {url} -> {response.status_code} ({len(records)} records)"],
                )
        except Exception as e:
            return ExecutionResult(
                success=False,
                error=str(e),
                logs=[f"External API request failed: {e}"],
            )
