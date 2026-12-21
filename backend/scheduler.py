import asyncio
import json
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional
from zoneinfo import ZoneInfo

from database import get_connection

DAY_NAME_TO_WEEKDAY = {
    "sunday": 6, "monday": 0, "tuesday": 1, "wednesday": 2,
    "thursday": 3, "friday": 4, "saturday": 5,
}


def _parse_hhmm(val: str, fallback_h: int = 9, fallback_m: int = 0) -> tuple[int, int]:
    try:
        parts = str(val).strip().split(":")
        return max(0, min(23, int(parts[0]))), max(0, min(59, int(parts[1])))
    except Exception:
        return fallback_h, fallback_m


def compute_next_run(
    frequency: str,
    day_of_week: str | None = "Monday",
    hour: int | None = 9,
    minute: int | None = 0,
    tz_name: str = "Asia/Jerusalem",
    now_utc: Optional[datetime] = None,
    schedule_config: Optional[Dict[str, Any]] = None,
) -> datetime:
    now_utc = now_utc or datetime.now(timezone.utc)
    try:
        tz = ZoneInfo(tz_name or "Asia/Jerusalem")
    except Exception:
        tz = timezone.utc

    local_now = now_utc.astimezone(tz)
    freq = (frequency or "daily").strip().lower()
    cfg = schedule_config or {}
    h_def = max(0, min(23, int(hour if hour is not None else 9)))
    m_def = max(0, min(59, int(minute if minute is not None else 0)))

    if freq == "minutely":
        return (local_now.replace(second=0, microsecond=0) + timedelta(minutes=1)).astimezone(timezone.utc)

    if freq == "hourly":
        raw_mins = cfg.get("schedule_minutes")
        mins = sorted({max(0, min(59, int(x))) for x in raw_mins}) if isinstance(raw_mins, list) and raw_mins else [m_def]
        base = local_now.replace(second=0, microsecond=0)
        for hour_offset in (0, 1):
            for m in mins:
                cand = (base + timedelta(hours=hour_offset)).replace(minute=m)
                if cand > local_now:
                    return cand.astimezone(timezone.utc)
        return (base + timedelta(hours=1)).replace(minute=mins[0]).astimezone(timezone.utc)

    raw_times = cfg.get("schedule_times")
    time_pairs = sorted({_parse_hhmm(t, h_def, m_def) for t in raw_times}) if isinstance(raw_times, list) and raw_times else [(h_def, m_def)]

    if freq == "weekly":
        raw_days = cfg.get("schedule_days")
        day_list = raw_days if isinstance(raw_days, list) and raw_days else [day_of_week or "Monday"]
        target_wds = {DAY_NAME_TO_WEEKDAY.get(str(d).strip().lower(), 0) for d in day_list}
        for day_offset in range(8):
            day_dt = local_now + timedelta(days=day_offset)
            if day_dt.weekday() in target_wds:
                for hh, mm in time_pairs:
                    cand = day_dt.replace(hour=hh, minute=mm, second=0, microsecond=0)
                    if cand > local_now:
                        return cand.astimezone(timezone.utc)

    for day_offset in (0, 1):
        day_dt = local_now + timedelta(days=day_offset)
        for hh, mm in time_pairs:
            cand = day_dt.replace(hour=hh, minute=mm, second=0, microsecond=0)
            if cand > local_now:
                return cand.astimezone(timezone.utc)
    return (local_now + timedelta(days=1)).replace(hour=h_def, minute=m_def, second=0, microsecond=0).astimezone(timezone.utc)


async def _run_due_task(task: dict) -> None:
    conn = await get_connection()
    status = "completed"
    try:
        res = await _execute_flow_by_id(
            conn,
            int(task["flow_id"]),
            {"scheduled_at": datetime.now(timezone.utc).isoformat()},
            trigger_source="schedule",
            trigger_detail=str(task.get("cron_expr") or ""),
        )
        if isinstance(res, dict) and res.get("status") == "failed":
            status = "failed"
    except Exception as exc:
        status = "failed"
        print(f"[Scheduler] Flow {task.get('flow_id')} execution error: {exc}")
    finally:
        try:
            await conn.execute(
                "UPDATE flw_scheduled_tasks SET last_status = $1, updated_at = NOW() WHERE id = $2",
                status,
                task["id"],
            )
        except Exception:
            pass
        await conn.close()


async def scheduler_loop(stop_event: asyncio.Event, poll_seconds: int = 15) -> None:
    print(f"[Scheduler] Daemon started (polling every {poll_seconds}s)")
    while not stop_event.is_set():
        try:
            conn = await get_connection()
            try:
                due_rows = await conn.fetch(
                    "SELECT * FROM flw_scheduled_tasks WHERE enabled = TRUE AND next_run_at <= NOW() ORDER BY next_run_at ASC"
                )
                for r in due_rows:
                    task = dict(r)
                    next_dt = compute_next_run(
                        task.get("frequency", "daily"),
                        task.get("day_of_week") or "Monday",
                        int(task["hour"]) if task.get("hour") is not None else 9,
                        int(task["minute"]) if task.get("minute") is not None else 0,
                        task.get("timezone") or "Asia/Jerusalem",
                    )
                    claimed = await conn.fetchval(
                        "UPDATE flw_scheduled_tasks SET next_run_at = $1, last_run_at = NOW(), last_status = 'running', updated_at = NOW() WHERE id = $2 AND next_run_at <= NOW() RETURNING id",
                        next_dt,
                        task["id"],
                    )
                    if claimed:
                        asyncio.create_task(_run_due_task(task))
            finally:
                await conn.close()
        except Exception as exc:
            print(f"[Scheduler] Poll error: {exc}")

        try:
            await asyncio.wait_for(stop_event.wait(), timeout=poll_seconds)
        except asyncio.TimeoutError:
            pass
    print("[Scheduler] Daemon stopped")
