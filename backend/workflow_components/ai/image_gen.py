"""
Image Generation Component
DALL-E, Imagen, etc.
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class ImageGenComponent(BaseComponent):
    component_type = "image-gen"
    category = "ai"
    name = "Image Generation"
    description = "DALL-E, Imagen, Midjourney"
    icon = "🎨"
    
    config_fields = [
        ConfigField(
            name="provider",
            label="Provider",
            type=FieldType.SELECT,
            options=[
                "DALL-E 3 (OpenAI)",
                "Imagen 4 (Google)",
                "Gemini Image",
                "Stable Diffusion",
            ],
            default="DALL-E 3 (OpenAI)",
        ),
        ConfigField(
            name="prompt",
            label="Image Prompt",
            type=FieldType.TEXTAREA,
            placeholder="A professional photo of...",
            required=True,
        ),
        ConfigField(
            name="negative_prompt",
            label="Negative Prompt",
            type=FieldType.TEXTAREA,
            placeholder="blurry, low quality, distorted",
            help_text="What to avoid in the image",
        ),
        ConfigField(
            name="style",
            label="Style",
            type=FieldType.SELECT,
            options=["Photorealistic", "Artistic", "Cartoon", "3D Render", "Watercolor", "Oil Painting"],
            default="Photorealistic",
        ),
        ConfigField(
            name="size",
            label="Size",
            type=FieldType.SELECT,
            options=["Square (1024x1024)", "Wide (1792x1024)", "Tall (1024x1792)"],
            default="Square (1024x1024)",
        ),
        ConfigField(
            name="quality",
            label="Quality",
            type=FieldType.SELECT,
            options=["standard", "hd"],
            default="standard",
        ),
        ConfigField(
            name="num_images",
            label="Number of Images",
            type=FieldType.NUMBER,
            default=1,
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Generate image"""
        import httpx
        import os
        
        provider = config.get("provider", "DALL-E 3 (OpenAI)")
        
        if "DALL-E" in provider:
            api_key = os.getenv("OPENAI_API_KEY", "")
            if not api_key:
                return ExecutionResult(success=False, error="OPENAI_API_KEY not configured")
            
            size_map = {
                "Square (1024x1024)": "1024x1024",
                "Wide (1792x1024)": "1792x1024",
                "Tall (1024x1792)": "1024x1792",
            }
            
            try:
                async with httpx.AsyncClient(timeout=120) as client:
                    response = await client.post(
                        "https://api.openai.com/v1/images/generations",
                        headers={"Authorization": f"Bearer {api_key}"},
                        json={
                            "model": "dall-e-3",
                            "prompt": config.get("prompt", ""),
                            "size": size_map.get(config.get("size", ""), "1024x1024"),
                            "quality": config.get("quality", "standard"),
                            "n": 1,
                        },
                    )
                    
                    if response.status_code == 200:
                        data = response.json()
                        return ExecutionResult(
                            success=True,
                            data={
                                "images": [img["url"] for img in data["data"]],
                                "revised_prompt": data["data"][0].get("revised_prompt"),
                            },
                            logs=["Image generated successfully"]
                        )
                    else:
                        return ExecutionResult(success=False, error=f"API error: {response.status_code}")
            except Exception as e:
                return ExecutionResult(success=False, error=str(e))
        
        return ExecutionResult(
            success=False,
            error=f"Provider '{provider}' not implemented yet",
        )








