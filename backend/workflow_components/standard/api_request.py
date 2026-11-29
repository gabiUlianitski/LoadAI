"""
API Request Component
Make HTTP requests to internal system APIs or external endpoints
"""
from typing import Any, Dict
import httpx
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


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
            required=True,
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
            async with httpx.AsyncClient(timeout=10) as client:
                response = await client.get(f"http://localhost:8000/custom-apis/{api_key}")
                if response.status_code != 200:
                    return ExecutionResult(
                        success=False,
                        error=f"API {api_key} not found",
                        logs=[f"Error: API {api_key} not found in registry"]
                    )
                api_info = response.json()
        except Exception as e:
            return ExecutionResult(
                success=False,
                error=f"Failed to fetch API info: {e}",
                logs=[f"Error fetching API info: {e}"]
            )
        
        # Build URL with params
        endpoint = api_info.get("endpoint", "")
        method = api_info.get("method", "GET")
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
        
        # Execute request
        try:
            async with httpx.AsyncClient(timeout=30) as client:
                response = await client.request(
                    method=method,
                    url=url,
                    json=request_body if request_body else None,
                )
                
                content_type = response.headers.get("content-type", "")
                if "application/json" in content_type:
                    data = response.json()
                else:
                    data = response.text
                
                return ExecutionResult(
                    success=response.is_success,
                    data={
                        output_variable: data,
                        "status_code": response.status_code,
                        "api_key": api_key,
                    },
                    logs=[f"Internal API {api_key}: {method} {url} -> {response.status_code}"]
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
        
        url = config.get("url", "")
        method = config.get("method", "GET")
        timeout = config.get("timeout", 30)
        
        # Parse headers
        headers = {}
        try:
            headers = json.loads(config.get("headers", "{}"))
        except:
            pass
        
        # Add auth header
        auth_type = config.get("auth_type", "None")
        if auth_type == "Bearer Token":
            headers["Authorization"] = f"Bearer {config.get('auth_token', '')}"
        elif auth_type == "API Key":
            headers[config.get("auth_header", "X-API-Key")] = config.get("auth_token", "")
        
        # Parse body
        body = None
        if method in ["POST", "PUT", "PATCH"]:
            try:
                body = json.loads(config.get("external_body", "{}"))
            except:
                body = config.get("external_body")
        
        # Make request
        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                response = await client.request(
                    method=method,
                    url=url,
                    headers=headers,
                    json=body if isinstance(body, dict) else None,
                    content=body if not isinstance(body, dict) else None,
                    follow_redirects=config.get("follow_redirects", True),
                )
                
                # Parse response
                content_type = response.headers.get("content-type", "")
                if "application/json" in content_type:
                    data = response.json()
                else:
                    data = response.text
                
                return ExecutionResult(
                    success=response.is_success,
                    data={
                        "status_code": response.status_code,
                        "headers": dict(response.headers),
                        "data": data,
                    },
                    logs=[f"External API: {method} {url} -> {response.status_code}"]
                )
        except Exception as e:
            return ExecutionResult(
                success=False,
                error=str(e),
                logs=[f"External API request failed: {e}"]
            )
