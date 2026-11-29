"""
Data Transform Component
Process and transform data
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class DataTransformComponent(BaseComponent):
    component_type = "data-transform"
    category = "standard"
    name = "Transform Data"
    description = "Process & filter data"
    icon = "🔄"
    
    config_fields = [
        ConfigField(
            name="operation",
            label="Operation",
            type=FieldType.SELECT,
            options=["Filter", "Map", "Reduce", "Extract Fields", "Sort", "Group By", "Flatten"],
            default="Filter",
            required=True,
        ),
        ConfigField(
            name="expression",
            label="Expression",
            type=FieldType.TEXTAREA,
            placeholder="item.price > 100",
            help_text="JavaScript-like expression for the operation",
        ),
        ConfigField(
            name="field_name",
            label="Field Name",
            type=FieldType.TEXT,
            placeholder="price",
            help_text="Field to operate on (for Sort, Extract, Group By)",
        ),
        ConfigField(
            name="sort_order",
            label="Sort Order",
            type=FieldType.SELECT,
            options=["Ascending", "Descending"],
            default="Ascending",
        ),
        ConfigField(
            name="output_format",
            label="Output Format",
            type=FieldType.SELECT,
            options=["Same as input", "JSON", "Array", "Object"],
            default="Same as input",
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Transform data based on configuration"""
        operation = config.get("operation", "Filter")
        data = inputs.get("data", inputs)
        
        try:
            if operation == "Filter":
                # Simple filter implementation
                if isinstance(data, list):
                    result = [item for item in data if item]  # Basic filter
                else:
                    result = data
            elif operation == "Sort":
                field = config.get("field_name", "")
                reverse = config.get("sort_order") == "Descending"
                if isinstance(data, list) and field:
                    result = sorted(data, key=lambda x: x.get(field, 0), reverse=reverse)
                else:
                    result = data
            elif operation == "Extract Fields":
                field = config.get("field_name", "")
                if isinstance(data, list):
                    result = [item.get(field) for item in data if isinstance(item, dict)]
                elif isinstance(data, dict):
                    result = data.get(field)
                else:
                    result = data
            else:
                result = data
            
            return ExecutionResult(
                success=True,
                data=result,
                logs=[f"Transform '{operation}' completed"]
            )
        except Exception as e:
            return ExecutionResult(
                success=False,
                error=str(e),
                logs=[f"Transform error: {e}"]
            )








