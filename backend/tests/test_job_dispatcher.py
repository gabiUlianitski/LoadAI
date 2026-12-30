"""The job queue on the main server: it must survive startup and assign each job exactly once."""
import asyncio

import pytest_asyncio

import services.job_dispatcher as jd

WORKER = "test-dispatch-worker"


@pytest_asyncio.fixture
async def queue(alice, db):
    """Empty queue plus a helper that adds a pending job."""
    await jd.ensure_queue_tables(db)
    await db.execute("DELETE FROM flw_job_queue")
    await db.execute("DELETE FROM flw_worker_nodes")
    flow_id = await alice.create_flow("Queued")

    async def add_job():
        return await jd.enqueue_workflow_job(flow_id)

    yield flow_id, add_job
    await db.execute("DELETE FROM flw_job_queue")
    await db.execute("DELETE FROM flw_worker_nodes")


async def add_worker(db):
    await db.execute(
        "INSERT INTO flw_worker_nodes (worker_id, hostname, worker_group) VALUES ($1, 'test', 'default')", WORKER
    )


async def test_waiting_job_is_assigned_when_a_worker_appears(queue, db, monkeypatch):
    _, add_job = queue
    job = await add_job()
    assert await db.fetchval("SELECT status FROM flw_job_queue WHERE id = $1", job["queue_id"]) == "pending"

    monkeypatch.setattr(jd, "NODE_ROLE", "controller")
    stop = asyncio.Event()
    loop_task = asyncio.create_task(jd.dispatcher_loop(stop))
    try:
        await add_worker(db)
        for _ in range(50):
            row = await db.fetchrow("SELECT status, assigned_worker FROM flw_job_queue WHERE id = $1", job["queue_id"])
            if row["status"] == "assigned" or loop_task.done():
                break
            await asyncio.sleep(0.1)
    finally:
        stop.set()
        await loop_task
    assert (row["status"], row["assigned_worker"]) == ("assigned", WORKER)


async def test_dispatching_continues_when_startup_cleanup_fails(queue, monkeypatch):
    async def broken():
        raise RuntimeError("cleanup failed")

    monkeypatch.setattr(jd, "NODE_ROLE", "controller")
    monkeypatch.setattr(jd, "reconcile_orphaned_execution_logs", broken)
    stop = asyncio.Event()
    stop.set()
    await jd.dispatcher_loop(stop)


async def test_startup_marks_only_interrupted_runs_as_failed(queue, db):
    flow_id, add_job = queue
    queued = await add_job()
    insert = "INSERT INTO flw_execution_logs (flow_id, status, payload, created_at) VALUES ($1, $2, $3::jsonb, NOW() - INTERVAL '1 hour') RETURNING id"
    interrupted = await db.fetchval(insert, flow_id, "running", '{"steps": []}')
    finished = await db.fetchval(insert, flow_id, "completed", "{}")
    await db.execute("UPDATE flw_execution_logs SET created_at = NOW() - INTERVAL '1 hour' WHERE id = $1", queued["execution_log_id"])

    await jd.reconcile_orphaned_execution_logs()

    async def state(log_id):
        return tuple(await db.fetchrow("SELECT status, payload->>'error' FROM flw_execution_logs WHERE id = $1", log_id))

    assert await state(interrupted) == ("failed", "Interrupted by server restart")
    assert await state(finished) == ("completed", None)
    assert await state(queued["execution_log_id"]) == ("pending", None)


async def test_two_dispatchers_assign_a_job_once(queue, db):
    _, add_job = queue
    await add_job()
    await add_worker(db)
    assigned = await asyncio.gather(*(jd.dispatch_pending_jobs() for _ in range(5)))
    assert sum(assigned) == 1


async def test_two_claims_start_a_job_once(queue, db, monkeypatch):
    _, add_job = queue
    job = await add_job()
    await db.execute(
        "UPDATE flw_job_queue SET status = 'assigned', assigned_worker = $1, assigned_at = NOW() WHERE id = $2",
        jd.WORKER_ID, job["queue_id"],
    )
    started = []

    async def fake_run(claimed):
        started.append(claimed["id"])
        jd._release_slot(claimed["slot_number"], int(claimed["id"]))

    monkeypatch.setattr(jd, "_run_claimed_job", fake_run)
    claimed = await asyncio.gather(*(jd.claim_and_run_local_jobs() for _ in range(3)))
    await asyncio.sleep(0)
    assert sum(claimed) == 1
    assert started == [job["queue_id"]]
    assert jd._count_active_slots() == 0
