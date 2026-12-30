"""
LoadAI - Flow builder API (state flows + workflow components)

Run:  uvicorn main:app --reload --port 8000
Docs: http://localhost:8000/docs
"""
import asyncio
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from core.config import APP_CONFIG
from core.database import init_pool, close_pool, get_connection
from core.scheduler import scheduler_loop
from services.job_dispatcher import dispatcher_loop
from workers.event_watcher import event_watcher_loop

from routes.flows import router as flows_router
from routes.templates import router as templates_router
from routes.custom_apis import router as custom_apis_router
from routes.webhooks import router as webhooks_router
from routes.event_triggers import router as event_triggers_router
from routes.daemons import router as daemons_router
from routes.workflow_components import router as workflow_components_router
from routes.connectors import router as connectors_router
from routes.models import router as models_router
from routes.filesystem import router as filesystem_router
from routes.playground import router as playground_router
from routes.mcp_client import router as mcp_client_router
from routes.variables import router as variables_router
from routes.auth import router as auth_router
from routes.org_admin import router as org_admin_router
from engine.embedding_models import import_legacy_model_connectors

SQL_DIR = Path(__file__).resolve().parent / "sql"
# Idempotent schema files applied on every startup (scripts/init_db.py applies all of sql/*.sql)
STARTUP_SQL_FILES = (
    "004_connectors_schema.sql",
    "005_connectors_more_categories.sql",
    "006_embedding_models_schema.sql",
    "007_multitenant_schema.sql", "008_custom_roles_schema.sql", "009_scheduled_tasks_schema.sql",
    "011_tenant_unique_keys.sql", "012_account_owner.sql",
)


async def apply_startup_schema() -> None:
    conn = await get_connection()
    try:
        for name in STARTUP_SQL_FILES:
            await conn.execute((SQL_DIR / name).read_text(encoding="utf-8-sig"))
        await conn.execute("CREATE INDEX IF NOT EXISTS idx_flw_exec_logs_flow_created ON flw_execution_logs (flow_id, created_at DESC, id DESC)")
        await conn.execute("""
            UPDATE flw_execution_logs
            SET status = 'killed',
                payload = COALESCE(payload, '{}'::jsonb) || '{"error": "Execution killed due to backend restart"}'::jsonb
            WHERE status = 'running'
        """)
    finally:
        await conn.close()
    await import_legacy_model_connectors()


@asynccontextmanager
async def lifespan(app: FastAPI):
    import os as _os
    node_role = _os.getenv("LOADAI_NODE_ROLE", "controller").strip().lower()
    if node_role == "controller" and not _os.getenv("LOADAI_WORKER_GROUP"):
        _os.environ["LOADAI_WORKER_GROUP"] = "controller"
    await init_pool()
    stop_event = asyncio.Event()
    tasks = [asyncio.create_task(dispatcher_loop(stop_event))]
    if node_role in ("controller", "hybrid"):
        await apply_startup_schema()
    try:
        yield
    finally:
        stop_event.set()
        for _t in tasks:
            try:
                await _t
            except Exception:
                pass
        await close_pool()


app = FastAPI(
    title="LoadAI",
    description="Flow builder API: state flows, state templates, API registry and workflow components",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=APP_CONFIG["cors_origins"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Flow APIs (same URL prefixes the original frontend expects)
app.include_router(flows_router, prefix="/state-flows", tags=["State Flows"])
app.include_router(templates_router, prefix="/state-templates", tags=["State Templates"])
app.include_router(custom_apis_router, prefix="/custom-apis", tags=["API Registry"])
app.include_router(webhooks_router, prefix="/custom-apis", tags=["Webhooks"])
app.include_router(event_triggers_router, prefix="/custom-apis", tags=["Event Triggers"])
app.include_router(daemons_router)
app.include_router(workflow_components_router, prefix="/workflow-components", tags=["Workflow Components"])
app.include_router(connectors_router, prefix="/api/connectors", tags=["Connectors"])
app.include_router(models_router, prefix="/api/models", tags=["Embedding Models"])
app.include_router(filesystem_router, prefix="/api/filesystem", tags=["Filesystem"])
app.include_router(playground_router, prefix="/api/playground", tags=["Playground"])
app.include_router(mcp_client_router, prefix="/api/mcp", tags=["MCP Client"])
app.include_router(variables_router, prefix="/api/variables", tags=["Global Variables"])
app.include_router(auth_router)
app.include_router(org_admin_router)


@app.get("/")
async def root():
    return {"status": "ok", "message": "LoadAI is running"}


@app.get("/health")
async def health():
    """Liveness + DB check."""
    from core.database import get_connection

    conn = await get_connection()
    try:
        await conn.fetchval("SELECT 1")
        return {"status": "ok", "database": "up"}
    finally:
        await conn.close()

from pathlib import Path as _DistPath
from fastapi import HTTPException as _SPAHTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

FRONTEND_DIST = _DistPath(__file__).resolve().parents[1] / "frontend" / "dist"
if FRONTEND_DIST.is_dir():
    _assets_dir = FRONTEND_DIST / "assets"
    if _assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(_assets_dir)), name="frontend-assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa(full_path: str):
        if full_path.startswith(("api/", "auth/", "orgs/", "state-flows", "state-templates", "custom-apis", "workflow-components", "docs", "openapi.json", "health")):
            raise _SPAHTTPException(status_code=404, detail="Not found")
        candidate = (FRONTEND_DIST / full_path).resolve()
        if full_path and FRONTEND_DIST in candidate.parents and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(FRONTEND_DIST / "index.html"))
