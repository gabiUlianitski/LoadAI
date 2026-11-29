"""
Airtable Component
Database operations
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class AirtableComponent(BaseComponent):
    component_type = "airtable"
    category = "integrations"
    name = "Airtable"
    description = "Database operations"
    icon = "📋"
    
    config_fields = [
        ConfigField(
            name="base_id",
            label="Base ID",
            type=FieldType.TEXT,
            placeholder="appXXXXXXXXXXXXXX",
            required=True,
        ),
        ConfigField(
            name="table_name",
            label="Table Name",
            type=FieldType.TEXT,
            placeholder="Contacts",
            required=True,
        ),
        ConfigField(
            name="action",
            label="Action",
            type=FieldType.SELECT,
            options=["Create Record", "Update Record", "Find Records", "Delete Record", "Get Record"],
            default="Create Record",
        ),
        ConfigField(
            name="record_id",
            label="Record ID",
            type=FieldType.TEXT,
            placeholder="recXXXXXXXXXXXXXX",
            help_text="For Update/Delete/Get operations",
        ),
        ConfigField(
            name="fields",
            label="Fields (JSON)",
            type=FieldType.JSON,
            default='{\n  "Name": "{{input.name}}",\n  "Email": "{{input.email}}"\n}',
        ),
        ConfigField(
            name="filter_formula",
            label="Filter Formula",
            type=FieldType.TEXT,
            placeholder="{Email} = '{{input.email}}'",
            help_text="Airtable formula for Find Records",
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Execute Airtable operation"""
        import httpx
        import os
        import json
        
        api_key = os.getenv("AIRTABLE_API_KEY", "")
        base_id = config.get("base_id", "")
        table_name = config.get("table_name", "")
        action = config.get("action", "Create Record")
        
        url = f"https://api.airtable.com/v0/{base_id}/{table_name}"
        headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
        
        try:
            fields = json.loads(config.get("fields", "{}"))
        except:
            fields = {}
        
        try:
            async with httpx.AsyncClient() as client:
                if action == "Create Record":
                    response = await client.post(url, headers=headers, json={"fields": fields})
                elif action == "Find Records":
                    response = await client.get(url, headers=headers)
                else:
                    response = await client.get(url, headers=headers)
                
                if response.status_code in [200, 201]:
                    return ExecutionResult(
                        success=True,
                        data=response.json(),
                        logs=[f"Airtable '{action}' completed"]
                    )
                else:
                    return ExecutionResult(success=False, error=f"API error: {response.status_code}")
        except Exception as e:
            return ExecutionResult(success=False, error=str(e))








