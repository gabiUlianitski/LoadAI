"""
Event Trigger Component
Triggers workflow based on platform events (Gmail, Slack, etc.)
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class EventTrigger(BaseComponent):
    component_type = "trigger-event"
    category = "trigger"
    name = "Event Trigger"
    description = "Platform events (Gmail, Slack, 2000+ apps)"
    icon = "📨"
    
    config_fields = [
        ConfigField(
            name="platform",
            label="Platform",
            type=FieldType.SELECT,
            options=[
                "Gmail (New Email)",
                "Slack (New Message)",
                "Google Calendar (New Event)",
                "GitHub (New Issue/PR)",
                "Shopify (New Order)",
                "Stripe (Payment Event)",
                "HubSpot (New Contact)",
                "Notion (Page Updated)",
            ],
            required=True,
        ),
        ConfigField(
            name="event_filter",
            label="Event Filter",
            type=FieldType.TEXT,
            placeholder="subject contains 'urgent'",
            help_text="Optional filter expression to match specific events",
        ),
        ConfigField(
            name="polling_interval",
            label="Polling Interval",
            type=FieldType.SELECT,
            options=["1 minute", "5 minutes", "15 minutes", "1 hour"],
            default="5 minutes",
            help_text="How often to check for new events (if not real-time)",
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Event trigger receives platform event data"""
        return ExecutionResult(
            success=True,
            data={
                "platform": config.get("platform", ""),
                "event_data": inputs,
            },
            logs=[f"Event received from: {config.get('platform', 'Unknown')}"]
        )








