"""
Claude Component
Anthropic Claude integration
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class ClaudeComponent(BaseComponent):
    component_type = "llm-claude"
    category = "ai"
    name = "Claude"
    description = "Anthropic reasoning AI"
    icon = "🧠"
    
    config_tabs = [
        {"id": "model", "label": "Model"},
        {"id": "prompts", "label": "Prompts"},
        {"id": "thinking", "label": "Extended Thinking"},
    ]
    
    config_fields = [
        # Model tab
        ConfigField(
            name="model",
            label="Model",
            type=FieldType.SELECT,
            options=[
                "claude-opus-4.5",
                "claude-sonnet-4.5",
                "claude-haiku-4.5",
                "claude-3-opus",
                "claude-3-sonnet",
                "claude-3-haiku",
            ],
            default="claude-sonnet-4.5",
            tab="model",
        ),
        ConfigField(
            name="max_tokens",
            label="Max Tokens",
            type=FieldType.NUMBER,
            default=4096,
            tab="model",
        ),
        # Prompts tab
        ConfigField(
            name="system_prompt",
            label="System Prompt",
            type=FieldType.TEXTAREA,
            default="You are an expert analyst...",
            tab="prompts",
        ),
        ConfigField(
            name="user_prompt",
            label="User Prompt",
            type=FieldType.TEXTAREA,
            placeholder="Analyze: {{input.data}}",
            required=True,
            tab="prompts",
        ),
        # Thinking tab
        ConfigField(
            name="enable_thinking",
            label="Enable Extended Thinking",
            type=FieldType.BOOLEAN,
            default=False,
            help_text="Claude shows its reasoning process",
            tab="thinking",
        ),
        ConfigField(
            name="thinking_budget",
            label="Thinking Budget (tokens)",
            type=FieldType.NUMBER,
            default=10000,
            help_text="Min: 1000, Max: 32000",
            tab="thinking",
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Execute Claude API call"""
        import httpx
        import os
        
        api_key = os.getenv("ANTHROPIC_API_KEY", "")
        if not api_key:
            return ExecutionResult(
                success=False,
                error="ANTHROPIC_API_KEY not configured",
            )
        
        model = config.get("model", "claude-sonnet-4.5")
        
        try:
            async with httpx.AsyncClient(timeout=120) as client:
                response = await client.post(
                    "https://api.anthropic.com/v1/messages",
                    headers={
                        "x-api-key": api_key,
                        "Content-Type": "application/json",
                        "anthropic-version": "2023-06-01",
                    },
                    json={
                        "model": model,
                        "max_tokens": config.get("max_tokens", 4096),
                        "system": config.get("system_prompt", ""),
                        "messages": [
                            {"role": "user", "content": config.get("user_prompt", "")}
                        ],
                    },
                )
                
                if response.status_code == 200:
                    data = response.json()
                    content = data["content"][0]["text"]
                    return ExecutionResult(
                        success=True,
                        data={
                            "content": content,
                            "model": model,
                            "usage": data.get("usage", {}),
                        },
                        logs=[f"Claude response received ({model})"]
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








