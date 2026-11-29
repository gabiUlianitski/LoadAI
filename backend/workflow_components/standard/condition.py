"""
Condition Component
Conditional branching (if/else logic)
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class ConditionComponent(BaseComponent):
    component_type = "condition"
    category = "standard"
    name = "Conditional Branch"
    description = "If/else logic flow"
    icon = "🔀"
    
    config_fields = [
        ConfigField(
            name="condition",
            label="Condition",
            type=FieldType.TEXT,
            placeholder="{{step1.output.status}} == 'success'",
            required=True,
            help_text="Expression to evaluate (use {{step.field}} syntax)",
        ),
        ConfigField(
            name="operator",
            label="Operator",
            type=FieldType.SELECT,
            options=[
                "== (equals)",
                "!= (not equals)",
                "> (greater than)",
                "< (less than)",
                ">= (greater or equal)",
                "<= (less or equal)",
                "in (contains)",
                "not in (doesn't contain)",
                "is empty",
                "is not empty",
            ],
            default="== (equals)",
        ),
        ConfigField(
            name="compare_value",
            label="Compare Value",
            type=FieldType.TEXT,
            placeholder="success",
            help_text="Value to compare against",
        ),
        ConfigField(
            name="case_sensitive",
            label="Case Sensitive",
            type=FieldType.BOOLEAN,
            default=True,
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Evaluate condition and return result"""
        condition = config.get("condition", "")
        operator = config.get("operator", "== (equals)")
        compare_value = config.get("compare_value", "")
        
        # Get the value to check from inputs
        check_value = inputs.get("value", inputs)
        
        # Evaluate based on operator
        result = False
        op = operator.split(" ")[0]
        
        try:
            if op == "==":
                result = str(check_value) == str(compare_value)
            elif op == "!=":
                result = str(check_value) != str(compare_value)
            elif op == ">":
                result = float(check_value) > float(compare_value)
            elif op == "<":
                result = float(check_value) < float(compare_value)
            elif op == ">=":
                result = float(check_value) >= float(compare_value)
            elif op == "<=":
                result = float(check_value) <= float(compare_value)
            elif op == "in":
                result = str(compare_value) in str(check_value)
            elif op == "not":
                result = str(compare_value) not in str(check_value)
            elif op == "is" and "empty" in operator:
                if "not" in operator:
                    result = bool(check_value)
                else:
                    result = not bool(check_value)
        except (ValueError, TypeError) as e:
            return ExecutionResult(
                success=False,
                error=f"Condition evaluation error: {e}",
            )
        
        return ExecutionResult(
            success=True,
            data={
                "result": result,
                "branch": "true" if result else "false",
                "condition": condition,
            },
            logs=[f"Condition evaluated: {result}"]
        )








