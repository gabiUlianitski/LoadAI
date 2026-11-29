"""
Gmail Component
Send emails via Gmail
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class GmailComponent(BaseComponent):
    component_type = "gmail"
    category = "integrations"
    name = "Gmail"
    description = "Send emails"
    icon = "📧"
    
    config_fields = [
        ConfigField(
            name="action",
            label="Action",
            type=FieldType.SELECT,
            options=["Send Email", "Create Draft", "Search Emails", "Get Email"],
            default="Send Email",
        ),
        ConfigField(
            name="to",
            label="To",
            type=FieldType.TEXT,
            placeholder="user@example.com",
            help_text="Comma-separated for multiple recipients",
        ),
        ConfigField(
            name="cc",
            label="CC",
            type=FieldType.TEXT,
            placeholder="cc@example.com",
        ),
        ConfigField(
            name="subject",
            label="Subject",
            type=FieldType.TEXT,
            placeholder="Workflow Result: {{step1.title}}",
        ),
        ConfigField(
            name="body",
            label="Body",
            type=FieldType.TEXTAREA,
            placeholder="{{step1.output.summary}}",
        ),
        ConfigField(
            name="body_type",
            label="Body Type",
            type=FieldType.SELECT,
            options=["Plain Text", "HTML"],
            default="Plain Text",
        ),
        ConfigField(
            name="search_query",
            label="Search Query",
            type=FieldType.TEXT,
            placeholder="from:user@example.com is:unread",
            help_text="For Search Emails action",
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Execute Gmail action"""
        action = config.get("action", "Send Email")
        
        # For now, placeholder implementation
        return ExecutionResult(
            success=True,
            data={
                "action": action,
                "to": config.get("to", ""),
                "subject": config.get("subject", ""),
            },
            logs=[f"Gmail action '{action}' executed"]
        )








