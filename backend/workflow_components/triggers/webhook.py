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
    icon = "\U0001f517"

    config_fields = [
        ConfigField(
            name="api_slug",
            label="API Endpoint Slug",
            type=FieldType.TEXT,
            placeholder="e.g. ingest-orders (auto-generated if empty)",
            help_text="Custom path suffix under /custom-apis/hooks/<slug>",
        ),
        ConfigField(
            name="webhook_url",
            label="Webhook Endpoint URL",
            type=FieldType.TEXT,
            placeholder="Click Create / Update API above to generate URL",
            help_text="Send HTTP requests to this URL to trigger the workflow",
        ),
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
        payload = inputs.get("payload", inputs) if isinstance(inputs, dict) else inputs
        records = payload if isinstance(payload, list) else ([payload] if isinstance(payload, dict) and payload else [])
        return ExecutionResult(
            success=True,
            data={
                "payload": payload,
                "records": records,
                "auth_type": config.get("auth_type", "None"),
            },
            logs=[f"Webhook received ({len(records)} record(s))"]
        )
