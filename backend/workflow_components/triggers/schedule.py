"""
Schedule Trigger Component
Runs workflows on a schedule (cron/rate)
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class ScheduleTrigger(BaseComponent):
    component_type = "trigger-schedule"
    category = "trigger"
    name = "Schedule Trigger"
    description = "Run on schedule (cron/rate)"
    icon = "⏰"
    
    config_fields = [
        ConfigField(
            name="schedule",
            label="Schedule Expression",
            type=FieldType.SELECT,
            options=[
                "rate(1 hour)",
                "rate(1 day)",
                "cron(0 9 * * ? *)",  # Daily at 9 AM
                "cron(0 18 ? * MON-FRI *)",  # Weekdays at 6 PM
                "custom",
            ],
            default="rate(1 hour)",
            required=True,
            help_text="Choose schedule or write custom cron expression",
        ),
        ConfigField(
            name="custom_cron",
            label="Custom Cron Expression",
            type=FieldType.TEXT,
            placeholder="0 */2 * * *",
            help_text="Only used if 'custom' is selected above",
        ),
        ConfigField(
            name="timezone",
            label="Timezone",
            type=FieldType.SELECT,
            options=["UTC", "America/New_York", "Europe/London", "Asia/Jerusalem", "Asia/Tokyo"],
            default="UTC",
        ),
        ConfigField(
            name="enabled",
            label="Enable Schedule",
            type=FieldType.BOOLEAN,
            default=True,
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Schedule trigger provides execution time info"""
        from datetime import datetime
        
        schedule = config.get("schedule", "rate(1 hour)")
        if schedule == "custom":
            schedule = config.get("custom_cron", "")
        
        return ExecutionResult(
            success=True,
            data={
                "triggered_at": datetime.utcnow().isoformat(),
                "schedule": schedule,
                "timezone": config.get("timezone", "UTC"),
            },
            logs=[f"Schedule trigger executed: {schedule}"]
        )








