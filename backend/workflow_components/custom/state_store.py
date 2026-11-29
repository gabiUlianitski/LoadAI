"""
State Store Component
Redis/cache storage for workflow state
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class StateStoreComponent(BaseComponent):
    component_type = "state-store"
    category = "custom"
    name = "State Storage"
    description = "Redis/cache storage"
    icon = "💾"
    
    config_fields = [
        ConfigField(
            name="operation",
            label="Operation",
            type=FieldType.SELECT,
            options=["GET", "SET", "DELETE", "EXISTS", "INCREMENT", "EXPIRE"],
            default="GET",
        ),
        ConfigField(
            name="key",
            label="Key",
            type=FieldType.TEXT,
            placeholder="workflow:{{workflow.id}}:data",
            required=True,
        ),
        ConfigField(
            name="value",
            label="Value (for SET)",
            type=FieldType.TEXTAREA,
            placeholder="{{step1.output}}",
        ),
        ConfigField(
            name="ttl",
            label="TTL (seconds)",
            type=FieldType.NUMBER,
            default=3600,
            help_text="Time to live (0 = never expire)",
        ),
        ConfigField(
            name="increment_by",
            label="Increment By",
            type=FieldType.NUMBER,
            default=1,
            help_text="For INCREMENT operation",
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Execute state store operation"""
        import json
        
        operation = config.get("operation", "GET")
        key = config.get("key", "")
        
        # In-memory store for demo (in production, use Redis)
        _store: Dict[str, Any] = {}
        
        try:
            if operation == "GET":
                value = _store.get(key)
                return ExecutionResult(
                    success=True,
                    data={"value": value, "exists": key in _store},
                    logs=[f"GET {key}"]
                )
            elif operation == "SET":
                value = config.get("value", "")
                _store[key] = value
                return ExecutionResult(
                    success=True,
                    data={"key": key, "set": True},
                    logs=[f"SET {key}"]
                )
            elif operation == "DELETE":
                deleted = _store.pop(key, None) is not None
                return ExecutionResult(
                    success=True,
                    data={"key": key, "deleted": deleted},
                    logs=[f"DELETE {key}"]
                )
            elif operation == "EXISTS":
                return ExecutionResult(
                    success=True,
                    data={"key": key, "exists": key in _store},
                    logs=[f"EXISTS {key}"]
                )
            elif operation == "INCREMENT":
                current = int(_store.get(key, 0))
                new_value = current + config.get("increment_by", 1)
                _store[key] = new_value
                return ExecutionResult(
                    success=True,
                    data={"key": key, "value": new_value},
                    logs=[f"INCREMENT {key} -> {new_value}"]
                )
            else:
                return ExecutionResult(success=False, error=f"Unknown operation: {operation}")
        except Exception as e:
            return ExecutionResult(success=False, error=str(e))








