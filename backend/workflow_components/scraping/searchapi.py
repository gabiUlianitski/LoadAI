"""
SearchAPI Component
Google Search integration
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class SearchApiComponent(BaseComponent):
    component_type = "searchapi"
    category = "scraping"
    name = "SearchAPI"
    description = "Google search integration"
    icon = "🔍"
    
    config_fields = [
        ConfigField(
            name="engine",
            label="Search Engine",
            type=FieldType.SELECT,
            options=["Google Search", "Google News", "Google Maps", "YouTube", "Bing"],
            default="Google Search",
        ),
        ConfigField(
            name="query",
            label="Search Query",
            type=FieldType.TEXT,
            placeholder="{{input.search_term}}",
            required=True,
        ),
        ConfigField(
            name="num_results",
            label="Number of Results",
            type=FieldType.NUMBER,
            default=10,
        ),
        ConfigField(
            name="location",
            label="Location",
            type=FieldType.TEXT,
            placeholder="Israel",
            help_text="For localized results",
        ),
        ConfigField(
            name="language",
            label="Language",
            type=FieldType.SELECT,
            options=["en", "he", "ar", "ru", "es", "fr", "de"],
            default="en",
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Execute search query"""
        import httpx
        import os
        
        api_key = os.getenv("SEARCHAPI_KEY", "")
        
        try:
            async with httpx.AsyncClient(timeout=15) as client:
                response = await client.get(
                    "https://www.searchapi.io/api/v1/search",
                    params={
                        "api_key": api_key,
                        "engine": "google",
                        "q": config.get("query", ""),
                        "num": config.get("num_results", 10),
                    },
                )
                
                if response.status_code == 200:
                    data = response.json()
                    return ExecutionResult(
                        success=True,
                        data={
                            "results": data.get("organic_results", []),
                            "query": config.get("query", ""),
                        },
                        logs=["Search completed"]
                    )
                else:
                    return ExecutionResult(success=False, error=f"API error: {response.status_code}")
        except Exception as e:
            return ExecutionResult(success=False, error=str(e))








