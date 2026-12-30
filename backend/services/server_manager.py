import asyncio
import json
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import psutil
import core.config as config
from core.database import get_connection
from services.job_dispatcher import ensure_queue_tables

BACKEND_DIR = Path(__file__).resolve().parent.parent

async def ensure_server_instances_table(conn=None) -> None:
    own = conn is None
    if own:
        conn = await get_connection()
    try:
        await ensure_queue_tables(conn)
        await conn.execute("""
            CREATE TABLE IF NOT EXISTS flw_server_instances (
                id SERIAL PRIMARY KEY,
                org_id VARCHAR(64),
                name VARCHAR(120) UNIQUE NOT NULL,
                runtime_type VARCHAR(32) NOT NULL DEFAULT 'local',
                host VARCHAR(160) NOT NULL DEFAULT '127.0.0.1',
                port INTEGER NOT NULL DEFAULT 8001,
                worker_group VARCHAR(80) NOT NULL DEFAULT 'default',
                memory_limit_mb INTEGER NOT NULL DEFAULT 2048,
                max_concurrent_jobs INTEGER NOT NULL DEFAULT 4,
                docker_image VARCHAR(255) NOT NULL DEFAULT 'loadai-backend:latest',
                log_file_path TEXT NOT NULL DEFAULT '',
                env_verified BOOLEAN NOT NULL DEFAULT FALSE,
                env_report JSONB NOT NULL DEFAULT '{}'::jsonb,
                extra_args TEXT NOT NULL DEFAULT '',
                desired_state VARCHAR(32) NOT NULL DEFAULT 'stopped',
                pid INTEGER,
                container_id VARCHAR(128),
                last_error TEXT NOT NULL DEFAULT '',
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        """)
        await conn.execute("ALTER TABLE flw_server_instances ADD COLUMN IF NOT EXISTS project_id VARCHAR(64)")
        await conn.execute("""UPDATE flw_server_instances s SET project_id = (SELECT p.id::text FROM projects p WHERE p.org_id::text = s.org_id ORDER BY p.created_at ASC LIMIT 1) WHERE s.project_id IS NULL OR s.project_id = ''""")
        await conn.execute("ALTER TABLE flw_server_instances ADD COLUMN IF NOT EXISTS log_file_path TEXT NOT NULL DEFAULT ''")
        await conn.execute("ALTER TABLE flw_server_instances ADD COLUMN IF NOT EXISTS env_verified BOOLEAN NOT NULL DEFAULT FALSE")
        await conn.execute("ALTER TABLE flw_server_instances ADD COLUMN IF NOT EXISTS env_report JSONB NOT NULL DEFAULT '{}'::jsonb")
    finally:
        if own:
            await conn.close()

def _custom_log_path_allowed() -> bool:
    # The log can be read in the browser, so a free path would expose any file on a shared server.
    return os.getenv("DEPLOYMENT_MODE", getattr(config, "DEPLOYMENT_MODE", "self_hosted")).lower() == "self_hosted"

def _resolve_log_path(inst: Dict[str, Any]) -> Path:
    custom = str(inst.get("log_file_path") or "").strip() if _custom_log_path_allowed() else ""
    if custom:
        p = Path(custom)
        return p if p.is_absolute() else (BACKEND_DIR / p)
    return BACKEND_DIR / "logs" / f"worker_{inst['name']}.log"

def _is_pid_alive(pid: Optional[int]) -> bool:
    if not pid or pid <= 0:
        return False
    try:
        p = psutil.Process(pid)
        return p.is_running() and p.status() != psutil.STATUS_ZOMBIE
    except Exception:
        return False

async def list_server_instances(org_id: str, project_id: Optional[str] = None) -> List[Dict[str, Any]]:
    conn = await get_connection()
    try:
        await ensure_server_instances_table(conn)
        if project_id:
            rows = await conn.fetch("""
                SELECT s.*, p.name AS project_name, w.cpu_percent, w.memory_percent, w.active_jobs,
                       w.status AS worker_status, w.last_heartbeat
                FROM flw_server_instances s
                LEFT JOIN projects p ON p.id::text = s.project_id
                LEFT JOIN flw_worker_nodes w ON w.worker_id = s.name
                WHERE s.org_id = $1 AND s.project_id = $2
                ORDER BY s.id ASC
            """, org_id, str(project_id))
        else:
            rows = await conn.fetch("""
                SELECT s.*, p.name AS project_name, w.cpu_percent, w.memory_percent, w.active_jobs,
                       w.status AS worker_status, w.last_heartbeat
                FROM flw_server_instances s
                LEFT JOIN projects p ON p.id::text = s.project_id
                LEFT JOIN flw_worker_nodes w ON w.worker_id = s.name
                WHERE s.org_id = $1
                ORDER BY s.id ASC
            """, org_id)
        out: List[Dict[str, Any]] = []
        for r in rows:
            item = dict(r)
            if isinstance(item.get("env_report"), str):
                try:
                    item["env_report"] = json.loads(item["env_report"])
                except Exception:
                    item["env_report"] = {}
            alive = _is_pid_alive(item.get("pid")) if item.get("runtime_type") == "local" else (item.get("worker_status") == "online")
            if item.get("runtime_type") == "local" and item.get("pid") and not alive and item.get("desired_state") == "running":
                await conn.execute("UPDATE flw_server_instances SET desired_state = 'stopped', pid = NULL, updated_at = NOW() WHERE id = $1", item["id"])
                item["desired_state"] = "stopped"
                item["pid"] = None
            item["is_alive"] = bool(alive or item.get("worker_status") == "online")
            item["resolved_log_path"] = str(_resolve_log_path(item))
            item["last_heartbeat"] = item["last_heartbeat"].isoformat() if item["last_heartbeat"] else None
            item["created_at"] = item["created_at"].isoformat() if item["created_at"] else None
            item["updated_at"] = item["updated_at"].isoformat() if item["updated_at"] else None
            out.append(item)
        return out
    finally:
        await conn.close()


async def update_server_instance(instance_id: int, payload: Dict[str, Any]) -> Dict[str, Any]:
    conn = await get_connection()
    try:
        await ensure_server_instances_table(conn)
        row = await conn.fetchrow("SELECT * FROM flw_server_instances WHERE id = $1", instance_id)
        if not row:
            raise ValueError("Server instance not found")
        cur = dict(row)
        name = str(payload.get("name") or cur["name"]).strip()
        runtime_type = str(payload.get("runtime_type") or cur["runtime_type"]).strip().lower()
        host = str(payload.get("host") or cur["host"]).strip() or "127.0.0.1"
        port = int(payload.get("port") or cur["port"])
        worker_group = str(payload.get("worker_group") or cur["worker_group"]).strip() or "default"
        memory_limit_mb = max(256, int(payload.get("memory_limit_mb") or cur["memory_limit_mb"]))
        max_concurrent_jobs = max(1, int(payload.get("max_concurrent_jobs") or cur["max_concurrent_jobs"]))
        docker_image = str(payload.get("docker_image") or cur["docker_image"]).strip() or "loadai-backend:latest"
        log_file_path = str(payload.get("log_file_path") if "log_file_path" in payload else cur.get("log_file_path") or "").strip()
        if log_file_path and not _custom_log_path_allowed():
            raise ValueError("A custom log file path is available only in self-hosted installations")
        project_id = str(payload.get("project_id") if "project_id" in payload else cur.get("project_id") or "").strip() or None

        await conn.execute("""
            UPDATE flw_server_instances
            SET name = $1, runtime_type = $2, host = $3, port = $4, worker_group = $5,
                memory_limit_mb = $6, max_concurrent_jobs = $7, docker_image = $8,
                log_file_path = $9, project_id = COALESCE($10, project_id), updated_at = NOW()
            WHERE id = $11
        """, name, runtime_type, host, port, worker_group, memory_limit_mb, max_concurrent_jobs, docker_image, log_file_path, project_id, instance_id)
        return {"updated": True, "id": instance_id, "name": name}
    finally:
        await conn.close()

async def provision_server_instance(instance_id: int) -> Dict[str, Any]:
    conn = await get_connection()
    try:
        await ensure_server_instances_table(conn)
        row = await conn.fetchrow("SELECT * FROM flw_server_instances WHERE id = $1", instance_id)
        if not row:
            raise ValueError("Server instance not found")
        inst = dict(row)
        rt = (inst.get("runtime_type") or "local").lower()
        now_iso = datetime.now(timezone.utc).isoformat()

        if rt == "docker":
            img = inst.get("docker_image") or "loadai-backend:latest"
            cmd = ["docker", "build", "-t", img, "-f", str(BACKEND_DIR / "Dockerfile"), str(BACKEND_DIR)]
            proc = await asyncio.to_thread(subprocess.run, cmd, capture_output=True, text=True)
            if proc.returncode != 0:
                err = (proc.stderr or proc.stdout or "Docker build failed").strip()[-1200:]
                report = {"verified_at": now_iso, "runtime": "docker", "status": "failed", "image": img, "output": err}
                await conn.execute("UPDATE flw_server_instances SET last_error = $1, env_verified = FALSE, env_report = $2::jsonb, updated_at = NOW() WHERE id = $3", err, json.dumps(report), instance_id)
                raise RuntimeError(err)
            report = {"verified_at": now_iso, "runtime": "docker", "status": "verified", "image": img, "dockerfile": str(BACKEND_DIR / "Dockerfile"), "output": (proc.stdout or "Docker image built successfully.")[-1500:]}
            await conn.execute("UPDATE flw_server_instances SET last_error = '', env_verified = TRUE, env_report = $1::jsonb, updated_at = NOW() WHERE id = $2", json.dumps(report), instance_id)
            return {"provisioned": True, "runtime": "docker", "message": f"Built Docker image '{img}' successfully.", "report": report}

        req_file = BACKEND_DIR / "requirements.txt"
        cmd = [sys.executable, "-m", "pip", "install", "-r", str(req_file)]
        proc = await asyncio.to_thread(subprocess.run, cmd, capture_output=True, text=True)
        if proc.returncode != 0:
            err = (proc.stderr or proc.stdout or "pip install failed").strip()[-1200:]
            report = {"verified_at": now_iso, "runtime": "local", "status": "failed", "python_executable": sys.executable, "output": err}
            await conn.execute("UPDATE flw_server_instances SET last_error = $1, env_verified = FALSE, env_report = $2::jsonb, updated_at = NOW() WHERE id = $3", err, json.dumps(report), instance_id)
            raise RuntimeError(err)

        inspect_code = (
            "import importlib.metadata as m, json; "
            "pkgs=['fastapi','uvicorn','asyncpg','psutil','orjson','pyjson5','ijson','jsonata-python','fastembed','pydantic']; "
            "installed={d.metadata['Name'].lower(): d.version for d in m.distributions()}; "
            "print(json.dumps({p: installed.get(p, 'missing') for p in pkgs}))"
        )
        ver_proc = await asyncio.to_thread(subprocess.run, [sys.executable, "-c", inspect_code], capture_output=True, text=True)
        pkg_versions = json.loads((ver_proc.stdout or "{}").strip()) if ver_proc.returncode == 0 else {}
        report = {
            "verified_at": now_iso,
            "runtime": "local",
            "status": "verified",
            "python_executable": sys.executable,
            "python_version": sys.version.split()[0],
            "requirements_file": str(req_file),
            "packages": pkg_versions,
            "output": (proc.stdout or "All requirements satisfied.")[-1500:],
        }
        await conn.execute("UPDATE flw_server_instances SET last_error = '', env_verified = TRUE, env_report = $1::jsonb, updated_at = NOW() WHERE id = $2", json.dumps(report), instance_id)
        return {"provisioned": True, "runtime": "local", "message": f"Verified {len(pkg_versions)} core packages & requirements.txt.", "report": report}
    finally:
        await conn.close()

async def get_server_instance_logs(instance_id: int, tail_lines: int = 120) -> Dict[str, Any]:
    conn = await get_connection()
    try:
        await ensure_server_instances_table(conn)
        row = await conn.fetchrow("SELECT * FROM flw_server_instances WHERE id = $1", instance_id)
        if not row:
            raise ValueError("Server instance not found")
        inst = dict(row)
        log_path = _resolve_log_path(inst)
        if (inst.get("runtime_type") or "local").lower() == "docker":
            proc = await asyncio.to_thread(subprocess.run, ["docker", "logs", "--tail", str(tail_lines), inst["name"]], capture_output=True, text=True)
            return {"log_path": f"docker logs {inst['name']}", "content": ((proc.stdout or "") + (proc.stderr or "")) or "(No container logs yet)"}
        if not log_path.exists():
            return {"log_path": str(log_path), "content": "(Log file not created yet ? start the server instance to begin logging)"}
        lines = log_path.read_text(encoding="utf-8", errors="replace").splitlines()
        return {"log_path": str(log_path), "content": chr(10).join(lines[-tail_lines:]) or "(Empty log file)"}
    finally:
        await conn.close()


async def start_server_instance(instance_id: int) -> Dict[str, Any]:
    conn = await get_connection()
    try:
        await ensure_server_instances_table(conn)
        row = await conn.fetchrow("SELECT * FROM flw_server_instances WHERE id = $1", instance_id)
        if not row:
            raise ValueError("Server instance not found")
        inst = dict(row)
        name = inst["name"]
        rt = (inst.get("runtime_type") or "local").lower()
        mem_mb = max(256, int(inst.get("memory_limit_mb") or 2048))
        max_jobs = max(1, int(inst.get("max_concurrent_jobs") or 4))
        w_group = inst.get("worker_group") or "default"

        if rt == "docker":
            img = inst.get("docker_image") or "loadai-backend:latest"
            subprocess.run(["docker", "rm", "-f", name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            cmd = [
                "docker", "run", "-d", "--name", name, "--memory", f"{mem_mb}m",
                "-e", "LOADAI_NODE_ROLE=worker", "-e", f"LOADAI_WORKER_ID={name}", "-e", f"LOADAI_PROJECT_ID={inst.get('project_id') or ''}",
                "-e", f"LOADAI_WORKER_GROUP={w_group}", "-e", f"LOADAI_MAX_CONCURRENT_JOBS={max_jobs}",
                "-e", f"LOADAI_MEMORY_LIMIT_MB={mem_mb}", img, "python", "worker_main.py",
            ]
            proc = await asyncio.to_thread(subprocess.run, cmd, capture_output=True, text=True)
            if proc.returncode != 0:
                err = (proc.stderr or proc.stdout or "Docker failed").strip()
                await conn.execute("UPDATE flw_server_instances SET last_error = $1, desired_state = 'error', updated_at = NOW() WHERE id = $2", err, instance_id)
                raise RuntimeError(err)
            cid = proc.stdout.strip()[:64]
            await conn.execute("UPDATE flw_server_instances SET desired_state = 'running', container_id = $1, last_error = '', updated_at = NOW() WHERE id = $2", cid, instance_id)
            return {"started": True, "id": instance_id, "name": name, "container_id": cid}

        if _is_pid_alive(inst.get("pid")):
            return {"started": True, "id": instance_id, "name": name, "pid": inst["pid"]}

        env = os.environ.copy()
        env["LOADAI_NODE_ROLE"] = "worker"
        env["LOADAI_WORKER_ID"] = name
        if inst.get("project_id"):
            env["LOADAI_PROJECT_ID"] = str(inst["project_id"])
        env["LOADAI_WORKER_GROUP"] = w_group
        env["LOADAI_MAX_CONCURRENT_JOBS"] = str(max_jobs)
        env["LOADAI_MEMORY_LIMIT_MB"] = str(mem_mb)

        log_path = _resolve_log_path(inst)
        log_path.parent.mkdir(parents=True, exist_ok=True)
        log_fp = open(log_path, "a", encoding="utf-8")
        cmd = [sys.executable, "worker_main.py"]
        creation_flags = subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0
        p = subprocess.Popen(cmd, cwd=str(BACKEND_DIR), env=env, stdout=log_fp, stderr=subprocess.STDOUT, creationflags=creation_flags)
        await conn.execute("UPDATE flw_server_instances SET desired_state = 'running', pid = $1, last_error = '', updated_at = NOW() WHERE id = $2", p.pid, instance_id)
        return {"started": True, "id": instance_id, "name": name, "pid": p.pid, "log_path": str(log_path)}
    finally:
        await conn.close()

async def stop_server_instance(instance_id: int) -> Dict[str, Any]:
    conn = await get_connection()
    try:
        await ensure_server_instances_table(conn)
        row = await conn.fetchrow("SELECT * FROM flw_server_instances WHERE id = $1", instance_id)
        if not row:
            raise ValueError("Server instance not found")
        inst = dict(row)
        name = inst["name"]
        rt = (inst.get("runtime_type") or "local").lower()
        if rt == "docker":
            await asyncio.to_thread(subprocess.run, ["docker", "stop", name], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        else:
            pid = inst.get("pid")
            if _is_pid_alive(pid):
                try:
                    proc = psutil.Process(int(pid))
                    for ch in proc.children(recursive=True):
                        ch.terminate()
                    proc.terminate()
                except Exception:
                    pass
        await conn.execute("UPDATE flw_server_instances SET desired_state = 'stopped', pid = NULL, updated_at = NOW() WHERE id = $1", instance_id)
        await conn.execute("UPDATE flw_worker_nodes SET status = 'offline', active_jobs = 0 WHERE worker_id = $1", name)
        return {"stopped": True, "id": instance_id, "name": name}
    finally:
        await conn.close()


async def get_server_instance_telemetry(instance_id: int, org_id: str) -> Dict[str, Any]:
    from services.job_dispatcher import reap_stuck_jobs
    await reap_stuck_jobs()
    conn = await get_connection()
    try:
        await ensure_server_instances_table(conn)
        await conn.execute("ALTER TABLE flw_job_queue ADD COLUMN IF NOT EXISTS slot_number INTEGER")
        row = await conn.fetchrow("SELECT * FROM flw_server_instances WHERE id = $1 AND org_id = $2", instance_id, org_id)
        if not row:
            raise ValueError("Server instance not found")
        inst = dict(row)
        name, rt = inst["name"], (inst.get("runtime_type") or "local").lower()
        max_slots = max(1, int(inst.get("max_concurrent_jobs") or 4))
        wn = await conn.fetchrow("SELECT * FROM flw_worker_nodes WHERE worker_id = $1", name)
        wn_d = dict(wn) if wn else {}
        proc = {"alive": False, "pid": inst.get("pid"), "threads": 0, "cpu_percent": float(wn_d.get("cpu_percent") or 0.0), "memory_rss_mb": 0.0, "memory_limit_mb": int(inst.get("memory_limit_mb") or 2048), "memory_percent": float(wn_d.get("memory_percent") or 0.0), "status": "offline"}
        if rt == "local" and _is_pid_alive(inst.get("pid")):
            try:
                p = psutil.Process(int(inst["pid"]))
                rss_mb = p.memory_info().rss / (1024 * 1024)
                cpu_v = p.cpu_percent(interval=0.05)
                th = int(p.num_threads())
                proc.update({"alive": True, "threads": th, "cpu_percent": round(cpu_v, 1), "memory_rss_mb": round(rss_mb, 1), "memory_percent": round((rss_mb / max(1, proc["memory_limit_mb"])) * 100.0, 1), "status": "online"})
            except Exception:
                pass
        elif wn_d.get("status") == "online":
            proc.update({"alive": True, "status": "online"})

        rows = await conn.fetch("""
            SELECT jq.id, jq.slot_number, jq.flow_id, jq.flow_name, jq.project_id, p.name AS project_name, jq.trigger_source, jq.status, jq.execution_log_id, (jq.org_id IS NOT DISTINCT FROM $3) AS own, jq.created_at, jq.assigned_at, jq.started_at
            FROM flw_job_queue jq LEFT JOIN projects p ON p.id::text = jq.project_id
            WHERE jq.assigned_worker = $1 AND jq.status IN ('assigned', 'started', 'running')
            ORDER BY COALESCE(jq.slot_number, 999) ASC, COALESCE(jq.started_at, jq.assigned_at, jq.created_at) ASC LIMIT $2
        """, name, max_slots, org_id)
        active = []
        for r in rows:
            job = {k: (v.isoformat() if hasattr(v, "isoformat") else v) for k, v in dict(r).items()}
            if not job.pop("own"):
                # The slot is busy, but whose workflow it runs is not this organization's business.
                job.update(flow_id=None, flow_name="Another organization's job", project_id=None, project_name=None, trigger_source=None, execution_log_id=None)
            active.append(job)
        smap, unslotted = {}, []
        for j in active:
            sn = j.get("slot_number")
            if isinstance(sn, int) and 1 <= sn <= max_slots and sn not in smap:
                smap[sn] = j
            else:
                unslotted.append(j)
        for sn in range(1, max_slots + 1):
            if sn not in smap and unslotted:
                smap[sn] = unslotted.pop(0)
        slots = [{"slot": sn, "state": "active" if smap.get(sn) else ("idle" if proc["alive"] else "offline"), "job": smap.get(sn)} for sn in range(1, max_slots + 1)]
        return {"instance_id": instance_id, "name": name, "max_concurrent_jobs": max_slots, "process": proc, "active_jobs": active, "slots": slots}
    finally:
        await conn.close()


async def cancel_server_instance_job(instance_id: int, job_id: int, org_id: str) -> Dict[str, Any]:
    conn = await get_connection()
    try:
        job = await conn.fetchrow("SELECT id, execution_log_id FROM flw_job_queue WHERE id = $1 AND org_id = $2", job_id, org_id)
        if not job:
            raise ValueError("Job not found")
        if job.get("execution_log_id"):
            await conn.execute("UPDATE flw_execution_logs SET status = 'failed', payload = jsonb_set(COALESCE(payload, '{}'::jsonb), '{error}', to_jsonb(('Aborted from Daemons monitor')::text), true) WHERE id = $1 AND status IN ('pending', 'running')", job["execution_log_id"])
        await conn.execute("DELETE FROM flw_job_queue WHERE id = $1", job_id)
        return {"cancelled": True, "job_id": job_id}
    finally:
        await conn.close()


async def purge_server_instance_stuck_jobs(instance_id: int, org_id: str) -> Dict[str, Any]:
    from services.job_dispatcher import reap_stuck_jobs
    cleaned = await reap_stuck_jobs()
    conn = await get_connection()
    try:
        inst = await conn.fetchrow("SELECT name FROM flw_server_instances WHERE id = $1", instance_id)
        if inst:
            stale = await conn.fetch("DELETE FROM flw_job_queue WHERE assigned_worker = $1 AND org_id = $2 AND status IN ('assigned', 'started', 'running') RETURNING execution_log_id", inst["name"], org_id)
            for s in stale:
                cleaned += 1
                if s.get("execution_log_id"):
                    await conn.execute("UPDATE flw_execution_logs SET status = 'failed', payload = jsonb_set(COALESCE(payload, '{}'::jsonb), '{error}', to_jsonb(('Purged manually')::text), true) WHERE id = $1 AND status IN ('pending', 'running')", s["execution_log_id"])
        return {"purged": cleaned}
    finally:
        await conn.close()
