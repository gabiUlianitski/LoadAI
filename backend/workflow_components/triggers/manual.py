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
            name="input_schema",
            label="Input Schema (JSON)",
            type=FieldType.JSON,
            placeholder='{"param1": "string", "param2": "number"}',
            help_text="Define expected input parameters",
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Manual trigger just passes through the inputs"""
        return ExecutionResult(
            success=True,
            data=inputs,
            logs=[f"Manual trigger executed for: {config.get('workflow_name', 'Unknown')}"]
        )








