"""
Firecrawl Component
Fast public web scraping
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class FirecrawlComponent(BaseComponent):
    component_type = "firecrawl"
    category = "scraping"
    name = "Firecrawl"
    description = "Fast public web scraping"
    icon = "🔥"
    
    config_fields = [
        ConfigField(
            name="url",
            label="URL to Scrape",
            type=FieldType.TEXT,
            placeholder="https://example.com",
            required=True,
        ),
        ConfigField(
            name="output_format",
            label="Output Format",
            type=FieldType.SELECT,
            options=["Markdown", "HTML", "Screenshot", "All (Markdown + Screenshot)"],
            default="Markdown",
        ),
        ConfigField(
            name="wait_time",
            label="Wait Time (ms)",
            type=FieldType.NUMBER,
            default=2000,
            help_text="Time to wait for dynamic content",
        ),
        ConfigField(
            name="include_links",
            label="Include Links",
            type=FieldType.BOOLEAN,
            default=True,
        ),
        ConfigField(
            name="exclude_selectors",
            label="Exclude Selectors",
            type=FieldType.TEXT,
            placeholder=".ads, .popup, #cookie-banner",
            help_text="CSS selectors to exclude from scraping",
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Execute Firecrawl scraping"""
        import httpx
        import os
        
        api_key = os.getenv("FIRECRAWL_API_KEY", "")
        url = config.get("url", "")
        
        if not url:
            return ExecutionResult(success=False, error="URL is required")
        
        try:
            async with httpx.AsyncClient(timeout=30) as client:
                response = await client.post(
                    "https://api.firecrawl.dev/v0/scrape",
                    headers={"Authorization": f"Bearer {api_key}"},
                    json={
                        "url": url,
                        "pageOptions": {
                            "waitFor": config.get("wait_time", 2000),
                        },
                    },
                )
                
                if response.status_code == 200:
                    data = response.json()
                    return ExecutionResult(
                        success=True,
                        data={
                            "content": data.get("data", {}).get("markdown", ""),
                            "metadata": data.get("data", {}).get("metadata", {}),
                        },
                        logs=[f"Scraped: {url}"]
                    )
                else:
                    return ExecutionResult(success=False, error=f"API error: {response.status_code}")
        except Exception as e:
            return ExecutionResult(success=False, error=str(e))








