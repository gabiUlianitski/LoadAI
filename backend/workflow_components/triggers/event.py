"""
Event Trigger Component
Triggers workflow based on local folder, database table, or connector events
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class EventTrigger(BaseComponent):
    component_type = "trigger-event"
    category = "trigger"
    name = "Event Trigger"
    description = "Watch folders, database tables, or registered connectors for new events"
    icon = "\U0001f4e8"

    config_fields = [
        ConfigField(
            name="platform",
            label="Event Source",
            type=FieldType.SELECT,
            options=[
                "Local Folder (New File)",
                "Database Table (New / Updated Row)",
                "Registered Connector Event",
                "Gmail / IMAP (New Email)",
                "Slack / Webhook Stream",
            ],
            default="Local Folder (New File)",
            required=True,
        ),
        ConfigField(
            name="connector_id",
            label="Linked Connector (Optional)",
            type=FieldType.TEXT,
            placeholder="Select or enter Connector ID for DB / API sources",
            help_text="Required when watching a Database Table or Registered Connector",
        ),
        ConfigField(
            name="watch_target",
            label="Watch Path / Table / Channel",
            type=FieldType.TEXT,
            placeholder="e.g. C:\\data\\incoming or public.orders",
            help_text="Directory path for files, schema.table for DB rows, or channel/folder name",
            required=True,
        ),
        ConfigField(
            name="cursor_field",
            label="Watermark / Cursor Field",
            type=FieldType.TEXT,
            default="id",
            placeholder="e.g. id, updated_at, or mtime",
            help_text="Tracks last processed row ID, timestamp, or file modified time so events run once",
        ),
        ConfigField(
            name="event_filter",
            label="Event Filter",
            type=FieldType.TEXT,
            placeholder="e.g. *.pdf or status = 'NEW'",
            help_text="Optional glob pattern (for files) or SQL WHERE condition / keyword filter",
        ),
        ConfigField(
            name="polling_interval",
            label="Polling Interval",
            type=FieldType.SELECT,
            options=["30 seconds", "1 minute", "5 minutes", "15 minutes", "1 hour"],
            default="5 minutes",
            help_text="How often the background watcher checks for new events",
        ),
        ConfigField(
            name="is_enabled",
            label="Enable Background Event Watcher",
            type=FieldType.BOOLEAN,
            default=True,
            help_text="Automatically poll for new events when this workflow is saved",
        ),
    ]

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Event trigger normalizes detected events into records for downstream nodes"""
        payload = inputs.get("payload", inputs) if isinstance(inputs, dict) else inputs
        if isinstance(inputs, dict) and isinstance(inputs.get("records"), list):
            records = inputs["records"]
        elif isinstance(payload, list):
            records = payload
        elif isinstance(payload, dict) and payload:
            records = [payload]
        else:
            records = []

        return ExecutionResult(
            success=True,
            data={
                "platform": config.get("platform", "Local Folder (New File)"),
                "watch_target": config.get("watch_target", ""),
                "records": records,
                "event_data": payload,
            },
            logs=[f"Event Trigger ({config.get('platform', 'Event')}): {len(records)} new item(s)"]
        )
