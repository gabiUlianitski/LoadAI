"""
Slack Component
Send messages to Slack
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class SlackComponent(BaseComponent):
    component_type = "slack"
    category = "integrations"
    name = "Slack"
    description = "Send Slack messages"
    icon = "📢"
    
    config_fields = [
        ConfigField(
            name="channel",
            label="Channel",
            type=FieldType.TEXT,
            default="#general",
            required=True,
        ),
        ConfigField(
            name="message",
            label="Message",
            type=FieldType.TEXTAREA,
            placeholder="Result: {{step1.output.summary}}",
            required=True,
        ),
        ConfigField(
            name="format",
            label="Format",
            type=FieldType.SELECT,
            options=["Plain Text", "Markdown", "Rich Blocks"],
            default="Markdown",
        ),
        ConfigField(
            name="username",
            label="Bot Username",
            type=FieldType.TEXT,
            placeholder="Workflow Bot",
        ),
        ConfigField(
            name="icon_emoji",
            label="Icon Emoji",
            type=FieldType.TEXT,
            placeholder=":robot_face:",
        ),
        ConfigField(
            name="thread_ts",
            label="Reply to Thread",
            type=FieldType.TEXT,
            placeholder="{{input.thread_ts}}",
            help_text="Thread timestamp to reply to",
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Send Slack message"""
        import httpx
        import os
        
        token = os.getenv("SLACK_BOT_TOKEN", "")
        if not token:
            return ExecutionResult(success=False, error="SLACK_BOT_TOKEN not configured")
        
        try:
            async with httpx.AsyncClient() as client:
                response = await client.post(
                    "https://slack.com/api/chat.postMessage",
                    headers={"Authorization": f"Bearer {token}"},
                    json={
                        "channel": config.get("channel", "#general"),
                        "text": config.get("message", ""),
                        "username": config.get("username") or None,
                        "icon_emoji": config.get("icon_emoji") or None,
                        "thread_ts": config.get("thread_ts") or None,
                    },
                )
                
                data = response.json()
                if data.get("ok"):
                    return ExecutionResult(
                        success=True,
                        data={"ts": data.get("ts"), "channel": data.get("channel")},
                        logs=[f"Message sent to {config.get('channel')}"]
                    )
                else:
                    return ExecutionResult(success=False, error=data.get("error", "Unknown error"))
        except Exception as e:
            return ExecutionResult(success=False, error=str(e))








