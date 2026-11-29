"""
GPT Component
OpenAI GPT-4/5 integration
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class GptComponent(BaseComponent):
    component_type = "llm-gpt"
    category = "ai"
    name = "GPT-4/5"
    description = "OpenAI text generation"
    icon = "✨"
    
    config_tabs = [
        {"id": "model", "label": "Model"},
        {"id": "prompts", "label": "Prompts"},
        {"id": "advanced", "label": "Advanced"},
    ]
    
    config_fields = [
        # Model tab
        ConfigField(
            name="model",
            label="Model",
            type=FieldType.SELECT,
            options=[
                "gpt-5",
                "gpt-5-mini",
                "gpt-5-nano",
                "gpt-4.1",
                "gpt-4.1-mini",
                "gpt-4o",
                "gpt-4o-mini",
                "gpt-4-turbo",
            ],
            default="gpt-4o",
            tab="model",
        ),
        ConfigField(
            name="reasoning_effort",
            label="Reasoning Effort",
            type=FieldType.SELECT,
            options=["minimal", "low", "medium", "high"],
            default="minimal",
            help_text="⚠️ Use 'minimal' for max_tokens < 2048",
            tab="model",
        ),
        ConfigField(
            name="max_tokens",
            label="Max Tokens",
            type=FieldType.NUMBER,
            default=2048,
            tab="model",
        ),
        # Prompts tab
        ConfigField(
            name="system_prompt",
            label="System Prompt",
            type=FieldType.TEXTAREA,
            default="You are a helpful AI assistant...",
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
        # Advanced tab
        ConfigField(
            name="temperature",
            label="Temperature",
            type=FieldType.NUMBER,
            default=0.7,
            help_text="0 = deterministic, 2 = creative",
            tab="advanced",
        ),
        ConfigField(
            name="output_format",
            label="Output Format",
            type=FieldType.SELECT,
            options=["Text", "JSON (Structured)", "Markdown"],
            default="Text",
            tab="advanced",
        ),
        ConfigField(
            name="fallback_model",
            label="Fallback Model",
            type=FieldType.SELECT,
            options=["None", "gpt-4o-mini", "gpt-3.5-turbo"],
            default="None",
            tab="advanced",
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Execute GPT API call"""
        import httpx
        import os
        
        api_key = os.getenv("OPENAI_API_KEY", "")
        if not api_key:
            return ExecutionResult(
                success=False,
                error="OPENAI_API_KEY not configured",
            )
        
        model = config.get("model", "gpt-4o")
        system_prompt = config.get("system_prompt", "")
        user_prompt = config.get("user_prompt", "")
        
        messages = []
        if system_prompt:
            messages.append({"role": "system", "content": system_prompt})
        messages.append({"role": "user", "content": user_prompt})
        
        try:
            async with httpx.AsyncClient(timeout=60) as client:
                response = await client.post(
                    "https://api.openai.com/v1/chat/completions",
                    headers={
                        "Authorization": f"Bearer {api_key}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": model,
                        "messages": messages,
                        "max_tokens": config.get("max_tokens", 2048),
                        "temperature": config.get("temperature", 0.7),
                    },
                )
                
                if response.status_code == 200:
                    data = response.json()
                    content = data["choices"][0]["message"]["content"]
                    return ExecutionResult(
                        success=True,
                        data={
                            "content": content,
                            "model": model,
                            "usage": data.get("usage", {}),
                        },
                        logs=[f"GPT response received ({model})"]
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








