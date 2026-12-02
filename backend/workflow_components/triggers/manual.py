"""
Manual Trigger Component
Allows manual execution of workflows
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class ManualTrigger(BaseComponent):
    component_type = "trigger-manual"
    category = "trigger"
    name = "Manual Trigger"
    description = "Run workflow on demand"
    icon = "▶️"

    config_fields = [
        ConfigField(
            name="workflow_name",
            label="Workflow Name",
            type=FieldType.TEXT,
            placeholder="My Workflow",
            required=True,
        ),
        ConfigField(
            name="description",
            label="Description",
            type=FieldType.TEXTAREA,
            placeholder="Describe what this workflow does...",
        ),
        ConfigField(
            name="initial_variables",
            label="Initial Variables",
            type=FieldType.JSON,
            help_text="Select flow variables and assign their starting values when the workflow begins",
        ),
    ]

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Manual trigger initializes configured variables and passes inputs through"""
        init_vars = {}
        for item in config.get("initial_variables") or []:
            if isinstance(item, dict) and item.get("name"):
                init_vars[str(item["name"])] = item.get("value")
        return ExecutionResult(
            success=True,
            data={**inputs, **init_vars},
            logs=[f"Manual trigger executed for: {config.get('workflow_name', 'Unknown')}"],
        )
