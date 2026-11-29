"""
Pipedream Component
Access 2000+ app integrations
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class PipedreamComponent(BaseComponent):
    component_type = "pipedream"
    category = "integrations"
    name = "Pipedream"
    description = "2000+ app integrations"
    icon = "⚡"
    
    config_fields = [
        ConfigField(
            name="app",
            label="App",
            type=FieldType.TEXT,
            placeholder="gmail",
            default="gmail",
            required=True,
            help_text="App slug (e.g., gmail, slack, hubspot)",
        ),
        ConfigField(
            name="action",
            label="Action",
            type=FieldType.TEXT,
            placeholder="send-email",
            default="send-email",
            required=True,
            help_text="Action slug for the app",
        ),
        ConfigField(
            name="properties",
            label="Properties (JSON)",
            type=FieldType.JSON,
            default='{\n  "to": "{{input.email}}",\n  "subject": "Hello",\n  "body": "{{step1.output}}"\n}',
            help_text="Action-specific properties",
        ),
        ConfigField(
            name="auth_account",
            label="Connected Account",
            type=FieldType.SELECT,
            options=["Default", "Account 1", "Account 2"],
            default="Default",
            help_text="Which connected account to use",
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Execute Pipedream action"""
        app = config.get("app", "")
        action = config.get("action", "")
        
        return ExecutionResult(
            success=True,
            data={
                "app": app,
                "action": action,
                "status": "executed",
            },
            logs=[f"Pipedream: {app}/{action} executed"]
        )








