"""
Delay Component
Pause workflow execution
"""
from typing import Any, Dict
import asyncio
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class DelayComponent(BaseComponent):
    component_type = "delay"
    category = "standard"
    name = "Delay/Wait"
    description = "Pause execution"
    icon = "⏱️"
    
    config_fields = [
        ConfigField(
            name="duration",
            label="Duration",
            type=FieldType.SELECT,
            options=[
                "5 seconds",
                "30 seconds",
                "1 minute",
                "5 minutes",
                "15 minutes",
                "1 hour",
                "Custom",
            ],
            default="5 seconds",
        ),
        ConfigField(
            name="custom_seconds",
            label="Custom Duration (seconds)",
            type=FieldType.NUMBER,
            default=60,
            help_text="Only used if 'Custom' is selected above",
        ),
        ConfigField(
            name="max_wait",
            label="Maximum Wait (seconds)",
            type=FieldType.NUMBER,
            default=300,
            help_text="Safety limit for maximum wait time",
        ),
    ]
    
    def _parse_duration(self, duration: str, custom: int) -> int:
        """Parse duration string to seconds"""
        if duration == "Custom":
            return custom
        
        mapping = {
            "5 seconds": 5,
            "30 seconds": 30,
            "1 minute": 60,
            "5 minutes": 300,
            "15 minutes": 900,
            "1 hour": 3600,
        }
        return mapping.get(duration, 5)
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Wait for specified duration"""
        duration = config.get("duration", "5 seconds")
        custom = config.get("custom_seconds", 60)
        max_wait = config.get("max_wait", 300)
        
        wait_seconds = min(self._parse_duration(duration, custom), max_wait)
        
        await asyncio.sleep(wait_seconds)
        
        return ExecutionResult(
            success=True,
            data={
                "waited_seconds": wait_seconds,
                "inputs": inputs,
            },
            logs=[f"Waited {wait_seconds} seconds"]
        )








