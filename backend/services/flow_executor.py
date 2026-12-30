from datetime import datetime, timezone
import json
from typing import Any, Dict, List, Optional
from fastapi import HTTPException

from core.tenancy import tenant_scope

def _unwrap_json(val):
    while isinstance(val, str):
        try:
            val = json.loads(val)
        except Exception:
            break
    return val



def _output_records(out: Any) -> Optional[List[Any]]:
    """Rows carried by a step output, or None when the output has no row list."""
    if isinstance(out, list):
        return out
    if isinstance(out, dict):
        for key in ("records", "data"):
            if isinstance(out.get(key), list):
                return out[key]
    return None


def _combine_outputs(outputs: List[Any]) -> Dict[str, Any]:
    """Inputs of a step fed by `outputs`: rows of all upstream steps, in connection order."""
    merged: Dict[str, Any] = {}
    row_lists: List[List[Any]] = []
    payloads: List[Any] = []
    for out in outputs:
        if isinstance(out, dict):
            merged.update(out)
        rows = _output_records(out)
        if rows is not None:
            row_lists.append(rows)
        elif isinstance(out, dict) and isinstance(out.get("payload"), dict):
            payloads.append(out["payload"])
    if row_lists:
        merged["records"] = [r for rows in row_lists for r in rows]
    elif payloads:
        merged["records"] = payloads
    return merged


def _merge_sources(cfg: Dict[str, Any], upstream_ids: List[str], env_outputs: Dict[str, Any]) -> Dict[str, Any]:
    """Map a Merge step's source1..n settings ("{{nodeId.output}}") to real outputs.

    Connected steps that no setting refers to take the free source numbers.
    """
    import re
    chosen: Dict[int, str] = {}
    for key, val in cfg.items():
        num = re.fullmatch(r"source(\d+)", str(key))
        ref = re.fullmatch(r"\{\{([^.}]+)\.output\}\}", str(val or "").strip())
        if num and ref and ref.group(1) in env_outputs:
            chosen[int(num.group(1))] = ref.group(1)
    for uid in upstream_ids:
        if uid not in chosen.values():
            chosen[next(n for n in range(1, len(chosen) + 2) if n not in chosen)] = uid
    sources: Dict[str, Any] = {}
    for num in sorted(chosen):
        out = env_outputs[chosen[num]]
        rows = _output_records(out)
        sources[f"source{num}"] = out if rows is None else rows
    return sources


async def _resolve_matched_source_files(cfg: Dict[str, Any]) -> List[str]:
    import re
    from pathlib import Path
    from engine.connectors import load_connector
    connector = await load_connector(cfg.get("connector_id"))
    if not connector:
        return []
    from services.storage_provider import is_saas_mode, resolve_project_path, ensure_in_project_storage
    c_cfg = connector.get("config") or {}
    c_dir = str(c_cfg.get("directory") or c_cfg.get("folder_path") or c_cfg.get("base_path") or "").strip()
    pat = str(cfg.get("file_pattern") or cfg.get("source_file") or cfg.get("filename") or cfg.get("file_name") or c_cfg.get("file_pattern") or "").strip()
    if not c_dir or not pat:
        return []
    folder = resolve_project_path(c_dir) if is_saas_mode() else Path(c_dir)
    if not folder.is_dir():
        return []
    all_f = sorted(f for f in folder.iterdir() if f.is_file() and not f.name.startswith("."))
    if pat.startswith("re:"):
        rx = re.compile(pat[3:], re.IGNORECASE)
        return [f.name for f in all_f if rx.search(f.name)]
    if any(ch in pat for ch in "*?[]"):
        return [f.name for f in sorted(folder.glob(pat)) if f.is_file()]
    cand = ensure_in_project_storage(folder / pat) if is_saas_mode() else (folder / pat)
    return [cand.name] if cand.is_file() else []


async def _execute_flow_by_id(conn, flow_id: int, initial_payload: Any, trigger_source: str = "webhook", trigger_detail: str = "", existing_log_id: Optional[int] = None) -> Dict[str, Any]:
    """Execute a saved workflow on the server, limited to the connectors and models of its own project."""
    owner = await conn.fetchrow("SELECT org_id, project_id FROM flw_state_machine WHERE id = $1", flow_id)
    if not owner:
        raise HTTPException(status_code=404, detail=f"Target flow {flow_id} not found")
    with tenant_scope(owner["org_id"], owner["project_id"]):
        return await _run_flow(conn, flow_id, initial_payload, trigger_source, trigger_detail, existing_log_id)


async def _run_flow(conn, flow_id: int, initial_payload: Any, trigger_source: str, trigger_detail: str, existing_log_id: Optional[int]) -> Dict[str, Any]:
    """Run the workflow graph starting from its trigger node."""
    import time
    from workflow_components import get_component
    _run_t0 = time.monotonic()

    row = await conn.fetchrow(
        "SELECT id, flow_name, states, edges, COALESCE(properties, '{}'::jsonb) AS properties FROM flw_state_machine WHERE id = $1",
        flow_id
    )
    if not row:
        raise HTTPException(status_code=404, detail=f"Target flow {flow_id} not found")

    states = _unwrap_json(row["states"]) or []
    edges = _unwrap_json(row["edges"]) or []
    wf_props = _unwrap_json(row["properties"]) or {}
    wf_logging = wf_props.get("logging") if isinstance(wf_props, dict) else {}
    wf_logging = wf_logging if isinstance(wf_logging, dict) else {}
    wf_override_mode = wf_logging.get("override_mode", "component")
    wf_override_level = wf_logging.get("level", "normal")

    nodes_by_id = {n["id"]: n for n in states if isinstance(n, dict) and "id" in n}
    adj: Dict[str, list] = {nid: [] for nid in nodes_by_id}
    in_deg: Dict[str, int] = {nid: 0 for nid in nodes_by_id}

    for edge in edges:
        if not isinstance(edge, dict):
            continue
        src = edge.get("source")
        tgt = edge.get("target")
        if src in nodes_by_id and tgt in nodes_by_id:
            adj[src].append(tgt)
            in_deg[tgt] += 1

    queue = [nid for nid, deg in in_deg.items() if deg == 0]
    order = []
    while queue:
        curr = queue.pop(0)
        order.append(curr)
        for nxt in adj.get(curr, []):
            in_deg[nxt] -= 1
            if in_deg[nxt] == 0:
                queue.append(nxt)
    for nid in nodes_by_id:
        if nid not in order:
            order.append(nid)

    log_id = int(existing_log_id) if existing_log_id is not None else None
    try:
        init_payload = json.dumps({
            "trigger_source": trigger_source, "trigger_detail": trigger_detail,
            "total_duration_ms": 0, "steps_executed": 0,
            "steps": [],
        }, default=str)
        if log_id is not None:
            await conn.execute(
                "UPDATE flw_execution_logs SET status = 'running', payload = $1::jsonb WHERE id = $2",
                init_payload, log_id,
            )
        else:
            log_id = await conn.fetchval(
                "INSERT INTO flw_execution_logs (flow_id, flow_name, status, log_level, storage_target, payload) VALUES ($1, $2, 'running', 'normal', 'database', $3::jsonb) RETURNING id",
                flow_id, row["flow_name"], init_payload,
            )
    except Exception:
        pass

    node_outputs: Dict[str, Any] = {}
    step_results = []
    consumed_by_loop = set()

    def _collect_inputs(target_nid: str, env_outputs: Dict[str, Any]) -> Dict[str, Any]:
        u_ids = list(dict.fromkeys(
            e.get("source") for e in edges
            if isinstance(e, dict) and e.get("target") == target_nid and e.get("source") in env_outputs
        ))
        if not u_ids:
            return {"payload": initial_payload}
        combined = _combine_outputs([env_outputs[uid] for uid in u_ids])
        t_node = nodes_by_id[target_nid]
        t_data = t_node.get("data") or {}
        if (t_data.get("nodeType") or t_node.get("type")) == "merge":
            sources = _merge_sources(t_data.get("config") or {}, u_ids, env_outputs)
            return {"records": combined.get("records") or [], **sources}
        return combined

    def _find_loop_end(loop_nid: str) -> Optional[str]:
        for cand in order:
            nd = nodes_by_id[cand]
            dt = nd.get("data") or {}
            ct = dt.get("nodeType") or nd.get("type")
            cf = dt.get("config") or {}
            if ct == "loop_end" and (not cf.get("paired_loop_id") or cf.get("paired_loop_id") == loop_nid):
                return cand
        return None

    for nid in order:
        if nid in consumed_by_loop:
            continue
        node = nodes_by_id[nid]
        data = node.get("data") or {}
        comp_type = data.get("nodeType") or node.get("type")
        cfg = dict(data.get("config") or {})
        if wf_override_mode == "override":
            cfg["log_level"] = wf_override_level

        if comp_type in ("file-source", "storage-source") and str(cfg.get("multi_file_mode") or "merged") == "one_by_one":
            matched = await _resolve_matched_source_files(cfg)
            if len(matched) > 1:
                reach, bfs = set(), list(adj.get(nid, []))
                while bfs:
                    c = bfs.pop(0)
                    if c not in reach:
                        reach.add(c); bfs.extend(adj.get(c, []))
                down_ids = [x for x in order if x in reach]
                consumed_by_loop.update(down_ids)
                tot_f, tot_r, src_cls = len(matched), 0, get_component(comp_type)
                for f_idx, fname in enumerate(matched, 1):
                    f_env = dict(node_outputs)
                    s_res = await src_cls().execute({"payload": initial_payload, "current_file": fname}, {**cfg, "file_pattern": fname, "source_file": fname, "multi_file_mode": "merged"})
                    s_data = {**(s_res.data or {}), "current_file": fname, "file_index": f_idx, "total_files": tot_f}
                    f_env[nid] = s_data
                    tot_r += len(s_data.get("records") or [])
                    step_results.append({"node_id": nid, "type": comp_type, "success": s_res.success, "error": s_res.error, "logs": [f"[File {f_idx}/{tot_f}: {fname}] {lg}" for lg in (s_res.logs or [])]})
                    if not s_res.success:
                        raise RuntimeError(f"File {f_idx}/{tot_f} ({fname}) failed: {s_res.error}")
                    for d_nid in down_ids:
                        dn = nodes_by_id[d_nid]
                        dd = dn.get("data") or {}
                        dt, dc = dd.get("nodeType") or dn.get("type"), dict(dd.get("config") or {})
                        if wf_override_mode == "override": dc["log_level"] = wf_override_level
                        d_cls = get_component(dt)
                        if not d_cls: continue
                        d_in = {**_collect_inputs(d_nid, f_env), "current_file": fname}
                        d_res = await d_cls().execute(d_in, dc)
                        f_env[d_nid] = d_res.data
                        step_results.append({"node_id": d_nid, "type": dt, "success": d_res.success, "error": d_res.error, "logs": [f"[File {f_idx}/{tot_f}: {fname}] {lg}" for lg in (d_res.logs or [])]})
                        if not d_res.success:
                            raise RuntimeError(f"File {f_idx}/{tot_f} ({fname}) failed at {d_nid}: {d_res.error}")
                node_outputs[nid] = {"records": [], "files_processed": tot_f, "records_read": tot_r}
                continue

        if comp_type == "loop":
            end_nid = _find_loop_end(nid)
            if end_nid and end_nid in order and order.index(end_nid) > order.index(nid):
                body_ids = order[order.index(nid) + 1 : order.index(end_nid)]
                consumed_by_loop.update(body_ids)
                consumed_by_loop.add(end_nid)
                base_in = _collect_inputs(nid, node_outputs)
                items = list(base_in.get("records") or [])
                loop_mode = str(cfg.get("loop_mode") or "For Each (Container)")
                max_iter = max(1, int(cfg.get("max_iterations") or 1000))
                if loop_mode == "Fixed Range":
                    st = int(cfg.get("range_start") or 0)
                    en = int(cfg.get("range_end") or 0)
                    sp = max(1, int(cfg.get("range_step") or 1))
                    items = [{"index": v} for v in range(st, en, sp)][:max_iter]
                else:
                    items = items[:max_iter]

                aggregated_records: List[Any] = []
                total_items = len(items)
                step_results.append({
                    "node_id": nid, "type": "loop", "success": True,
                    "logs": [f"Loop Start ({loop_mode}, {cfg.get('execution_mode') or 'Sequential'}): {total_items} iteration(s)"],
                })
                for idx, item in enumerate(items):
                    iter_env = dict(node_outputs)
                    iter_rec = item if isinstance(item, dict) else {"value": item}
                    iter_env[nid] = {
                        "records": [iter_rec],
                        "current_item": item,
                        "current_index": idx,
                        "iteration": idx + 1,
                        "total_iterations": total_items,
                    }
                    last_body_out: Dict[str, Any] = iter_env[nid]
                    for b_nid in body_ids:
                        b_node = nodes_by_id[b_nid]
                        b_data = b_node.get("data") or {}
                        b_type = b_data.get("nodeType") or b_node.get("type")
                        b_cfg = dict(b_data.get("config") or {})
                        if wf_override_mode == "override":
                            b_cfg["log_level"] = wf_override_level
                        b_cls = get_component(b_type)
                        if not b_cls:
                            continue
                        b_in = _collect_inputs(b_nid, iter_env)
                        b_res = await b_cls().execute(b_in, b_cfg)
                        iter_env[b_nid] = b_res.data
                        last_body_out = b_res.data
                        step_results.append({
                            "node_id": b_nid,
                            "type": b_type,
                            "iteration": f"{idx + 1}/{total_items}",
                            "success": b_res.success,
                            "error": b_res.error,
                            "logs": [f"[Iter {idx + 1}/{total_items}] {lg}" for lg in (b_res.logs or [])],
                        })
                        if not b_res.success:
                            raise RuntimeError(f"Loop iteration {idx + 1} failed at {b_nid}: {b_res.error}")
                    if isinstance(last_body_out, dict) and isinstance(last_body_out.get("records"), list):
                        aggregated_records.extend(last_body_out["records"])
                    else:
                        aggregated_records.append(iter_rec)

                node_outputs[end_nid] = {
                    "records": aggregated_records,
                    "iterations_completed": total_items,
                    "loop_completed": True,
                }
                step_results.append({
                    "node_id": end_nid, "type": "loop_end", "success": True,
                    "logs": [f"Loop End: completed {total_items} sequential iteration(s), aggregated {len(aggregated_records)} record(s)"],
                })
                continue
        node = nodes_by_id[nid]
        data = node.get("data") or {}
        comp_type = data.get("nodeType") or node.get("type")
        cfg = dict(data.get("config") or {})
        if wf_override_mode == "override":
            cfg["log_level"] = wf_override_level

        if comp_type == "trigger-webhook":
            inputs = {"payload": initial_payload}
        else:
            inputs = _collect_inputs(nid, node_outputs)

        comp_cls = get_component(comp_type)
        if not comp_cls:
            recs = (
                initial_payload if isinstance(initial_payload, list)
                else (initial_payload.get("records") if isinstance(initial_payload, dict) and isinstance(initial_payload.get("records"), list)
                      else ([initial_payload] if isinstance(initial_payload, dict) and initial_payload else []))
            )
            pass_out: Dict[str, Any] = {"records": recs, "items": recs, "payload": initial_payload}
            if isinstance(initial_payload, dict):
                pass_out.update(initial_payload)
            node_outputs[nid] = pass_out
            step_results.append({"node_id": nid, "type": comp_type, "passed_through": True, "records_count": len(recs)})
            continue

        if log_id is not None:
            cur_st = await conn.fetchval("SELECT status FROM flw_execution_logs WHERE id = $1", log_id)
            if str(cur_st or "").lower() == "killed":
                return {"success": False, "flow_id": flow_id, "flow_name": row["flow_name"], "status": "killed", "steps": step_results}
        comp = comp_cls()
        is_source_comp = str(comp_type or "").endswith("-source")
        in_recs = [] if is_source_comp else (inputs.get("records") if isinstance(inputs.get("records"), list) else [])
        node_label = str(cfg.get("node_name") or node.get("data", {}).get("label") or nid)
        step_t0 = time.monotonic()
        running_entry: Dict[str, Any] = {
            "node_id": nid,
            "node_name": node_label,
            "type": comp_type,
            "status": "running", "started_at": datetime.now(timezone.utc).isoformat(),
            "records_in": len(in_recs),
            "records_out": 0,
            "logs": [f"Running {node_label} ({len(in_recs):,} input records)..."],
        }
        step_results.append(running_entry)

        async def _flush_live_progress(msg: str, recs_out: int | None = None, extra_meta: Dict[str, Any] | None = None) -> None:
            if recs_out is not None:
                running_entry["records_out"] = recs_out
            if extra_meta:
                running_entry.update(extra_meta)
            running_entry["duration_ms"] = int((time.monotonic() - step_t0) * 1000)
            running_entry["logs"] = [msg]
            if log_id is not None:
                try:
                    await conn.execute(
                        "UPDATE flw_execution_logs SET payload = $1::jsonb WHERE id = $2",
                        json.dumps({
                            "trigger_source": trigger_source, "trigger_detail": trigger_detail,
                            "total_duration_ms": int((time.monotonic() - _run_t0) * 1000),
                            "steps_executed": len(step_results),
                            "current_node": node_label,
                            "steps": step_results,
                        }, default=str),
                        log_id,
                    )
                except Exception:
                    pass

        await _flush_live_progress(f"Running {node_label} ({len(in_recs):,} input records)...")
        exec_cfg = {**cfg, "_progress_cb": _flush_live_progress, "_execution_log_id": log_id}
        try:
            res = await comp.execute(inputs, exec_cfg)
        except Exception as _comp_exc:
            from workflow_components.base import ExecutionResult as _ExecRes
            res = _ExecRes(success=False, error=str(_comp_exc), logs=[f"Error in {node_label}: {_comp_exc}"])
        if isinstance(res.data, dict):
            _out_recs = res.data.get("records") if isinstance(res.data.get("records"), list) else []
            if _out_recs and "schema" not in res.data:
                from engine.schema_types import infer_schema_from_records
                _up_schema = next(
                    (node_outputs[e["source"]].get("schema") for e in edges if e["target"] == nid and isinstance(node_outputs.get(e["source"]), dict) and node_outputs[e["source"]].get("schema")),
                    None,
                )
                res.data["schema"] = infer_schema_from_records(_out_recs, existing_schema=_up_schema)
        node_outputs[nid] = res.data
        out_recs = (res.data or {}).get("records") if isinstance((res.data or {}).get("records"), list) else []
        out_count = int((res.data or {}).get("rows_written") or len(out_recs))
        step_results[-1] = {
            "node_id": nid,
            "node_name": node_label,
            "type": comp_type,
            "status": "completed" if res.success else "failed",
            "success": res.success,
            "records_in": len(in_recs),
            "records_out": out_count,
            "duration_ms": int((time.monotonic() - step_t0) * 1000),
            "error": res.error,
            "logs": res.logs,
        }
        if not res.success:
            total_ms = int((time.monotonic() - _run_t0) * 1000)
            fail_payload = json.dumps({
                "trigger_source": trigger_source, "trigger_detail": trigger_detail,
                "total_duration_ms": total_ms, "steps_executed": len(step_results),
                "failed_node": nid, "error": res.error, "steps": step_results,
            }, default=str)
            try:
                if log_id is not None:
                    await conn.execute(
                        "UPDATE flw_execution_logs SET status = CASE WHEN status = 'killed' THEN 'killed' ELSE 'failed' END, payload = $1::jsonb WHERE id = $2",
                        fail_payload, log_id,
                    )
                else:
                    await conn.execute(
                        "INSERT INTO flw_execution_logs (flow_id, flow_name, status, log_level, storage_target, payload) VALUES ($1, $2, 'failed', 'normal', 'database', $3::jsonb)",
                        flow_id, row["flow_name"], fail_payload,
                    )
            except Exception:
                pass
            return {
                "success": False,
                "flow_id": flow_id,
                "flow_name": row["flow_name"],
                "failed_node": nid,
                "error": res.error,
                "steps": step_results,
            }

        if log_id is not None:
            try:
                await conn.execute(
                    "UPDATE flw_execution_logs SET payload = $1::jsonb WHERE id = $2",
                    json.dumps({
                        "trigger_source": trigger_source, "trigger_detail": trigger_detail,
                        "total_duration_ms": int((time.monotonic() - _run_t0) * 1000),
                        "steps_executed": len(step_results),
                        "steps": step_results,
                    }, default=str),
                    log_id,
                )
            except Exception:
                pass

    total_ms = int((time.monotonic() - _run_t0) * 1000)
    done_payload = json.dumps({
        "trigger_source": trigger_source, "trigger_detail": trigger_detail,
        "total_duration_ms": total_ms, "steps_executed": len(step_results),
        "steps": step_results,
    }, default=str)
    try:
        if log_id is not None:
            await conn.execute(
                "UPDATE flw_execution_logs SET status = 'completed', payload = $1::jsonb WHERE id = $2",
                done_payload, log_id,
            )
        else:
            await conn.execute(
                "INSERT INTO flw_execution_logs (flow_id, flow_name, status, log_level, storage_target, payload) VALUES ($1, $2, 'completed', 'normal', 'database', $3::jsonb)",
                flow_id, row["flow_name"], done_payload,
            )
    except Exception:
        pass
    return {
        "success": True,
        "flow_id": flow_id,
        "flow_name": row["flow_name"],
        "steps_executed": len(step_results),
        "steps": step_results,
    }

execute_flow_by_id = _execute_flow_by_id
