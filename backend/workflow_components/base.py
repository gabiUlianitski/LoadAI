"""
Base Component Class
All workflow components inherit from this class
"""
from abc import ABC, abstractmethod
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field
from enum import Enum


class FieldType(str, Enum):
    TEXT = "text"
    TEXTAREA = "textarea"
    NUMBER = "number"
    SELECT = "select"
    BOOLEAN = "boolean"
    PASSWORD = "password"
    JSON = "json"
    CODE = "code"
    CONNECTOR = "connector"  # dropdown of saved connectors (see connector_categories)
    MODEL = "model"  # dropdown of the embedding model registry (/api/models)


class ConfigField(BaseModel):
    """Definition of a configuration field"""
    name: str
    label: str
    type: FieldType = FieldType.TEXT
    placeholder: str = ""
    default: Any = None
    required: bool = False
    options: List[str] = []  # For SELECT type
    connector_categories: List[str] = []  # For CONNECTOR type: 'db' | 'model' | 'file'
    help_text: str = ""
    tab: str = "basic"  # For grouping fields into tabs


class ComponentConfig(BaseModel):
    """Base configuration for all components"""
    name: str = ""
    description: str = ""
    enabled: bool = True


class ExecutionResult(BaseModel):
    """Result of component execution"""
    success: bool
    data: Any = None
    error: Optional[str] = None
    logs: List[str] = []


class BaseComponent(ABC):
    """Base class for all workflow components"""
    
    # Component metadata
    component_type: str = ""
    category: str = ""
    name: str = ""
    description: str = ""
    icon: str = ""
    
    # Configuration schema
    config_fields: List[ConfigField] = []
    config_schema: type[ComponentConfig] = ComponentConfig
    
    # Tabs for the config UI
    config_tabs: List[Dict[str, str]] = [
        {"id": "basic", "label": "Basic"},
    ]
    
    @abstractmethod
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """
        Execute the component logic
        
        Args:
            inputs: Data from previous steps
            config: Component configuration
            
        Returns:
            ExecutionResult with success status and data
        """
        pass
    
    def validate_config(self, config: Dict[str, Any]) -> tuple[bool, str]:
        """
        Validate component configuration
        
        Returns:
            Tuple of (is_valid, error_message)
        """
        for field in self.config_fields:
            if field.required and not config.get(field.name):
                return False, f"Field '{field.label}' is required"
        return True, ""
    
    def get_schema(self) -> Dict[str, Any]:
        """Return component schema for frontend"""
        return {
            "type": self.component_type,
            "category": self.category,
            "name": self.name,
            "description": self.description,
            "icon": self.icon,
            "tabs": self.config_tabs,
            "fields": [field.model_dump() for field in self.config_fields],
        }
    
    def get_default_config(self) -> Dict[str, Any]:
        """Get default configuration values"""
        return {
            field.name: field.default 
            for field in self.config_fields 
            if field.default is not None
        }








