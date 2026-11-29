"""
Perplexity Component
Perplexity real-time AI search
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class PerplexityComponent(BaseComponent):
    component_type = "llm-perplexity"
    category = "ai"
    name = "Perplexity"
    description = "Real-time AI search"
    icon = "🔍"
    
    config_fields = [
        ConfigField(
            name="model",
            label="Model",
            type=FieldType.SELECT,
            options=["sonar-pro", "sonar-reasoning", "sonar"],
            default="sonar-pro",
        ),
        ConfigField(
            name="query",
            label="Search Query",
            type=FieldType.TEXTAREA,
            placeholder="{{input.question}}",
            required=True,
        ),
        ConfigField(
            name="search_domain_filter",
            label="Domain Filter",
            type=FieldType.TEXT,
            placeholder="site:example.com",
            help_text="Limit search to specific domains",
        ),
        ConfigField(
            name="return_citations",
            label="Include Citations",
            type=FieldType.BOOLEAN,
            default=True,
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Execute Perplexity search"""
        import httpx
        import os
        
        api_key = os.getenv("PERPLEXITY_API_KEY", "")
        if not api_key:
            return ExecutionResult(
                success=False,
                error="PERPLEXITY_API_KEY not configured",
            )
        
        try:
            async with httpx.AsyncClient(timeout=30) as client:
                response = await client.post(
                    "https://api.perplexity.ai/chat/completions",
                    headers={
                        "Authorization": f"Bearer {api_key}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": config.get("model", "sonar-pro"),
                        "messages": [
                            {"role": "user", "content": config.get("query", "")}
                        ],
                    },
                )
                
                if response.status_code == 200:
                    data = response.json()
                    return ExecutionResult(
                        success=True,
                        data={
                            "content": data["choices"][0]["message"]["content"],
                            "citations": data.get("citations", []),
                        },
                        logs=["Perplexity search completed"]
                    )
                else:
                    return ExecutionResult(
                        success=False,
                        error=f"API error: {response.status_code}",
                    )
        except Exception as e:
            return ExecutionResult(
                success=False,
                error=str(e),
            )








