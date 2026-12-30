"""
Unified Templates Management Routes
Uses flw_state_templates table for both system and user templates
"""
from typing import Optional, Any, List
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from core.auth import ProjectContext, require_permission
from core.database import get_connection
from core.tenancy import VISIBLE_TEMPLATES
import json

router = APIRouter()


async def _own_template(conn, ctx: ProjectContext, template_id: int):
    """The project's own template; 403 for one shipped with LoadAI, 404 for anything else."""
    row = await conn.fetchrow(
        f"SELECT is_system, project_id FROM flw_state_templates WHERE {VISIBLE_TEMPLATES} AND id = $3",
        ctx.org_id, ctx.project_id, template_id,
    )
    if not row:
        raise HTTPException(status_code=404, detail="Template not found")
    if row["project_id"] != ctx.project_id:
        raise HTTPException(status_code=403, detail="This template is built in and shared by all projects. Create your own copy to change it.")
    return row


class TemplateCreate(BaseModel):
    name: str
    description: Optional[str] = None
    template_type: str = "api_based"  # api_based, value_based, function_based
    config: Optional[Any] = {}
    output_variable: Optional[str] = None
    output_mappings: Optional[List[Any]] = []
    is_active: bool = True


class TemplateUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    template_type: Optional[str] = None
    config: Optional[Any] = None
    output_variable: Optional[str] = None
    output_mappings: Optional[List[Any]] = None
    is_active: Optional[bool] = None


@router.get("")
async def get_templates(include_system: bool = False, ctx: ProjectContext = Depends(require_permission("flows:read"))):
    """Get all templates. By default only returns user templates."""
    conn = await get_connection()
    try:
        if include_system:
            # Return all templates
            rows = await conn.fetch(f"""
                SELECT id, state_type, name, name_he, description, description_he,
                       icon, color, category, template_type, config, 
                       output_variable, output_mappings, is_active, is_system
                FROM flw_state_templates
                WHERE {VISIBLE_TEMPLATES}
                ORDER BY is_system DESC, template_type, name
            """, ctx.org_id, ctx.project_id)
        else:
            # Return only user templates (non-system)
            rows = await conn.fetch(f"""
                SELECT id, state_type, name, name_he, description, description_he,
                       icon, color, category, template_type, config, 
                       output_variable, output_mappings, is_active, is_system
                FROM flw_state_templates
                WHERE {VISIBLE_TEMPLATES} AND is_system = false
                ORDER BY template_type, name
            """, ctx.org_id, ctx.project_id)
        
        templates = []
        for row in rows:
            template = dict(row)
            # Parse JSON fields
            for field in ['config', 'output_mappings']:
                if template.get(field) and isinstance(template[field], str):
                    try:
                        template[field] = json.loads(template[field])
                    except:
                        template[field] = {} if field == 'config' else []
            # Use name_he as name for Hebrew display
            if template.get('name_he'):
                template['display_name'] = template['name_he']
            else:
                template['display_name'] = template['name']
            # Map template_type to type for backwards compatibility
            template['type'] = template.get('template_type', 'system')
            templates.append(template)
        
        return {"templates": templates}
    finally:
        await conn.close()


@router.get("/system")
async def get_system_templates(ctx: ProjectContext = Depends(require_permission("flows:read"))):
    """Get only system templates (for flow editor sidebar)"""
    conn = await get_connection()
    try:
        rows = await conn.fetch(f"""
            SELECT id, state_type, name, name_he, description, description_he,
                   icon, color, category, default_config, is_active
            FROM flw_state_templates
            WHERE {VISIBLE_TEMPLATES} AND is_system = true AND is_active = true
            ORDER BY category, sort_order, name
        """, ctx.org_id, ctx.project_id)
        
        templates = []
        for row in rows:
            template = dict(row)
            if template.get('default_config') and isinstance(template['default_config'], str):
                try:
                    template['default_config'] = json.loads(template['default_config'])
                except:
                    template['default_config'] = {}
            template['type'] = template['state_type']
            template['label'] = template.get('name_he') or template['name']
            templates.append(template)
        
        return {"templates": templates}
    finally:
        await conn.close()


@router.get("/{template_id}")
async def get_template(template_id: int, ctx: ProjectContext = Depends(require_permission("flows:read"))):
    """Get a single template by ID"""
    conn = await get_connection()
    try:
        row = await conn.fetchrow(f"""
            SELECT id, state_type, name, name_he, description, description_he,
                   icon, color, category, template_type, config, 
                   output_variable, output_mappings, is_active, is_system,
                   created_at, updated_at
            FROM flw_state_templates
            WHERE {VISIBLE_TEMPLATES} AND id = $3
        """, ctx.org_id, ctx.project_id, template_id)
        
        if not row:
            raise HTTPException(status_code=404, detail="Template not found")
        
        template = dict(row)
        for field in ['config', 'output_mappings']:
            if template.get(field) and isinstance(template[field], str):
                try:
                    template[field] = json.loads(template[field])
                except:
                    template[field] = {} if field == 'config' else []
        template['type'] = template.get('template_type', 'system')
        
        return template
    finally:
        await conn.close()


@router.post("")
async def create_template(template: TemplateCreate, ctx: ProjectContext = Depends(require_permission("flows:write"))):
    """Create a new user template"""
    conn = await get_connection()
    try:
        # Generate unique state_type
        import time
        state_type = f"user_{template.template_type}_{int(time.time())}"
        
        result = await conn.fetchrow("""
            INSERT INTO flw_state_templates 
            (state_type, name, name_he, description, description_he, 
             template_type, config, output_variable, output_mappings, 
             is_active, is_system, category, org_id, project_id)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
            RETURNING id
        """,
            state_type,
            template.name,
            template.name,
            template.description or '',
            template.description or '',
            template.template_type,
            json.dumps(template.config) if template.config else '{}',
            template.output_variable or '',
            json.dumps(template.output_mappings) if template.output_mappings else '[]',
            template.is_active,
            False,  # is_system = False for user templates
            'user',
            ctx.org_id, ctx.project_id
        )
        return {"id": result["id"], "name": template.name}
    finally:
        await conn.close()


@router.put("/{template_id}")
async def update_template(template_id: int, template: TemplateUpdate, ctx: ProjectContext = Depends(require_permission("flows:write"))):
    """Update a template"""
    conn = await get_connection()
    try:
        # Check if it's a system template
        existing = await _own_template(conn, ctx, template_id)
        
        updates = []
        params = []
        param_idx = 1
        
        if template.name is not None:
            updates.append(f"name = ${param_idx}")
            params.append(template.name)
            param_idx += 1
            updates.append(f"name_he = ${param_idx}")
            params.append(template.name)
            param_idx += 1
        
        if template.description is not None:
            updates.append(f"description = ${param_idx}")
            params.append(template.description)
            param_idx += 1
            updates.append(f"description_he = ${param_idx}")
            params.append(template.description)
            param_idx += 1
        
        if template.template_type is not None:
            updates.append(f"template_type = ${param_idx}")
            params.append(template.template_type)
            param_idx += 1
        
        if template.config is not None:
            updates.append(f"config = ${param_idx}")
            params.append(json.dumps(template.config))
            param_idx += 1
        
        if template.output_variable is not None:
            updates.append(f"output_variable = ${param_idx}")
            params.append(template.output_variable)
            param_idx += 1
        
        if template.output_mappings is not None:
            updates.append(f"output_mappings = ${param_idx}")
            params.append(json.dumps(template.output_mappings))
            param_idx += 1
        
        if template.is_active is not None:
            updates.append(f"is_active = ${param_idx}")
            params.append(template.is_active)
            param_idx += 1
        
        if not updates:
            return {"updated": False}
        
        updates.append("updated_at = CURRENT_TIMESTAMP")
        params.append(template_id)
        
        query = f"""
            UPDATE flw_state_templates
            SET {', '.join(updates)}
            WHERE id = ${param_idx}
            RETURNING id
        """
        
        result = await conn.fetchrow(query, *params)
        if not result:
            raise HTTPException(status_code=404, detail="Template not found")
        
        return {"updated": True, "id": result["id"]}
    finally:
        await conn.close()


@router.delete("/{template_id}")
async def delete_template(template_id: int, ctx: ProjectContext = Depends(require_permission("flows:write"))):
    """Delete a user template. System templates cannot be deleted."""
    conn = await get_connection()
    try:
        # Check if it's a system template
        existing = await _own_template(conn, ctx, template_id)
        
        if existing['is_system']:
            raise HTTPException(status_code=403, detail="Cannot delete system templates")
        
        result = await conn.fetchrow(
            "DELETE FROM flw_state_templates WHERE id = $1 RETURNING id",
            template_id
        )
        if not result:
            raise HTTPException(status_code=404, detail="Template not found")
        return {"deleted": True}
    finally:
        await conn.close()
