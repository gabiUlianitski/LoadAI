"""
Data Transform Component
Process and transform data with mappings, transformation_code expressions, and verbose debug logging.
"""
import re
from typing import Any, Dict, List
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


def _resolve_source_value(row: Dict[str, Any], src: str, idx: int) -> Any:
    s = src.strip()
    if (s.startswith('"') and s.endswith('"')) or (s.startswith("'") and s.endswith("'")):
        return s[1:-1]
    if s in ("{{index}}", "$index", "index"):
        return idx
    if s.startswith("{{") and s.endswith("}}"):
        s = s[2:-2].strip()
    if s in row:
        return row[s]
    cleaned = re.sub(r"^(\$\.|input\.|row\.|item\.|data\.|records\[\d+\]\.|\[\d+\]\.|node-[A-Za-z0-9_-]+\.)", "", s)
    if cleaned in row:
        return row[cleaned]
    cur: Any = row
    for part in cleaned.split("."):
        if isinstance(cur, dict) and part in cur:
            cur = cur[part]
        else:
            return None
    return cur


class _DotDict(dict):
    def __getattr__(self, item: str) -> Any:
        return self.get(item)


def _fn_substring(val: Any, start: int, length: int | None = None) -> str:
    if val is None:
        return ""
    s = str(val)
    st = int(start)
    py_start = max(0, st - 1) if st >= 1 else 0
    if length is None:
        return s[py_start:]
    return s[py_start : py_start + max(0, int(length))]


def _eval_expression(expr: str, in_row: Dict[str, Any], out_row: Dict[str, Any], idx: int, flow_vars: Dict[str, Any] | None = None, global_vars: Dict[str, Any] | None = None) -> Any:
    code = expr.strip().rstrip(";").strip()
    if not code:
        return None
    env: Dict[str, Any] = {
        "__builtins__": {},
        "input": _DotDict(in_row),
        "row": _DotDict(in_row),
        "output": _DotDict(out_row),
        "vars": _DotDict(flow_vars or {}),
        "global": _DotDict(global_vars or flow_vars or {}),
        "index": idx,
        "substring": _fn_substring,
        "substr": _fn_substring,
        "upper": lambda v: "" if v is None else str(v).upper(),
        "lower": lambda v: "" if v is None else str(v).lower(),
        "trim": lambda v: "" if v is None else str(v).strip(),
        "replace": lambda v, a, b: "" if v is None else str(v).replace(str(a), str(b)),
        "concat": lambda *args: "".join("" if a is None else str(a) for a in args),
        "left": lambda v, n: "" if v is None else str(v)[: max(0, int(n))],
        "right": lambda v, n: "" if v is None else (str(v)[-int(n) :] if int(n) > 0 else ""),
        "len": lambda v: 0 if v is None else len(v),
        "coalesce": lambda *args: next((a for a in args if a is not None and a != ""), None),
        "int": int,
        "float": float,
        "str": str,
        "bool": bool,
    }
    local_vars = dict(in_row)
    local_vars.update(env)
    try:
        return eval(code, env, local_vars)
    except Exception:
        return _resolve_source_value(in_row, code, idx)


def _apply_transformation_code(
    code: str, in_row: Dict[str, Any], out_row: Dict[str, Any], idx: int, flow_vars: Dict[str, Any] | None = None, global_vars: Dict[str, Any] | None = None
) -> List[str]:
    applied: List[str] = []
    lines = (code or "").splitlines()
    i = 0
    while i < len(lines):
        line = lines[i].strip()
        if not line or line.startswith("//") or line.startswith("#"):
            i += 1
            continue
        if_m = re.match(r"^if\s*\((.+)\)\s*\{?$", line)
        if if_m:
            body: List[str] = []
            if line.endswith("{"):
                i += 1
                while i < len(lines) and lines[i].strip() != "}":
                    body.append(lines[i])
                    i += 1
            if bool(_eval_expression(if_m.group(1).strip(), in_row, out_row, idx, flow_vars)):
                applied.extend(_apply_transformation_code("\n".join(body), in_row, out_row, idx, flow_vars))
            i += 1
            continue
        m = re.match(r"^(?:output\.)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$", line.rstrip(";").strip())
        if m:
            out_row[m.group(1)] = _eval_expression(m.group(2), in_row, out_row, idx, flow_vars)
            applied.append(f"{m.group(1)} = {m.group(2)}")
        i += 1
    return applied

import json as _json, math as _math, datetime as _datetime


def _apply_python_code(
    code: str, in_row: Dict[str, Any], out_row: Dict[str, Any], idx: int, flow_vars: Dict[str, Any] | None = None, global_vars: Dict[str, Any] | None = None
) -> List[str]:
    in_dd = _DotDict(in_row)
    out_dd = _DotDict(out_row)
    vars_dd = _DotDict(flow_vars or {})
    glob_dd = _DotDict(global_vars or flow_vars or {})
    safe_builtins = {
        "int": int, "float": float, "str": str, "bool": bool, "len": len,
        "min": min, "max": max, "sum": sum, "abs": abs, "round": round,
        "sorted": sorted, "enumerate": enumerate, "range": range, "zip": zip,
        "list": list, "dict": dict, "set": set, "tuple": tuple,
        "isinstance": isinstance, "any": any, "all": all,
    }
    ns: Dict[str, Any] = {
        "__builtins__": safe_builtins,
        "input": in_dd,
        "row": in_dd,
        "output": out_dd,
        "vars": vars_dd,
        "global_vars": glob_dd,
        "index": idx,
        "json": _json,
        "re": re,
        "math": _math,
        "datetime": _datetime,
        "substring": _fn_substring,
        "substr": _fn_substring,
        "upper": lambda v: "" if v is None else str(v).upper(),
        "lower": lambda v: "" if v is None else str(v).lower(),
        "trim": lambda v: "" if v is None else str(v).strip(),
        "replace": lambda v, a, b: "" if v is None else str(v).replace(str(a), str(b)),
        "concat": lambda *args: "".join("" if a is None else str(a) for a in args),
        "left": lambda v, n: "" if v is None else str(v)[: max(0, int(n))],
        "right": lambda v, n: "" if v is None else (str(v)[-int(n) :] if int(n) > 0 else ""),
        "coalesce": lambda *args: next((a for a in args if a is not None and a != ""), None),
    }
    stripped = (code or "").strip()
    if any(re.match(r"^\s*return\b", l) for l in stripped.splitlines()):
        indented = "\n".join("    " + l for l in stripped.splitlines())
        exec(f"def __transform_fn():\n{indented}", ns, ns)
        res = ns["__transform_fn"]()
        if isinstance(res, dict):
            out_row.clear()
            out_row.update(res)
            return list(res.keys())
    else:
        exec(stripped, ns, ns)
    out_row.update(dict(out_dd))
    return list(out_dd.keys())


@register_component
class DataTransformComponent(BaseComponent):
    component_type = "data-transform"
    category = "standard"
    name = "Transform Data"
    description = "Process, map & filter data"
    icon = "??"

    config_fields = [
        ConfigField(
            name="log_level",
            label="Log Level",
            type=FieldType.SELECT,
            options=["normal", "verbose"],
            default="normal",
        ),
    ]

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        verbose = str(config.get("log_level") or "normal").lower() == "verbose"
        logs: List[str] = []
        raw = inputs or {}

        if isinstance(raw, list):
            records = list(raw)
        elif isinstance(raw, dict):
            records = raw.get("records") or raw.get("rows") or raw.get("items") or raw.get("data") or []
            if isinstance(records, dict):
                records = records.get("records") or records.get("rows") or records.get("items") or []
        else:
            records = []

        if verbose:
            in_keys = list(raw.keys()) if isinstance(raw, dict) else [type(raw).__name__]
            logs.append(f"[DEBUG] Input keys: {in_keys} | Incoming records: {len(records)}")
            if records and isinstance(records, dict):
                logs.append(f"[DEBUG] Sample input row: {records}")

        mappings = [
            m for m in (config.get("output_mappings") or [])
            if isinstance(m, dict) and str(m.get("source") or "").strip() and str(m.get("target") or "").strip()
        ]
        blocks = config.get("transformation_blocks") or []
        selected = config.get("selected_fields") or []
        transform_code = str(config.get("transformation_code") or "")
        code_language = str(config.get("code_language") or "javascript").strip().lower()
        flow_vars = raw.get("_flow_variables") if isinstance(raw, dict) and isinstance(raw.get("_flow_variables"), dict) else {}
        global_vars = raw.get("_global_variables") if isinstance(raw, dict) and isinstance(raw.get("_global_variables"), dict) else flow_vars

        if not mappings and blocks:
            for b in blocks:
                if isinstance(b, dict) and b.get("type") == "set_value":
                    bcfg = b.get("config") or {}
                    if bcfg.get("source") and bcfg.get("target"):
                        mappings.append({"source": bcfg["source"], "target": bcfg["target"]})

        if verbose:
            logs.append(f"[DEBUG] Active mappings: {mappings}")
            if transform_code.strip():
                logs.append("[DEBUG] Transformation code: " + transform_code.strip().replace("\n", " | "))

        if not records and (transform_code.strip() or mappings):
            records = [{}]

        transformed: List[Dict[str, Any]] = []
        code_rules_logged: List[str] = []
        for idx, row in enumerate(records):
            if not isinstance(row, dict):
                transformed.append({"value": row})
                continue
            if mappings:
                out_row: Dict[str, Any] = {}
                for m in mappings:
                    src = str(m["source"]).strip()
                    tgt = str(m["target"]).strip()
                    out_row[tgt] = _resolve_source_value(row, src, idx)
            elif selected:
                out_row = {k: row.get(k) for k in selected if k in row}
            else:
                out_row = dict(row)

            if transform_code.strip():
                if code_language == "python":
                    applied = _apply_python_code(transform_code, row, out_row, idx, flow_vars, global_vars)
                else:
                    applied = _apply_transformation_code(transform_code, row, out_row, idx, flow_vars, global_vars)
                if idx == 0:
                    code_rules_logged = applied

            transformed.append(out_row)

        logs.append(f"Transformed {len(records)} -> {len(transformed)} records ({len(mappings)} mappings applied)")
        if verbose:
            if code_rules_logged:
                logs.append(f"[DEBUG] Executed code expressions: {code_rules_logged}")
            if transformed:
                logs.append(f"[DEBUG] Sample output row: {transformed}")

        return ExecutionResult(
            success=True,
            data={"records": transformed, "records_transformed": len(transformed), "sample": transformed[:3]},
            logs=logs,
        )
