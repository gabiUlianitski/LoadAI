from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from core.auth import OrgContext, ProjectContext, get_current_project
from core.database import get_connection
from core.permissions import Permission
from services.daemon_service import ensure_daemon_tables

router = APIRouter(prefix="/orgs/{org_id}", tags=["Project Daemons"])

def _require_admin(ctx: OrgContext) -> None:
    if not ctx.has_permission(Permission.ORG_USERS_MANAGE):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin permission required")

class DaemonConfigUpdate(BaseModel):
    enabled: bool = True
    poll_seconds: int = Field(default=5, ge=1, le=86400)

@router.get("/projects/{project_id}/daemons")
async def get_project_daemons(project_id: str, worker_id: str = "FirstInstance", ctx: ProjectContext = Depends(get_current_project)):
    pid, wid = ctx.project_id, (worker_id or "FirstInstance").strip()
    conn = await get_connection()
    try:
        await ensure_daemon_tables(conn)
        for dname in ("scheduler", "events"):
            await conn.execute("""
                INSERT INTO flw_project_daemons (org_id, project_id, worker_id, daemon_name, enabled, poll_seconds)
                VALUES ($1, $2, $3, $4, TRUE, 5)
                ON CONFLICT (worker_id, project_id, daemon_name) DO NOTHING
            """, ctx.org_id, pid, wid, dname)
        cfgs = await conn.fetch("SELECT daemon_name, enabled, poll_seconds, last_tick_at FROM flw_project_daemons WHERE project_id = $1 AND worker_id = $2 ORDER BY daemon_name", pid, wid)
        sched_logs = await conn.fetch("SELECT id, status, items_checked, items_triggered, duration_ms, details, executed_at FROM flw_daemon_logs WHERE project_id = $1 AND worker_id = $2 AND daemon_name = 'scheduler' ORDER BY executed_at DESC LIMIT 30", pid, wid)
        event_logs = await conn.fetch("SELECT id, status, items_checked, items_triggered, duration_ms, details, executed_at FROM flw_daemon_logs WHERE project_id = $1 AND worker_id = $2 AND daemon_name = 'events' ORDER BY executed_at DESC LIMIT 30", pid, wid)
    finally:
        await conn.close()
    _ser = lambda r: {"id": r["id"], "status": r["status"], "items_checked": r["items_checked"], "items_triggered": r["items_triggered"], "duration_ms": r["duration_ms"], "details": r["details"], "executed_at": r["executed_at"].isoformat() if r["executed_at"] else None}
    daemons = {c["daemon_name"]: {"daemon_name": c["daemon_name"], "enabled": bool(c["enabled"]), "poll_seconds": int(c["poll_seconds"] or 5), "last_tick_at": c["last_tick_at"].isoformat() if c["last_tick_at"] else None} for c in cfgs}
    return {"project_id": project_id, "worker_id": wid, "daemons": daemons, "logs": {"scheduler": [_ser(r) for r in sched_logs], "events": [_ser(r) for r in event_logs]}}

@router.put("/projects/{project_id}/daemons/{daemon_name}")
async def update_project_daemon(project_id: str, daemon_name: str, body: DaemonConfigUpdate, worker_id: str = "FirstInstance", ctx: ProjectContext = Depends(get_current_project)):
    _require_admin(ctx)
    if daemon_name not in ("scheduler", "events"):
        raise HTTPException(status_code=400, detail="Unknown daemon name")
    pid, wid = ctx.project_id, (worker_id or "FirstInstance").strip()
    conn = await get_connection()
    try:
        await ensure_daemon_tables(conn)
        await conn.execute("""
            INSERT INTO flw_project_daemons (org_id, project_id, worker_id, daemon_name, enabled, poll_seconds, updated_at)
            VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)
            ON CONFLICT (worker_id, project_id, daemon_name) DO UPDATE SET
                enabled = EXCLUDED.enabled, poll_seconds = EXCLUDED.poll_seconds, updated_at = CURRENT_TIMESTAMP
        """, ctx.org_id, pid, wid, daemon_name, body.enabled, body.poll_seconds)
    finally:
        await conn.close()
    return {"saved": True, "worker_id": wid, "daemon_name": daemon_name, "enabled": body.enabled, "poll_seconds": body.poll_seconds}

@router.post("/projects/{project_id}/daemons/{daemon_name}/run-now")
async def run_project_daemon_now(project_id: str, daemon_name: str, worker_id: str = "FirstInstance", ctx: ProjectContext = Depends(get_current_project)):
    _require_admin(ctx)
    if daemon_name not in ("scheduler", "events"):
        raise HTTPException(status_code=400, detail="Unknown daemon name")
    pid, wid = ctx.project_id, (worker_id or "FirstInstance").strip()
    if daemon_name == "scheduler":
        from core.scheduler import run_scheduler_tick_for_project
        return await run_scheduler_tick_for_project(pid, ctx.org_id, force=True, worker_id=wid)
    from workers.event_watcher import run_event_tick_for_project
    return await run_event_tick_for_project(pid, ctx.org_id, force=True, worker_id=wid)

@router.delete("/projects/{project_id}/daemons/{daemon_name}/logs")
async def clear_project_daemon_logs(project_id: str, daemon_name: str, worker_id: str = "FirstInstance", ctx: ProjectContext = Depends(get_current_project)):
    _require_admin(ctx)
    pid, wid = ctx.project_id, (worker_id or "FirstInstance").strip()
    conn = await get_connection()
    try:
        await ensure_daemon_tables(conn)
        await conn.execute("DELETE FROM flw_daemon_logs WHERE project_id = $1 AND worker_id = $2 AND daemon_name = $3", pid, wid, daemon_name)
    finally:
        await conn.close()
    return {"cleared": True}
