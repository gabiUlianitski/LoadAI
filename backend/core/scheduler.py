import os
import asyncio
import json
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional
from zoneinfo import ZoneInfo

from core.database import get_connection
from services.flow_executor import _execute_flow_by_id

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
    if isinstance(schedule_config, str):
        try:
            schedule_config = json.loads(schedule_config)
        except Exception:
            schedule_config = {}
    if not isinstance(schedule_config, dict):
        schedule_config = {}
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
        if isinstance(res, dict) and (res.get("status") == "failed" or res.get("success") is False):
            status = "failed"
    except Exception as exc:
        status = "failed"
        print(f"[Scheduler] Flow {task.get('flow_id')} execution error: {exc}")
        try:
            await conn.execute(
                "INSERT INTO flw_execution_logs (flow_id, flow_name, status, log_level, storage_target, payload) VALUES ($1, $2, 'failed', 'normal', 'database', $3::jsonb)",
                int(task["flow_id"]),
                str(task.get("flow_name") or f"Flow #{task.get('flow_id')}"),
                json.dumps({"trigger_source": "schedule", "trigger_detail": str(task.get("cron_expr") or ""), "error": str(exc), "steps": []}),
            )
        except Exception:
            pass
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


async def run_scheduler_tick_for_project(project_id, org_id=None, force: bool = False, worker_id: str | None = None) -> dict:
    import time
    from services.daemon_service import ensure_daemon_tables
    t0 = time.monotonic()
    conn = await get_connection()
    checked = 0
    triggered = 0
    status = "completed"
    details = ""
    try:
        await ensure_daemon_tables(conn)
        cfg = await conn.fetchrow("SELECT enabled, poll_seconds, last_tick_at FROM flw_project_daemons WHERE project_id = $1 AND worker_id = $2 AND daemon_name = 'scheduler'", project_id, (worker_id or os.getenv('LOADAI_WORKER_ID', 'FirstInstance')))
        if cfg and not cfg["enabled"] and not force:
            return {"skipped": True, "reason": "disabled"}
        poll_sec = int(cfg["poll_seconds"]) if cfg and cfg["poll_seconds"] else 5
        if cfg and cfg["last_tick_at"] and not force:
            elapsed = await conn.fetchval("SELECT EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - $1))", cfg["last_tick_at"])
            if elapsed is not None and float(elapsed) < poll_sec:
                return {"skipped": True, "reason": "interval_not_elapsed"}
        due_rows = await conn.fetch("SELECT * FROM flw_scheduled_tasks WHERE project_id = $1 AND enabled = TRUE AND next_run_at <= NOW() ORDER BY next_run_at ASC", project_id)
        checked = len(due_rows)
        for r in due_rows:
            task = dict(r)
            next_dt = compute_next_run(task.get("frequency", "daily"), task.get("day_of_week") or "Monday", int(task["hour"]) if task.get("hour") is not None else 9, int(task["minute"]) if task.get("minute") is not None else 0, task.get("timezone") or "Asia/Jerusalem", schedule_config=task.get("schedule_config"))
            claimed = await conn.fetchval("UPDATE flw_scheduled_tasks SET next_run_at = $1, last_run_at = NOW(), last_status = 'running', updated_at = NOW() WHERE id = $2 AND next_run_at <= NOW() RETURNING id", next_dt, task["id"])
            if claimed:
                triggered += 1
                from services.job_dispatcher import enqueue_workflow_job
                await enqueue_workflow_job(int(task['flow_id']), trigger_source='schedule', trigger_detail=str(task.get('cron_expr') or ''), input_payload={'scheduled_at': datetime.now(timezone.utc).isoformat()}, conn=conn)
        details = f"Checked {checked} due task(s), triggered {triggered}" if checked else "No scheduled tasks due"
        await conn.execute("INSERT INTO flw_project_daemons (org_id, project_id, worker_id, daemon_name, enabled, poll_seconds, last_tick_at) VALUES (COALESCE($1, (SELECT org_id FROM projects WHERE id = $2)), $2, $3, 'scheduler', TRUE, 5, CURRENT_TIMESTAMP) ON CONFLICT (worker_id, project_id, daemon_name) DO UPDATE SET last_tick_at = CURRENT_TIMESTAMP", org_id, project_id, (worker_id or os.getenv('LOADAI_WORKER_ID', 'FirstInstance')))
    except Exception as exc:
        status = "failed"
        details = str(exc)
    finally:
        dur_ms = int((time.monotonic() - t0) * 1000)
        if triggered > 0 or status == "failed" or force:
            try:
                await conn.execute("INSERT INTO flw_daemon_logs (org_id, project_id, worker_id, daemon_name, status, items_checked, items_triggered, duration_ms, details) VALUES (COALESCE($1, (SELECT org_id FROM projects WHERE id = $2)), $2, $8, 'scheduler', $3, $4, $5, $6, $7)", org_id, project_id, status, checked, triggered, dur_ms, details, (worker_id or os.getenv('LOADAI_WORKER_ID', 'FirstInstance')))
            except Exception:
                pass
        await conn.close()
    return {"status": status, "checked": checked, "triggered": triggered, "duration_ms": dur_ms, "details": details}


async def scheduler_loop(stop_event: asyncio.Event, poll_seconds: int = 5) -> None:
    while not stop_event.is_set():
        try:
            conn = await get_connection()
            try:
                target_pid = os.getenv("LOADAI_PROJECT_ID", "").strip()
                if target_pid:
                    projs = await conn.fetch("SELECT id, org_id FROM projects WHERE id::text = $1", target_pid)
                else:
                    projs = await conn.fetch("SELECT id, org_id FROM projects")
            finally:
                await conn.close()
            for pr in projs:
                await run_scheduler_tick_for_project(pr["id"], pr["org_id"], force=False)
        except Exception as exc:
            print(f"[Scheduler] Poll error: {exc}")
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=2)
        except asyncio.TimeoutError:
            pass
