import json
from typing import Any, Dict, List, Optional
from fastapi import HTTPException

def _unwrap_json(val):
    while isinstance(val, str):
        try:
            val = json.loads(val)
        except Exception:
            break
    return val


async def _execute_flow_by_id(conn, flow_id: int, initial_payload: Any, trigger_source: str = "webhook", trigger_detail: str = "") -> Dict[str, Any]:
    """Execute a saved workflow graph on the server starting from its trigger node."""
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

    log_id = None
    try:
        log_id = await conn.fetchval(
            "INSERT INTO flw_execution_logs (flow_id, flow_name, status, log_level, storage_target, payload) VALUES ($1, $2, 'running', 'normal', 'database', $3::jsonb) RETURNING id",
            flow_id, row["flow_name"], json.dumps({
                "trigger_source": trigger_source, "trigger_detail": trigger_detail,
                "total_duration_ms": 0, "steps_executed": 0,
                "steps": [], "input_payload": initial_payload,
            }, default=str),
        )
    except Exception:
        log_id = None

    node_outputs: Dict[str, Any] = {}
    step_results = []
    consumed_by_loop = set()

    def _collect_inputs(target_nid: str, env_outputs: Dict[str, Any]) -> Dict[str, Any]:
        u_ids = [
            e.get("source") for e in edges
            if isinstance(e, dict) and e.get("target") == target_nid and e.get("source") in env_outputs
        ]
        if not u_ids:
            return {"payload": initial_payload}
        merged: Dict[str, Any] = {}
        recs: List[Any] = []
        for uid in u_ids:
            out = env_outputs[uid]
            if isinstance(out, dict):
                merged.update(out)
                if isinstance(out.get("records"), list):
                    recs.extend(out["records"])
                elif isinstance(out.get("data"), list):
                    recs.extend(out["data"])
                elif isinstance(out.get("payload"), dict):
                    recs.append(out["payload"])
            elif isinstance(out, list):
                recs.extend(out)
        if recs:
            merged["records"] = recs
        return merged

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

        upstream_ids = [
            e.get("source") for e in edges
            if isinstance(e, dict) and e.get("target") == nid and e.get("source") in node_outputs
        ]

        if comp_type == "trigger-webhook":
            inputs = {"payload": initial_payload}
        elif upstream_ids:
            merged: Dict[str, Any] = {}
            records = []
            for uid in upstream_ids:
                out = node_outputs[uid]
                if isinstance(out, dict):
                    merged.update(out)
                    if isinstance(out.get("records"), list):
                        records.extend(out["records"])
                    elif isinstance(out.get("data"), list):
                        records.extend(out["data"])
                    elif isinstance(out.get("payload"), dict):
                        records.append(out["payload"])
                elif isinstance(out, list):
                    records.extend(out)
            if records and "records" not in merged:
                merged["records"] = records
            inputs = merged
        else:
            inputs = {"payload": initial_payload}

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

        comp = comp_cls()
        res = await comp.execute(inputs, cfg)
        node_outputs[nid] = res.data
        step_results.append({
            "node_id": nid,
            "type": comp_type,
            "success": res.success,
            "error": res.error,
            "logs": res.logs,
        })
        if not res.success:
            total_ms = int((time.monotonic() - _run_t0) * 1000)
            fail_payload = json.dumps({
                "trigger_source": trigger_source, "trigger_detail": trigger_detail,
                "total_duration_ms": total_ms, "steps_executed": len(step_results),
                "failed_node": nid, "error": res.error, "steps": step_results, "input_payload": initial_payload,
            }, default=str)
            try:
                if log_id is not None:
                    await conn.execute(
                        "UPDATE flw_execution_logs SET status = 'failed', payload = $1::jsonb WHERE id = $2",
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
                        "steps": step_results, "input_payload": initial_payload,
                    }, default=str),
                    log_id,
                )
            except Exception:
                pass

    total_ms = int((time.monotonic() - _run_t0) * 1000)
    done_payload = json.dumps({
        "trigger_source": trigger_source, "trigger_detail": trigger_detail,
        "total_duration_ms": total_ms, "steps_executed": len(step_results),
        "steps": step_results, "input_payload": initial_payload,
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
