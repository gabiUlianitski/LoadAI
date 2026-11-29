"""
Reusable Workflow Component
Call other workflows as sub-routines
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class ReusableComponent(BaseComponent):
    component_type = "reusable"
    category = "custom"
    name = "Reusable Workflow"
    description = "Call other workflows"
    icon = "📦"
    
    config_fields = [
        ConfigField(
            name="workflow_id",
            label="Workflow to Call",
            type=FieldType.SELECT,
            options=["person_finder", "website_monitor", "lead_enrichment"],
            help_text="Select a deployed workflow to call",
        ),
        ConfigField(
            name="workflow_name",
            label="Or Enter Workflow Name",
            type=FieldType.TEXT,
            placeholder="my_custom_workflow",
            help_text="Type workflow name if not in list",
        ),
        ConfigField(
            name="input_mapping",
            label="Input Mapping (JSON)",
            type=FieldType.JSON,
            default='{\n  "full_name": "{{step1.output.name}}",\n  "company": "{{step1.output.company}}"\n}',
        ),
        ConfigField(
            name="execution_mode",
            label="Execution Mode",
            type=FieldType.SELECT,
            options=["Synchronous (wait for result)", "Asynchronous (background)"],
            default="Synchronous (wait for result)",
        ),
        ConfigField(
            name="timeout",
            label="Timeout (seconds)",
            type=FieldType.NUMBER,
            default=60,
            help_text="For synchronous execution",
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Execute reusable workflow"""
        workflow = config.get("workflow_id") or config.get("workflow_name", "")
        mode = config.get("execution_mode", "Synchronous")
        
        # This would call another workflow via API
        return ExecutionResult(
            success=True,
            data={
                "workflow": workflow,
                "mode": mode,
                "status": "completed" if "Synchronous" in mode else "started",
            },
            logs=[f"Workflow '{workflow}' called ({mode})"]
        )








