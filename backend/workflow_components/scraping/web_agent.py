from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component

@register_component
class WebAgentComponent(BaseComponent):
    component_type = "web-agent"
    category = "scraping"
    name = "Web Agent (Coming Soon)"
    description = "Phase 2: Autonomous browser agent (use SearchAPI + Firecrawl in Phase 1)"
    icon = "??"
    config_fields = [ConfigField(name="task", label="Task Description", type=FieldType.TEXTAREA, placeholder="Scheduled for Phase 2...", required=True)]

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        return ExecutionResult(success=False, error="Autonomous Web Agent is scheduled for Phase 2. Use SearchAPI + Firecrawl in Phase 1.")
