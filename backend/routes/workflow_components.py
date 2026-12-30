from fastapi import Depends
from core.auth import ProjectContext
from core.auth import require_permission
"""
Workflow Components API Routes
API endpoints for workflow component management
"""
from fastapi import APIRouter, HTTPException, Request
from core.tenancy import tenant_scope
from routes.variables import fetch_global_variables_map
from pydantic import BaseModel
from typing import Any, Dict, List, Optional
import json

router = APIRouter()

# Import component registry
from workflow_components import get_all_components, get_component, get_components_by_category


class ComponentExecuteRequest(BaseModel):
    component_type: str
    inputs: Dict[str, Any] = {}
    config: Dict[str, Any] = {}


class ComponentExecuteResponse(BaseModel):
    success: bool
    data: Any = None
    error: Optional[str] = None
    logs: List[str] = []


@router.get("/")
async def list_all_components():
    """Get all registered workflow components"""
    components = get_all_components()
    
    result = {}
    for comp_type, comp_class in components.items():
        category = comp_class.category
        if category not in result:
            result[category] = []
        
        result[category].append({
            "type": comp_class.component_type,
            "name": comp_class.name,
            "description": comp_class.description,
            "icon": comp_class.icon,
            "category": category,
        })
    
    return result


@router.get("/list")
async def list_components_flat():
    """Get all components as a flat list"""
    components = get_all_components()
    
    return [
        {
            "type": comp_class.component_type,
            "name": comp_class.name,
            "description": comp_class.description,
            "icon": comp_class.icon,
            "category": comp_class.category,
        }
        for comp_class in components.values()
    ]


@router.get("/category/{category}")
async def get_category_components(category: str):
    """Get components by category"""
    components = get_components_by_category(category)
    
    if not components:
        return []
    
    return [
        {
            "type": comp_class.component_type,
            "name": comp_class.name,
            "description": comp_class.description,
            "icon": comp_class.icon,
        }
        for comp_class in components.values()
    ]


@router.get("/{component_type}/schema")
async def get_component_schema(component_type: str):
    """Get component configuration schema"""
    comp_class = get_component(component_type)
    
    if not comp_class:
        raise HTTPException(status_code=404, detail=f"Component '{component_type}' not found")
    
    # Instantiate to get schema
    comp = comp_class()
    return comp.get_schema()


@router.get("/{component_type}/defaults")
async def get_component_defaults(component_type: str):
    """Get component default configuration"""
    comp_class = get_component(component_type)
    
    if not comp_class:
        raise HTTPException(status_code=404, detail=f"Component '{component_type}' not found")
    
    comp = comp_class()
    return comp.get_default_config()


@router.post("/{component_type}/execute")
async def execute_component(
    component_type: str,
    http_request: Request,
    ctx: ProjectContext = Depends(require_permission("flows:run")),
):
    import asyncio
    raw_body = await http_request.body()
    def _parse_req(b: bytes) -> dict:
        if not b:
            return {}
        try:
            import orjson  # type: ignore
            return orjson.loads(b)
        except Exception:
            return json.loads(b.decode("utf-8"))
    parsed_body = await asyncio.to_thread(_parse_req, raw_body)
    request = ComponentExecuteRequest(
        component_type=str(parsed_body.get("component_type") or component_type),
        inputs=parsed_body.get("inputs") if isinstance(parsed_body.get("inputs"), dict) else {},
        config=parsed_body.get("config") if isinstance(parsed_body.get("config"), dict) else {},
    )
    """Execute a component with given inputs and config"""
    comp_class = get_component(component_type)
    
    if not comp_class:
        raise HTTPException(status_code=404, detail=f"Component '{component_type}' not found")
    
    comp = comp_class()
    
    # Validate config
    is_valid, error_msg = comp.validate_config(request.config)
    if not is_valid:
        return ComponentExecuteResponse(
            success=False,
            error=f"Configuration error: {error_msg}",
            logs=[error_msg]
        )
    
    try:
        global_map = await fetch_global_variables_map(ctx.org_id, ctx.project_id)
    except Exception:
        global_map = {}
    exec_inputs = dict(request.inputs or {})
    exec_inputs["_org_id"] = ctx.org_id
    exec_inputs["_project_id"] = ctx.project_id
    fwd_headers = {}
    if http_request.headers.get("authorization"):
        fwd_headers["Authorization"] = http_request.headers["authorization"]
    if ctx.org_id:
        fwd_headers["X-Org-Id"] = str(ctx.org_id)
    if ctx.project_id:
        fwd_headers["X-Project-Id"] = str(ctx.project_id)
    exec_inputs["_auth_headers"] = fwd_headers
    wf_vars = exec_inputs.get("_flow_variables") if isinstance(exec_inputs.get("_flow_variables"), dict) else {}
    in_globals = exec_inputs.get("_global_variables") if isinstance(exec_inputs.get("_global_variables"), dict) else {}
    merged_globals = {**global_map, **in_globals}
    exec_inputs["_global_variables"] = merged_globals
    exec_inputs["_flow_variables"] = {**merged_globals, **wf_vars}

    # Execute component
    try:
        with tenant_scope(ctx.org_id, ctx.project_id):
            result = await comp.execute(exec_inputs, request.config)
        return ComponentExecuteResponse(
            success=result.success,
            data=result.data,
            error=result.error,
            logs=result.logs
        )
    except Exception as e:
        return ComponentExecuteResponse(
            success=False,
            error=str(e),
            logs=[f"Execution error: {e}"]
        )


@router.post("/{component_type}/validate")
async def validate_component_config(component_type: str, config: Dict[str, Any]):
    """Validate component configuration"""
    comp_class = get_component(component_type)
    
    if not comp_class:
        raise HTTPException(status_code=404, detail=f"Component '{component_type}' not found")
    
    comp = comp_class()
    is_valid, error_msg = comp.validate_config(config)
    
    return {
        "valid": is_valid,
        "error": error_msg if not is_valid else None,
    }








