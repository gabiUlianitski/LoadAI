"""
Loop Component
Iterate over arrays/lists
"""
from typing import Any, Dict, List
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class LoopComponent(BaseComponent):
    component_type = "loop"
    category = "standard"
    name = "Loop/Iterate"
    description = "Process array items"
    icon = "🔁"
    
    config_fields = [
        ConfigField(
            name="array_source",
            label="Array Source",
            type=FieldType.TEXT,
            placeholder="{{step1.output.items}}",
            required=True,
            help_text="Reference to the array to iterate",
        ),
        ConfigField(
            name="loop_variable",
            label="Loop Variable Name",
            type=FieldType.TEXT,
            default="item",
            help_text="Variable name to access current item",
        ),
        ConfigField(
            name="index_variable",
            label="Index Variable Name",
            type=FieldType.TEXT,
            default="index",
            help_text="Variable name for current index",
        ),
        ConfigField(
            name="execution_mode",
            label="Execution Mode",
            type=FieldType.SELECT,
            options=["Sequential", "Parallel", "Concurrent (batch)"],
            default="Sequential",
        ),
        ConfigField(
            name="batch_size",
            label="Batch Size",
            type=FieldType.NUMBER,
            default=5,
            help_text="For concurrent mode - how many items to process at once",
        ),
        ConfigField(
            name="max_iterations",
            label="Max Iterations",
            type=FieldType.NUMBER,
            default=1000,
            help_text="Safety limit to prevent infinite loops",
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Execute loop and return all results"""
        array_data = inputs.get("array", [])
        if not isinstance(array_data, list):
            array_data = [array_data]
        
        max_iter = config.get("max_iterations", 1000)
        results: List[Any] = []
        
        for i, item in enumerate(array_data[:max_iter]):
            results.append({
                "index": i,
                "item": item,
            })
        
        return ExecutionResult(
            success=True,
            data={
                "results": results,
                "count": len(results),
                "mode": config.get("execution_mode", "Sequential"),
            },
            logs=[f"Loop completed: {len(results)} iterations"]
        )








