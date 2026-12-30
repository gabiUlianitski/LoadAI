import sys
from datetime import datetime

import os, shutil
from pathlib import Path

class _TimestampedStream:
    def __init__(self, stream):
        self._stream = stream
        self._at_line_start = True
        self._log_path = os.getenv("LOADAI_LOG_FILE_PATH", "").strip()
        try:
            self._max_bytes = max(0, int(float(os.getenv("LOADAI_LOG_MAX_MB", "10") or "10") * 1024 * 1024))
        except Exception:
            self._max_bytes = 10 * 1024 * 1024
        self._writes_since_check = 0

    def _maybe_rotate(self):
        if not self._log_path or self._max_bytes <= 0:
            return
        self._writes_since_check += 1
        if self._writes_since_check < 25:
            return
        self._writes_since_check = 0
        try:
            lp = Path(self._log_path)
            if lp.exists() and lp.stat().st_size >= self._max_bytes:
                ts = datetime.now().strftime("%Y%m%d_%H%M%S")
                rotated = lp.with_name(f"{lp.stem}_{ts}{lp.suffix}")
                self._stream.flush()
                shutil.copy2(lp, rotated)
                with open(lp, "w", encoding="utf-8"):
                    pass
                self._stream.write(f"[{datetime.now().strftime('%Y-%m-%d %H:%M:%S.%f')[:-3]}] [LogRotate] Rotated log to {rotated.name}\n")
                self._stream.flush()
        except Exception:
            pass

    def write(self, data):
        if not data:
            return 0
        out = []
        for part in data.splitlines(keepends=True):
            if self._at_line_start and part.strip():
                ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]
                out.append(f"[{ts}] {part}")
            else:
                out.append(part)
            self._at_line_start = part.endswith(("\n", "\r"))
        res = self._stream.write("".join(out))
        self._stream.flush()
        self._maybe_rotate()
        return res

    def flush(self):
        self._stream.flush()

    def __getattr__(self, name):
        return getattr(self._stream, name)

if not isinstance(sys.stdout, _TimestampedStream):
    sys.stdout = _TimestampedStream(sys.stdout)
if not isinstance(sys.stderr, _TimestampedStream):
    sys.stderr = _TimestampedStream(sys.stderr)

"""
LoadAI - Lightweight Dedicated Worker Process
Loads ONLY the database pool, worker heartbeat, and workflow execution engine.
"""
import asyncio
import os
import signal

os.environ["LOADAI_NODE_ROLE"] = "worker"

from core.database import close_pool, init_pool
from core.scheduler import scheduler_loop
from services.job_dispatcher import WORKER_GROUP, WORKER_ID, dispatcher_loop
from workers.event_watcher import event_watcher_loop


async def run_worker() -> None:
    await init_pool()
    stop_event = asyncio.Event()

    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop_event.set)
        except NotImplementedError:
            pass

    from core.database import get_connection
    c = await get_connection()
    try:
        stale = await c.fetch("DELETE FROM flw_job_queue WHERE assigned_worker = $1 AND status IN ('started', 'running') RETURNING id, execution_log_id", WORKER_ID)
        for s in stale:
            if s.get("execution_log_id"):
                await c.execute("UPDATE flw_execution_logs SET status = 'failed', payload = jsonb_set(COALESCE(payload, '{}'::jsonb), '{error}', to_jsonb('Worker restarted'::text), true) WHERE id = $1 AND status IN ('pending', 'running')", s["execution_log_id"])
        if stale:
            print(f"[WorkerBoot] Cleaned {len(stale)} leftover job(s) from prior run of '{WORKER_ID}'", flush=True)
    finally:
        await c.close()
    print(f"[WorkerBoot] Lightweight worker '{WORKER_ID}'  (group={WORKER_GROUP}) online ? zero web/scheduler overhead.", flush=True)
    worker_tasks = [
        asyncio.create_task(dispatcher_loop(stop_event)),
        asyncio.create_task(scheduler_loop(stop_event, poll_seconds=5)),
        asyncio.create_task(event_watcher_loop(stop_event, poll_seconds=5)),
    ]
    try:
        await asyncio.gather(*worker_tasks)
    finally:
        stop_event.set()
        await close_pool()
        print(f"[WorkerBoot] Worker '{WORKER_ID}' shut down cleanly.", flush=True)


if __name__ == "__main__":
    try:
        asyncio.run(run_worker())
    except KeyboardInterrupt:
        pass
