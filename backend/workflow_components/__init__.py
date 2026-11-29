"""
Workflow Components Registry
Central registry for all workflow components
"""
from typing import Dict, Type
from .base import BaseComponent

# Component Registry
_component_registry: Dict[str, Type[BaseComponent]] = {}


def register_component(component_class: Type[BaseComponent]):
    """Decorator to register a component"""
    _component_registry[component_class.component_type] = component_class
    return component_class


def get_component(component_type: str) -> Type[BaseComponent] | None:
    """Get a component class by type"""
    return _component_registry.get(component_type)


def get_all_components() -> Dict[str, Type[BaseComponent]]:
    """Get all registered components"""
    return _component_registry.copy()


def get_components_by_category(category: str) -> Dict[str, Type[BaseComponent]]:
    """Get all components in a category"""
    return {
        k: v for k, v in _component_registry.items() 
        if v.category == category
    }


# Import all components to register them
from .triggers import *
from .standard import *
from .ai import *
from .scraping import *
from .integrations import *
from .custom import *
from .vector import *








