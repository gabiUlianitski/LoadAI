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
    if s in row:
        return row[s]
    cleaned = re.sub(r"^(\$\.|input\.|row\.|item\.|data\.|records\[\d+\]\.|\[\d+\]\.)", "", s)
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


def _eval_expression(expr: str, in_row: Dict[str, Any], out_row: Dict[str, Any], idx: int, flow_vars: Dict[str, Any] | None = None) -> Any:
    code = expr.strip().rstrip(";").strip()
    if not code:
        return None
    env: Dict[str, Any] = {
        "__builtins__": {},
        "input": _DotDict(in_row),
        "row": _DotDict(in_row),
        "output": _DotDict(out_row),
        "vars": _DotDict(flow_vars or {}),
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
    code: str, in_row: Dict[str, Any], out_row: Dict[str, Any], idx: int, flow_vars: Dict[str, Any] | None = None
) -> List[str]:
    applied: List[str] = []
    if not code or not code.strip():
        return applied
    for raw_line in code.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("//") or line.startswith("#"):
            continue
        if line.endswith(";"):
            line = line[:-1].strip()
        m = re.match(r"^(?:output\.)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$", line)
        if not m:
            continue
        target_field, rhs = m.group(1), m.group(2)
        out_row[target_field] = _eval_expression(rhs, in_row, out_row, idx, flow_vars)
        applied.append(f"{target_field} = {rhs}")
    return applied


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
        flow_vars = raw.get("_flow_variables") if isinstance(raw, dict) and isinstance(raw.get("_flow_variables"), dict) else {}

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
                applied = _apply_transformation_code(transform_code, row, out_row, idx, flow_vars)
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
