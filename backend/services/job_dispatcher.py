import asyncio
import json
import os
import socket
from typing import Any, Dict, Optional

import psutil
from core.database import get_connection

WORKER_ID = os.getenv("LOADAI_WORKER_ID", "").strip() or f"{socket.gethostname()}-{os.getpid()}"
NODE_ROLE = os.getenv("LOADAI_NODE_ROLE", "controller").strip().lower() or "controller"
_raw_group = os.getenv("LOADAI_WORKER_GROUP", "").strip()
WORKER_GROUP = _raw_group if _raw_group else ("controller" if NODE_ROLE == "controller" else "default")
MAX_CONCURRENT_JOBS = max(1, int(os.getenv("LOADAI_MAX_CONCURRENT_JOBS", "4") or "4"))
MAX_JOB_RUNTIME_MINUTES = max(1, int(os.getenv("LOADAI_MAX_JOB_MINUTES", "30") or "30"))
_slot_assignments: Dict[int, Optional[int]] = {s: None for s in range(1, MAX_CONCURRENT_JOBS + 1)}

def _count_active_slots() -> int:
    return sum(1 for v in _slot_assignments.values() if v is not None)

def _allocate_free_slot(job_id: int) -> Optional[int]:
    for s in range(1, MAX_CONCURRENT_JOBS + 1):
        if _slot_assignments.get(s) is None:
            _slot_assignments[s] = job_id
            return s
    return None

def _release_slot(slot_num: Optional[int], job_id: Optional[int] = None) -> None:
    if slot_num is not None and _slot_assignments.get(slot_num) == job_id:
        _slot_assignments[slot_num] = None
        return
    if job_id is not None:
        for s, jid in list(_slot_assignments.items()):
            if jid == job_id:
                _slot_assignments[s] = None


def get_current_worker_id() -> str:
    return WORKER_ID


async def ensure_queue_tables(conn=None) -> None:
    own = conn is None
    if own:
        conn = await get_connection()
    try:
        await conn.execute("""
            CREATE TABLE IF NOT EXISTS flw_worker_nodes (
                worker_id VARCHAR(160) PRIMARY KEY,
                hostname VARCHAR(160) NOT NULL,
                worker_group VARCHAR(80) NOT NULL DEFAULT 'default',
                cpu_percent DOUBLE PRECISION NOT NULL DEFAULT 0,
                memory_percent DOUBLE PRECISION NOT NULL DEFAULT 0,
                active_jobs INTEGER NOT NULL DEFAULT 0,
                max_concurrent_jobs INTEGER NOT NULL DEFAULT 4,
                status VARCHAR(32) NOT NULL DEFAULT 'online',
                last_heartbeat TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                started_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        """)
        await conn.execute("""
            CREATE TABLE IF NOT EXISTS flw_job_queue (
                id SERIAL PRIMARY KEY,
                flow_id INTEGER NOT NULL,
                flow_name VARCHAR(255) NOT NULL DEFAULT '',
                org_id VARCHAR(64),
                project_id VARCHAR(64),
                trigger_source VARCHAR(64) NOT NULL DEFAULT 'manual',
                trigger_detail TEXT NOT NULL DEFAULT '',
                target_worker VARCHAR(160),
                assigned_worker VARCHAR(160),
                priority INTEGER NOT NULL DEFAULT 5,
                status VARCHAR(32) NOT NULL DEFAULT 'pending',
                input_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
                execution_log_id INTEGER,
                error TEXT NOT NULL DEFAULT '',
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                assigned_at TIMESTAMPTZ,
                started_at TIMESTAMPTZ
            )
        """)
        await conn.execute("ALTER TABLE flw_job_queue ADD COLUMN IF NOT EXISTS slot_number INTEGER");
        await conn.execute("CREATE INDEX IF NOT EXISTS idx_flw_job_queue_status ON flw_job_queue (status, priority ASC, created_at ASC)")
        await conn.execute("CREATE INDEX IF NOT EXISTS idx_flw_job_queue_assigned ON flw_job_queue (status, assigned_worker, created_at ASC)")
    finally:
        if own:
            await conn.close()


async def update_worker_heartbeat() -> None:
    conn = await get_connection()
    try:
        await ensure_queue_tables(conn)
        cpu = float(psutil.cpu_percent(interval=None))
        mem = float(psutil.virtual_memory().percent)
        await conn.execute("""
            INSERT INTO flw_worker_nodes (
                worker_id, hostname, worker_group, cpu_percent, memory_percent,
                active_jobs, max_concurrent_jobs, status, last_heartbeat
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, 'online', NOW())
            ON CONFLICT (worker_id) DO UPDATE SET
                hostname = EXCLUDED.hostname,
                worker_group = EXCLUDED.worker_group,
                cpu_percent = EXCLUDED.cpu_percent,
                memory_percent = EXCLUDED.memory_percent,
                active_jobs = EXCLUDED.active_jobs,
                max_concurrent_jobs = EXCLUDED.max_concurrent_jobs,
                status = 'online',
                last_heartbeat = NOW()
        """, WORKER_ID, socket.gethostname(), WORKER_GROUP, cpu, mem, _count_active_slots(), MAX_CONCURRENT_JOBS)

        stale = await conn.fetch("""
            UPDATE flw_worker_nodes
            SET status = 'offline', active_jobs = 0
            WHERE status = 'online' AND last_heartbeat < NOW() - INTERVAL '15 seconds'
            RETURNING worker_id
        """)
        for sr in stale:
            await conn.execute("""
                UPDATE flw_job_queue
                SET status = 'pending', assigned_worker = NULL, assigned_at = NULL
                WHERE status = 'assigned' AND assigned_worker = $1 AND (target_worker IS NULL OR target_worker = '')
            """, sr["worker_id"])
        await conn.execute("""
            UPDATE flw_job_queue jq
            SET status = 'pending', assigned_worker = NULL, assigned_at = NULL
            FROM flw_worker_nodes wn
            WHERE jq.status = 'assigned'
              AND jq.assigned_worker = wn.worker_id
              AND wn.worker_group = 'controller'
              AND (jq.target_worker IS NULL OR jq.target_worker = '')
        """)
    except Exception as exc:
        print(f"[Dispatcher] Heartbeat error: {exc}", flush=True)
    finally:
        await conn.close()


async def enqueue_workflow_job(
    flow_id: int,
    trigger_source: str = "manual",
    trigger_detail: str = "",
    input_payload: Any = None,
    target_worker: Optional[str] = None,
    priority: int = 5,
    conn=None,
) -> Dict[str, Any]:
    own = conn is None
    if own:
        conn = await get_connection()
    try:
        await ensure_queue_tables(conn)
        row = await conn.fetchrow(
            "SELECT id, flow_name, org_id, project_id, COALESCE(properties, '{}'::jsonb) AS properties FROM flw_state_machine WHERE id = $1",
            flow_id,
        )
        if not row:
            raise ValueError(f"Workflow {flow_id} not found")
        props = row["properties"] if isinstance(row["properties"], dict) else json.loads(row["properties"] or "{}")
        eff_target = (target_worker or "").strip()
        if not eff_target or eff_target.lower() == "auto":
            wf_target = str(props.get("target_worker") or "").strip()
            eff_target = "" if wf_target.lower() in ("", "auto") else wf_target

        exec_log_id = await conn.fetchval(
            "INSERT INTO flw_execution_logs (flow_id, flow_name, status, log_level, storage_target, payload) VALUES ($1, $2, 'pending', 'normal', 'database', $3::jsonb) RETURNING id",
            flow_id, row["flow_name"], json.dumps({
                "trigger_source": trigger_source,
                "trigger_detail": f"{trigger_detail} | target={eff_target or 'auto'}".strip(" |"),
                "total_duration_ms": 0,
                "steps_executed": 0,
                "steps": [],
            }, default=str),
        )
        q_id = await conn.fetchval("""
            INSERT INTO flw_job_queue (
                flow_id, flow_name, org_id, project_id, trigger_source, trigger_detail,
                target_worker, priority, status, input_payload, execution_log_id
            )
            VALUES ($1, $2, $3, $4, $5, $6, NULLIF($7, ''), $8, 'pending', $9::jsonb, $10)
            RETURNING id
        """,
            flow_id, row["flow_name"], str(row["org_id"]) if row["org_id"] is not None else None, str(row["project_id"]) if row["project_id"] is not None else None,
            trigger_source, trigger_detail, eff_target, priority,
            json.dumps(input_payload or {}, default=str), exec_log_id,
        )
        print(f"[Queue] Enqueued job #{q_id} (Run #{exec_log_id}) -> '{row['flow_name']}' (#{flow_id}) | target={eff_target or 'AUTO'}", flush=True)
        try:
            await dispatch_pending_jobs()
        except Exception as _d_exc:
            print(f"[Queue] Immediate dispatch hint error: {_d_exc}", flush=True)
        return {"queue_id": q_id, "execution_log_id": exec_log_id, "flow_id": flow_id, "flow_name": row["flow_name"], "status": "pending", "target_worker": eff_target or "auto"}
    finally:
        if own:
            await conn.close()


async def dispatch_pending_jobs() -> int:
    conn = await get_connection()
    dispatched = 0
    try:
        await ensure_queue_tables(conn)
        workers = await conn.fetch("""
            SELECT w.worker_id, w.hostname, w.worker_group, w.cpu_percent, w.memory_percent, w.active_jobs, w.max_concurrent_jobs,
                   s.org_id AS owner_org_id, s.project_id AS owner_project_id
            FROM flw_worker_nodes w
            LEFT JOIN flw_server_instances s ON s.name = w.worker_id
            WHERE w.status = 'online' AND w.last_heartbeat >= NOW() - INTERVAL '15 seconds'
        """)
        if not workers:
            return 0

        worker_map = {w["worker_id"]: dict(w) for w in workers}
        pending = await conn.fetch("""
            SELECT id, flow_id, flow_name, org_id, project_id, target_worker
            FROM flw_job_queue
            WHERE status = 'pending'
            ORDER BY priority ASC, created_at ASC
            LIMIT 25
            FOR UPDATE SKIP LOCKED
        """)

        def _worker_matches_job(w: dict, job: Any) -> bool:
            w_org = str(w.get("owner_org_id") or "").strip()
            if not w_org:
                return True  # Platform-level shared worker
            j_org = str(job["org_id"] or "").strip()
            if w_org != j_org:
                return False
            w_proj = str(w.get("owner_project_id") or "").strip()
            j_proj = str(job["project_id"] or "").strip()
            return not w_proj or w_proj == j_proj

        for job in pending:
            explicit = str(job["target_worker"] or "").strip()
            chosen_id: Optional[str] = None
            reason = ""
            if explicit:
                w = worker_map.get(explicit)
                if w and _worker_matches_job(w, job) and int(w["active_jobs"]) < int(w["max_concurrent_jobs"]):
                    chosen_id = explicit
                    reason = f"explicit target override ({explicit})"
            else:
                eligible = [
                    w for w in worker_map.values()
                    if w.get("worker_group") != "controller"
                    and _worker_matches_job(w, job)
                    and int(w["active_jobs"]) < int(w["max_concurrent_jobs"])
                ]
                if eligible:
                    best = min(eligible, key=lambda w: (float(w["cpu_percent"]) * 0.5) + (float(w["memory_percent"]) * 0.3) + (int(w["active_jobs"]) * 10.0))
                    chosen_id = best["worker_id"]
                    score = (float(best["cpu_percent"]) * 0.5) + (float(best["memory_percent"]) * 0.3) + (int(best["active_jobs"]) * 10.0)
                    reason = f"least-loaded (score={score:.1f}, cpu={best['cpu_percent']:.0f}%, ram={best['memory_percent']:.0f}%)"

            if chosen_id:
                # Another process may have assigned it since the SELECT; only one update can win.
                won = await conn.fetchval("UPDATE flw_job_queue SET status = 'assigned', assigned_worker = $1, assigned_at = NOW() WHERE id = $2 AND status = 'pending' RETURNING id", chosen_id, job["id"])
                if won is None:
                    continue
                worker_map[chosen_id]["active_jobs"] = int(worker_map[chosen_id]["active_jobs"]) + 1
                dispatched += 1
                print(f"[Dispatcher] Assigned job #{job['id']} ('{job['flow_name']}') -> {chosen_id} [{reason}]", flush=True)
    except Exception as exc:
        print(f"[Dispatcher] Dispatch error: {exc}", flush=True)
    finally:
        await conn.close()
    return dispatched


async def _run_claimed_job(job: dict) -> None:
    from services.flow_executor import _execute_flow_by_id
    slot_num = job.get("slot_number")
    conn = await get_connection()
    try:
        payload_in = job["input_payload"] if isinstance(job["input_payload"], dict) else json.loads(job["input_payload"] or "{}")
        detail = str(job["trigger_detail"] or "")
        full_detail = f"{detail} | worker={WORKER_ID} | slot={slot_num}".strip(" |")
        res = await _execute_flow_by_id(conn, int(job["flow_id"]), payload_in, trigger_source=str(job["trigger_source"] or "manual"), trigger_detail=full_detail, existing_log_id=job.get("execution_log_id"))
        await conn.execute("DELETE FROM flw_job_queue WHERE id = $1", job["id"])
    except Exception as exc:
        try:
            if job.get("execution_log_id"):
                await conn.execute("UPDATE flw_execution_logs SET status = 'failed', payload = jsonb_set(COALESCE(payload, '{}'::jsonb), '{error}', to_jsonb(($1)::text), true) WHERE id = $2 AND status IN ('pending', 'running')", str(exc), int(job["execution_log_id"]))
            await conn.execute("DELETE FROM flw_job_queue WHERE id = $1", job["id"])
        except Exception:
            pass
    finally:
        _release_slot(slot_num, int(job["id"]))
        await conn.close()


async def claim_and_run_local_jobs() -> int:
    available_slots = max(0, MAX_CONCURRENT_JOBS - _count_active_slots())
    if available_slots <= 0:
        return 0
    conn = await get_connection()
    claimed_jobs = []
    try:
        rows = await conn.fetch("SELECT id, flow_id, flow_name, trigger_source, trigger_detail, input_payload, execution_log_id FROM flw_job_queue WHERE status = 'assigned' AND assigned_worker = $1 ORDER BY priority ASC, assigned_at ASC LIMIT $2 FOR UPDATE SKIP LOCKED", WORKER_ID, available_slots)
        for r in rows:
            sn = _allocate_free_slot(int(r["id"]))
            if sn is None:
                break
            won = await conn.fetchval("UPDATE flw_job_queue SET status = 'started', started_at = NOW(), slot_number = $2 WHERE id = $1 AND status = 'assigned' AND assigned_worker = $3 RETURNING id", r["id"], sn, WORKER_ID)
            if won is None:
                _release_slot(sn, int(r["id"]))
                continue
            jd = dict(r)
            jd["slot_number"] = sn
            claimed_jobs.append(jd)
    finally:
        await conn.close()
    for j in claimed_jobs:
        asyncio.create_task(_run_claimed_job(j))
    return len(claimed_jobs)


async def reap_stuck_jobs() -> int:
    conn = await get_connection()
    cleaned = 0
    try:
        await ensure_queue_tables(conn)
        dead = await conn.fetch("""
            DELETE FROM flw_job_queue
            WHERE status IN ('started', 'running')
              AND (assigned_worker IS NULL OR assigned_worker NOT IN (
                  SELECT worker_id FROM flw_worker_nodes WHERE status = 'online' AND last_heartbeat >= NOW() - INTERVAL '20 seconds'
              ))
            RETURNING id, execution_log_id
        """)
        for r in dead:
            cleaned += 1
            if r["execution_log_id"]:
                await conn.execute("UPDATE flw_execution_logs SET status = 'failed', payload = jsonb_set(COALESCE(payload, '{}'::jsonb), '{error}', to_jsonb(('Worker went offline while running job')::text), true) WHERE id = $1 AND status IN ('pending', 'running')", r["execution_log_id"])

        timed = await conn.fetch(f"""
            DELETE FROM flw_job_queue
            WHERE status IN ('started', 'running') AND started_at IS NOT NULL AND started_at < NOW() - INTERVAL '{MAX_JOB_RUNTIME_MINUTES} minutes'
            RETURNING id, execution_log_id
        """)
        for r in timed:
            cleaned += 1
            if r["execution_log_id"]:
                await conn.execute(f"UPDATE flw_execution_logs SET status = 'failed', payload = jsonb_set(COALESCE(payload, '{{}}'::jsonb), '{{error}}', to_jsonb(('Execution timed out after {MAX_JOB_RUNTIME_MINUTES}m')::text), true) WHERE id = $1 AND status IN ('pending', 'running')", r["execution_log_id"])

        stale = await conn.fetch("""
            SELECT id, target_worker, execution_log_id FROM flw_job_queue
            WHERE status = 'assigned' AND (assigned_at < NOW() - INTERVAL '60 seconds' OR assigned_worker NOT IN (
                SELECT worker_id FROM flw_worker_nodes WHERE status = 'online' AND last_heartbeat >= NOW() - INTERVAL '20 seconds'
            ))
        """)
        for r in stale:
            cleaned += 1
            if not r["target_worker"]:
                await conn.execute("UPDATE flw_job_queue SET status = 'pending', assigned_worker = NULL, assigned_at = NULL, slot_number = NULL WHERE id = $1", r["id"])
            else:
                await conn.execute("DELETE FROM flw_job_queue WHERE id = $1", r["id"])
                if r["execution_log_id"]:
                    await conn.execute("UPDATE flw_execution_logs SET status = 'failed', payload = jsonb_set(COALESCE(payload, '{}'::jsonb), '{error}', to_jsonb(('Target worker unavailable')::text), true) WHERE id = $1 AND status IN ('pending', 'running')", r["execution_log_id"])
    except Exception as exc:
        print(f"[Reaper] Error: {exc}", flush=True)
    finally:
        await conn.close()
    return cleaned


async def reconcile_orphaned_execution_logs() -> None:
    conn = await get_connection()
    try:
        await ensure_queue_tables(conn)
        await reap_stuck_jobs()
        await conn.execute("""
            UPDATE flw_execution_logs el
            SET status = 'failed',
                payload = jsonb_build_object('error', 'Interrupted by server restart') || COALESCE(el.payload, '{}'::jsonb)
            WHERE el.status IN ('pending', 'running')
              AND el.created_at < NOW() - INTERVAL '15 seconds'
              AND NOT EXISTS (SELECT 1 FROM flw_job_queue jq WHERE jq.execution_log_id = el.id)
        """)
    finally:
        await conn.close()


async def dispatcher_loop(stop_event: asyncio.Event) -> None:
    if NODE_ROLE in ("controller", "hybrid"):
        try:
            await reconcile_orphaned_execution_logs()
        except Exception as exc:
            # Cleanup of old runs must never stop job dispatching.
            print(f"[Dispatcher] Startup cleanup error: {exc}", flush=True)
    tick = 0
    while not stop_event.is_set():
        try:
            await update_worker_heartbeat()
            if NODE_ROLE in ("controller", "hybrid"):
                await dispatch_pending_jobs()
            tick += 1
            if tick % 15 == 0:
                await reap_stuck_jobs()
            if NODE_ROLE != "controller":
                await claim_and_run_local_jobs()
        except Exception as exc:
            print(f"[Dispatcher] Loop error: {exc}", flush=True)
        try:
            await asyncio.wait_for(stop_event.wait(), timeout=1.0)
        except asyncio.TimeoutError:
            pass
