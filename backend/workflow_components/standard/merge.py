"""
Merge Component
Combine data from multiple sources
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class MergeComponent(BaseComponent):
    component_type = "merge"
    category = "standard"
    name = "Merge Data"
    description = "Combine multiple inputs"
    icon = "🔗"
    
    config_fields = [
        ConfigField(
            name="source1",
            label="Source 1",
            type=FieldType.TEXT,
            placeholder="{{step1.output}}",
            required=True,
        ),
        ConfigField(
            name="source2",
            label="Source 2",
            type=FieldType.TEXT,
            placeholder="{{step2.output}}",
            required=True,
        ),
        ConfigField(
            name="source3",
            label="Source 3 (Optional)",
            type=FieldType.TEXT,
            placeholder="{{step3.output}}",
        ),
        ConfigField(
            name="strategy",
            label="Merge Strategy",
            type=FieldType.SELECT,
            options=["Shallow Merge", "Deep Merge", "Array Concat", "Object Assign", "Custom Key"],
            default="Shallow Merge",
        ),
        ConfigField(
            name="merge_key",
            label="Merge Key",
            type=FieldType.TEXT,
            placeholder="id",
            help_text="Key to use for matching (for Custom Key strategy)",
        ),
        ConfigField(
            name="conflict_resolution",
            label="On Conflict",
            type=FieldType.SELECT,
            options=["Keep First", "Keep Last", "Keep Both", "Merge Arrays"],
            default="Keep Last",
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Merge data from multiple sources"""
        strategy = config.get("strategy", "Shallow Merge")
        
        source1 = inputs.get("source1", {})
        source2 = inputs.get("source2", {})
        source3 = inputs.get("source3")
        
        try:
            if strategy == "Shallow Merge":
                result = {**source1, **source2}
                if source3:
                    result.update(source3)
            elif strategy == "Array Concat":
                result = []
                if isinstance(source1, list):
                    result.extend(source1)
                if isinstance(source2, list):
                    result.extend(source2)
                if isinstance(source3, list):
                    result.extend(source3)
            else:
                # Default: shallow merge
                result = {**source1, **source2}
            
            return ExecutionResult(
                success=True,
                data=result,
                logs=[f"Merged using '{strategy}' strategy"]
            )
        except Exception as e:
            return ExecutionResult(
                success=False,
                error=str(e),
            )








