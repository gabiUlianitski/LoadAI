from fastapi import APIRouter
from workers.event_watcher import EventPollRequest, poll_event_source

router = APIRouter()

@router.post("/poll-event")
async def poll_event_endpoint(req: EventPollRequest):
    return await poll_event_source(req)
