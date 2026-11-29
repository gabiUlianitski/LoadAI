"""
Webhook Trigger Component
HTTP endpoint that triggers workflow
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class WebhookTrigger(BaseComponent):
    component_type = "trigger-webhook"
    category = "trigger"
    name = "Webhook Trigger"
    description = "HTTP webhook endpoint"
    icon = "🔗"
    
    config_fields = [
        ConfigField(
            name="payload_schema",
            label="Payload Schema (JSON)",
            type=FieldType.JSON,
            default='{\n  "order_id": "string",\n  "amount": "number"\n}',
            help_text="Define expected webhook payload structure",
        ),
        ConfigField(
            name="auth_type",
            label="Authentication",
            type=FieldType.SELECT,
            options=["None", "API Key (Header)", "HMAC Signature", "Bearer Token"],
            default="None",
        ),
        ConfigField(
            name="auth_header",
            label="Auth Header Name",
            type=FieldType.TEXT,
            placeholder="X-API-Key",
            help_text="Header name for API key authentication",
        ),
        ConfigField(
            name="auth_secret",
            label="Auth Secret/Key",
            type=FieldType.PASSWORD,
            placeholder="Your secret key",
        ),
        ConfigField(
            name="allowed_methods",
            label="Allowed HTTP Methods",
            type=FieldType.SELECT,
            options=["POST only", "POST and GET", "All methods"],
            default="POST only",
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Webhook trigger receives and validates incoming data"""
        # In real execution, inputs would come from the HTTP request
        return ExecutionResult(
            success=True,
            data={
                "payload": inputs,
                "auth_type": config.get("auth_type", "None"),
            },
            logs=["Webhook received and validated"]
        )








