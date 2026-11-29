"""
Custom Code Component
Execute Python/JavaScript code
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class CustomCodeComponent(BaseComponent):
    component_type = "custom-code"
    category = "custom"
    name = "Custom Code"
    description = "Python/JavaScript"
    icon = "💻"
    
    config_fields = [
        ConfigField(
            name="language",
            label="Language",
            type=FieldType.SELECT,
            options=["Python", "JavaScript"],
            default="Python",
        ),
        ConfigField(
            name="code",
            label="Code",
            type=FieldType.CODE,
            default='# Your Python code here\nresult = input_data * 2\nreturn {"output": result}',
            help_text="Access inputs via 'input_data' variable",
        ),
        ConfigField(
            name="dependencies",
            label="Dependencies",
            type=FieldType.TEXT,
            placeholder="requests==2.31.0, pandas==2.0.0",
            help_text="Comma-separated list of pip packages",
        ),
        ConfigField(
            name="timeout",
            label="Timeout (seconds)",
            type=FieldType.NUMBER,
            default=30,
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Execute custom code"""
        language = config.get("language", "Python")
        code = config.get("code", "")
        
        if language == "Python":
            try:
                # Create a restricted execution environment
                local_vars = {"input_data": inputs}
                
                # Execute the code
                exec(code, {"__builtins__": {}}, local_vars)
                
                result = local_vars.get("result", local_vars)
                
                return ExecutionResult(
                    success=True,
                    data=result,
                    logs=["Custom Python code executed"]
                )
            except Exception as e:
                return ExecutionResult(
                    success=False,
                    error=f"Code execution error: {e}",
                )
        else:
            return ExecutionResult(
                success=False,
                error="JavaScript execution not implemented yet",
            )








