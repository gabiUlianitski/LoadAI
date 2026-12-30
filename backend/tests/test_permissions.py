"""Role permissions, and which routes require a signed-in user at all."""
import pytest
from fastapi.routing import APIRoute

from core.auth import get_current_user
from core.permissions import OrgRole, Permission, permissions_for_role, resolve_effective_project_role

pytestmark = pytest.mark.security


# --- role rules --------------------------------------------------------------

def test_admin_has_every_permission():
    assert permissions_for_role(OrgRole.ADMIN) == frozenset(Permission)


def test_viewer_has_no_modifying_permission():
    allowed = {p.value for p in permissions_for_role(OrgRole.VIEWER)}
    assert not [p for p in allowed if p.endswith((":write", ":delete", ":run", ":manage", ":unmask"))]


def test_project_override_and_restriction():
    assert resolve_effective_project_role(OrgRole.VIEWER, "p1", {"overrides": {"p1": "developer"}}) is OrgRole.DEVELOPER
    assert resolve_effective_project_role(OrgRole.DEVELOPER, "p1", {"allowed_project_ids": ["p2"]}) is None
    assert resolve_effective_project_role(OrgRole.ADMIN, "p1", {"allowed_project_ids": ["p2"]}) is OrgRole.ADMIN


CONNECTOR = {"name": "By role", "category": "storage", "provider": "local_files", "config": {}}
FLOW = {"flow_name": "By role", "folder_name": "Tests"}
# (method, path, body, roles that may do it)
ACTIONS = [
    ("GET", "/api/connectors", None, {"admin", "developer", "qa", "viewer"}),
    ("POST", "/api/connectors", CONNECTOR, {"admin", "developer"}),
    ("DELETE", "/api/connectors/conn_missing", None, {"admin", "developer"}),
    ("GET", "/state-flows", None, {"admin", "developer", "qa", "analyst", "viewer"}),
    ("POST", "/state-flows", FLOW, {"admin", "developer"}),
    ("DELETE", "/state-flows/0", None, {"admin", "developer"}),
    ("POST", "/workflow-components/delay/execute", {"config": {"delay_seconds": 0}}, {"admin", "developer", "qa"}),
    ("GET", "/api/filesystem/browse", None, {"admin", "developer", "qa", "analyst", "viewer"}),
    ("POST", "/api/filesystem/mkdir", {"parent_path": "", "folder_name": "by-role"}, {"admin", "developer"}),
    ("POST", "/orgs/{org}/projects", {"name": "By role"}, {"admin", "developer"}),
    ("GET", "/api/models", None, {"admin", "developer", "qa", "analyst", "viewer"}),
    ("DELETE", "/api/models/em_missing", None, {"admin", "developer"}),
    ("GET", "/custom-apis", None, {"admin", "developer", "qa", "analyst", "viewer"}),
    ("DELETE", "/custom-apis/missing", None, {"admin", "developer"}),
    ("GET", "/api/variables", None, {"admin", "developer", "qa", "analyst", "viewer"}),
    ("DELETE", "/api/variables/missing", None, {"admin", "developer"}),
    ("GET", "/state-templates", None, {"admin", "developer", "qa", "analyst", "viewer"}),
    ("DELETE", "/state-templates/0", None, {"admin", "developer"}),
    ("POST", "/api/connectors/port-check", {"provider": "none"}, {"admin", "developer"}),
    ("POST", "/api/mcp/discover", {"config": {}}, {"admin", "developer"}),
    ("POST", "/custom-apis/poll-event", {"platform": "none", "watch_target": "", "run_workflow": False}, {"admin", "developer", "qa"}),
    ("PATCH", "/orgs/{org}", {"name": "Renamed"}, {"admin"}),
    ("POST", "/orgs/{org}/roles", {"name": "Role by role"}, {"admin"}),
]


@pytest.mark.parametrize("role", ["admin", "developer", "qa", "analyst", "viewer"])
async def test_role_matrix(alice, role):
    user = alice if role == "admin" else await alice.add_member(role)
    wrong = []
    for method, path, body, allowed in ACTIONS:
        res = await user.request(method, path.format(org=alice.org_id), json=body)
        if (res.status_code != 403) != (role in allowed) or res.status_code >= 500:
            wrong.append(f"{method} {path} -> {res.status_code}")
    assert not wrong, f"{role}: {wrong}"


async def test_custom_role_grants_only_what_it_lists(alice):
    res = await alice.request("POST", f"/orgs/{alice.org_id}/roles", json={"name": "Runner", "permissions": ["flows:read"]})
    assert res.status_code == 200, res.text
    user = await alice.add_member(res.json()["slug"])
    assert (await user.request("GET", "/state-flows")).status_code == 200
    assert (await user.request("GET", "/api/connectors")).status_code == 403


async def test_member_cannot_promote_themselves(alice):
    dev = await alice.add_member("developer")
    res = await dev.request("PATCH", f"/orgs/{alice.org_id}/members/{dev.extra['member_id']}", json={"role": "admin"})
    assert res.status_code == 403


async def test_last_admin_cannot_be_demoted(alice):
    members = (await alice.request("GET", f"/orgs/{alice.org_id}/members")).json()["members"]
    res = await alice.request("PATCH", f"/orgs/{alice.org_id}/members/{members[0]['member_id']}", json={"role": "viewer"})
    assert res.status_code == 400


async def test_viewer_cannot_create_server_instance(alice):
    viewer = await alice.add_member("viewer")
    res = await viewer.request("POST", f"/orgs/{alice.org_id}/server-instances", json={"name": f"viewer-{viewer.email}"})
    assert res.status_code == 403


async def test_viewer_cannot_copy_flow_to_another_project(alice):
    flow_id = await alice.create_flow("Movable")
    target = (await alice.request("POST", f"/orgs/{alice.org_id}/projects", json={"name": "Target"})).json()["id"]
    viewer = await alice.add_member("viewer")
    res = await viewer.request("POST", f"/orgs/{alice.org_id}/flows/{flow_id}/move", json={"target_project_id": target})
    assert res.status_code == 403


# --- routes that never ask who is calling --------------------------------------

# Public by design.
PUBLIC = {
    "GET /", "GET /health", "GET /{full_path:path}",
    "POST /auth/register", "POST /auth/login",
    "GET /api/connectors/google/oauth/callback",
    "GET /custom-apis/hooks/{hook_slug}", "POST /custom-apis/hooks/{hook_slug}", "PUT /custom-apis/hooks/{hook_slug}",
    # Static descriptions of the available components and providers.
    "GET /api/connectors/providers",
    "GET /workflow-components/", "GET /workflow-components/list", "GET /workflow-components/category/{category}",
    "GET /workflow-components/{component_type}/schema", "GET /workflow-components/{component_type}/defaults",
    "POST /workflow-components/{component_type}/validate",
}


def _requires_user(dependant) -> bool:
    return dependant.call is get_current_user or any(_requires_user(d) for d in dependant.dependencies)


def _api_routes(app):
    """(path, methods, dependant) of every API route, including nested routers."""
    try:
        from fastapi.routing import iter_route_contexts  # newer FastAPI nests included routers
    except ImportError:
        return [(r.path, r.methods, r.dependant) for r in app.routes if isinstance(r, APIRoute)]
    return [
        (r.path, r.methods, r.dependant)
        for r in iter_route_contexts(app.routes) if isinstance(r.original_route, APIRoute)
    ]


def test_no_new_route_is_left_unprotected():
    import main

    routes = _api_routes(main.app)
    # Guards against the inventory silently seeing no routes.
    documented = {(path, m.upper()) for path, ops in main.app.openapi()["paths"].items() for m in ops}
    assert documented <= {(path, m) for path, methods, _ in routes for m in methods}

    open_routes = {f"{m} {path}" for path, methods, dep in routes if not _requires_user(dep) for m in methods}
    assert open_routes - PUBLIC == set(), "routes without authentication"


@pytest.mark.parametrize("method, path, body", [
    ("GET", "/api/variables", None),
    ("GET", "/api/models", None),
    ("GET", "/custom-apis", None),
    ("GET", "/state-templates", None),
    ("DELETE", "/api/models/em_missing", None),
    ("POST", "/api/mcp/discover", {"config": {}}),
    ("POST", "/custom-apis/poll-event", {"watch_target": "", "run_workflow": False}),
    ("POST", "/custom-apis/register-webhook", {}),
    ("POST", "/api/connectors/port-check", {"provider": "none"}),
])
async def test_anonymous_request_is_rejected(client, method, path, body):
    assert (await client.request(method, path, json=body)).status_code == 401
