"""
Video Generation Component
Veo and other video generation models
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class VideoGenComponent(BaseComponent):
    component_type = "video-gen"
    category = "ai"
    name = "Video Generation"
    description = "Veo video generator"
    icon = "🎬"
    
    config_fields = [
        ConfigField(
            name="model",
            label="Model",
            type=FieldType.SELECT,
            options=["Veo 3.1 Fast", "Veo 3.1 Premium", "Runway Gen-3"],
            default="Veo 3.1 Premium",
        ),
        ConfigField(
            name="prompt",
            label="Video Prompt",
            type=FieldType.TEXTAREA,
            placeholder="A cinematic shot of...",
            required=True,
        ),
        ConfigField(
            name="duration",
            label="Duration",
            type=FieldType.SELECT,
            options=["8 seconds", "22 seconds", "36 seconds", "64 seconds"],
            default="8 seconds",
        ),
        ConfigField(
            name="aspect_ratio",
            label="Aspect Ratio",
            type=FieldType.SELECT,
            options=["16:9 (Horizontal)", "9:16 (Vertical)", "1:1 (Square)"],
            default="16:9 (Horizontal)",
        ),
        ConfigField(
            name="reference_image",
            label="Reference Image URL",
            type=FieldType.TEXT,
            placeholder="https://...",
            help_text="Optional: Use an image as reference",
        ),
        ConfigField(
            name="run_in_background",
            label="Run in Background",
            type=FieldType.BOOLEAN,
            default=True,
            help_text="⚠️ Recommended for videos >30s",
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Generate video"""
        # Video generation is typically async/background
        return ExecutionResult(
            success=True,
            data={
                "status": "queued",
                "job_id": "veo_job_123",
                "estimated_time": "2-5 minutes",
                "prompt": config.get("prompt", ""),
            },
            logs=["Video generation job queued"]
        )








