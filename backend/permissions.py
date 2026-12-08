from __future__ import annotations
from enum import Enum
from typing import Any

class OrgRole(str, Enum):
    ADMIN = "admin"
    DEVELOPER = "developer"
    VIEWER = "viewer"

class Permission(str, Enum):
    ORG_READ = "org:read"
    ORG_WRITE = "org:write"
    ORG_BILLING = "org:billing"
    ORG_USERS_MANAGE = "org:users:manage"
    PROJECTS_READ = "projects:read"
    PROJECTS_WRITE = "projects:write"
    PROJECTS_DELETE = "projects:delete"
    CONNECTORS_READ = "connectors:read"
    CONNECTORS_SECRETS_UNMASK = "connectors:secrets:unmask"
    CONNECTORS_WRITE = "connectors:write"
    CONNECTORS_DELETE = "connectors:delete"
    FLOWS_READ = "flows:read"
    FLOWS_WRITE = "flows:write"
    FLOWS_RUN = "flows:run"
    FLOWS_DELETE = "flows:delete"
    MODELS_READ = "models:read"
    MODELS_WRITE = "models:write"
    CUSTOM_APIS_READ = "custom_apis:read"
    CUSTOM_APIS_WRITE = "custom_apis:write"
    DEBUGGER_QUERY = "debugger:query"
    LOGS_READ = "logs:read"
    FILES_READ = "files:read"
    FILES_WRITE = "files:write"
    FILES_DELETE = "files:delete"

ROLE_PERMISSIONS: dict[OrgRole, frozenset[Permission]] = {
    OrgRole.ADMIN: frozenset(Permission),
    OrgRole.DEVELOPER: frozenset({
        Permission.ORG_READ, Permission.PROJECTS_READ, Permission.PROJECTS_WRITE,
        Permission.CONNECTORS_READ, Permission.CONNECTORS_SECRETS_UNMASK,
        Permission.CONNECTORS_WRITE, Permission.CONNECTORS_DELETE,
        Permission.FLOWS_READ, Permission.FLOWS_WRITE, Permission.FLOWS_RUN, Permission.FLOWS_DELETE,
        Permission.MODELS_READ, Permission.MODELS_WRITE,
        Permission.CUSTOM_APIS_READ, Permission.CUSTOM_APIS_WRITE,
        Permission.DEBUGGER_QUERY, Permission.LOGS_READ,
        Permission.FILES_READ, Permission.FILES_WRITE, Permission.FILES_DELETE,
    }),
    OrgRole.VIEWER: frozenset({
        Permission.ORG_READ, Permission.PROJECTS_READ, Permission.CONNECTORS_READ,
        Permission.FLOWS_READ, Permission.MODELS_READ, Permission.CUSTOM_APIS_READ,
        Permission.DEBUGGER_QUERY, Permission.LOGS_READ, Permission.FILES_READ,
    }),
}

def resolve_effective_project_role(base_role: OrgRole, project_id: str, project_permissions: dict[str, Any] | None) -> OrgRole | None:
    if base_role == OrgRole.ADMIN:
        return OrgRole.ADMIN
    perms = project_permissions or {}
    allowed_ids = perms.get("allowed_project_ids")
    if isinstance(allowed_ids, list) and project_id not in allowed_ids:
        return None
    overrides = perms.get("overrides")
    if isinstance(overrides, dict) and project_id in overrides:
        try:
            return OrgRole(overrides[project_id])
        except ValueError:
            return base_role
    return base_role

def permissions_for_role(role: OrgRole) -> frozenset[Permission]:
    return ROLE_PERMISSIONS.get(role, frozenset())
