from fastapi import APIRouter, Depends, HTTPException
from core.auth import ProjectContext, require_permission
from core.database import get_connection
from workers.event_watcher import EventPollRequest, poll_event_source

router = APIRouter()

@router.post("/poll-event")
async def poll_event_endpoint(req: EventPollRequest, ctx: ProjectContext = Depends(require_permission("flows:run"))):
    conn = await get_connection()
    try:
        if req.flow_id and not await conn.fetchval(
            "SELECT 1 FROM flw_state_machine WHERE id = $1 AND org_id = $2 AND project_id = $3",
            req.flow_id, ctx.org_id, ctx.project_id,
        ):
            raise HTTPException(status_code=404, detail="Flow not found")
    finally:
        await conn.close()
    return await poll_event_source(req, ctx.org_id, ctx.project_id)
