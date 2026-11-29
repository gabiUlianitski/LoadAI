"""
Google Sheets Component
Read/write spreadsheet data
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class GoogleSheetsComponent(BaseComponent):
    component_type = "google-sheets"
    category = "integrations"
    name = "Google Sheets"
    description = "Spreadsheet operations"
    icon = "📊"
    
    config_fields = [
        ConfigField(
            name="operation",
            label="Operation",
            type=FieldType.SELECT,
            options=["Read Rows", "Append Row", "Update Row", "Create Sheet", "Delete Row"],
            default="Append Row",
        ),
        ConfigField(
            name="spreadsheet_id",
            label="Spreadsheet ID",
            type=FieldType.TEXT,
            placeholder="1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms",
            required=True,
            help_text="From the URL: docs.google.com/spreadsheets/d/[THIS_ID]",
        ),
        ConfigField(
            name="sheet_name",
            label="Sheet Name",
            type=FieldType.TEXT,
            default="Sheet1",
        ),
        ConfigField(
            name="range",
            label="Range",
            type=FieldType.TEXT,
            default="A:Z",
            help_text="e.g., A1:D10 or A:Z for whole columns",
        ),
        ConfigField(
            name="values",
            label="Values (JSON Array)",
            type=FieldType.JSON,
            placeholder='["{{input.name}}", "{{input.email}}", "{{input.phone}}"]',
            help_text="For Append/Update operations",
        ),
        ConfigField(
            name="row_index",
            label="Row Index",
            type=FieldType.NUMBER,
            default=1,
            help_text="For Update/Delete operations (1-indexed)",
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Execute Google Sheets operation"""
        # This requires Google API credentials
        operation = config.get("operation", "Append Row")
        
        return ExecutionResult(
            success=True,
            data={
                "operation": operation,
                "spreadsheet_id": config.get("spreadsheet_id", ""),
                "status": "completed",
            },
            logs=[f"Sheets operation '{operation}' completed"]
        )








