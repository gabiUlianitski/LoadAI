"""
Loop Start & Loop End Components
Supports For Each (Container/Array), Fixed Range (Counter), While Condition, and Pagination loops.
"""
from typing import Any, Dict, List
import re
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


def resolve_dot_path(data: Any, path: str) -> Any:
    if not path or not isinstance(path, str):
        return None
    cleaned = path.strip()
    if cleaned.startswith("{{") and cleaned.endswith("}}"):
        cleaned = cleaned[2:-2].strip()
    if not cleaned:
        return None
    parts = cleaned.split(".")
    cur = data
    for idx, part in enumerate(parts):
        if isinstance(cur, dict):
            if part in cur:
                cur = cur[part]
            elif idx == 0 and part in ("output", "data", "payload", "inputs"):
                continue
            elif idx == 0 and len(parts) > 1:
                continue
            elif idx == 1 and part in ("output", "data") and isinstance(cur, dict):
                continue
            else:
                return None
        elif isinstance(cur, list):
            try:
                cur = cur[int(part)]
            except (ValueError, IndexError):
                return None
        else:
            return None
    return cur


def extract_container_items(inputs: Dict[str, Any], array_source: str = "") -> List[Any]:
    if array_source:
        resolved = resolve_dot_path(inputs, array_source)
        if isinstance(resolved, list):
            return resolved
        if resolved is not None:
            return [resolved]
    for key in ("records", "items", "data", "array", "results"):
        val = inputs.get(key)
        if isinstance(val, list):
            return val
    payload = inputs.get("payload")
    if isinstance(payload, list):
        return payload
    if isinstance(payload, dict):
        for key in ("records", "items", "data", "results"):
            if isinstance(payload.get(key), list):
                return payload[key]
    return []


def evaluate_loop_condition(expr: str, context: Dict[str, Any]) -> bool:
    if not expr or not str(expr).strip():
        return False
    raw = str(expr).strip()

    def _repl(match: re.Match) -> str:
        val = resolve_dot_path(context, match.group(1).strip())
        if val is None:
            return "None"
        if isinstance(val, bool):
            return "True" if val else "False"
        if isinstance(val, (int, float)):
            return str(val)
        return repr(str(val))

    interpolated = re.sub(r"\{\{([^}]+)\}\}", _repl, raw)
    interpolated = re.sub(r"true", "True", interpolated, flags=re.IGNORECASE)
    interpolated = re.sub(r"false", "False", interpolated, flags=re.IGNORECASE)
    interpolated = re.sub(r"null", "None", interpolated, flags=re.IGNORECASE)

    for op in ("==", "!=", ">=", "<=", ">", "<"):
        if op in interpolated:
            left_s, right_s = interpolated.split(op, 1)
            try:
                left = eval(left_s.strip(), {"__builtins__": {}}, {})
                right = eval(right_s.strip(), {"__builtins__": {}}, {})
                if op == "==":
                    return left == right
                if op == "!=":
                    return left != right
                if op == ">=":
                    return left >= right
                if op == "<=":
                    return left <= right
                if op == ">":
                    return left > right
                if op == "<":
                    return left < right
            except Exception:
                return False
    try:
        return bool(eval(interpolated, {"__builtins__": {}}, {}))
    except Exception:
        return interpolated.lower() not in ("", "0", "false", "none")


@register_component
class LoopComponent(BaseComponent):
    component_type = "loop"
    category = "standard"
    name = "Loop Start"
    description = "Start a loop over a container, fixed numeric range, condition, or cursor"
    icon = "??"

    config_fields = [
        ConfigField(
            name="loop_name", label="Loop Name", field_type=FieldType.TEXT, required=False, default="", description="Optional friendly name for this loop"),
            ConfigField(name="loop_mode",
            label="Loop Type",
            type=FieldType.SELECT,
            options=["For Each (Container)", "Fixed Range", "While Condition", "Pagination (Cursor)"],
            default="For Each (Container)",
            required=True,
            help_text="Choose how the loop iterates: over records in a container, a fixed numeric range, a condition, or API pages",
        ),
        ConfigField(
            name="array_source",
            label="Container / Array Source",
            type=FieldType.TEXT,
            placeholder="{{step1.output.records}}",
            default="",
            help_text="Reference to the list/container from a previous step (leave blank to auto-detect upstream records/items)",
        ),
        ConfigField(
            name="loop_variable",
            label="Item Variable Name",
            type=FieldType.TEXT,
            default="item",
            help_text="Variable name holding the current record on each iteration",
        ),
        ConfigField(
            name="range_start",
            label="Start Value",
            type=FieldType.NUMBER,
            default=0,
            help_text="Initial numeric value assigned to the index variable (e.g. 0)",
        ),
        ConfigField(
            name="range_end",
            label="End Value (Target)",
            type=FieldType.NUMBER,
            default=10,
            help_text="Target value where the loop stops",
        ),
        ConfigField(
            name="range_step",
            label="Step / Increment",
            type=FieldType.NUMBER,
            default=1,
            help_text="Amount added to index at Loop End on every pass (e.g. 1, 5, or -1)",
        ),
        ConfigField(
            name="range_inclusive",
            label="Include End Value (<=)",
            type=FieldType.BOOLEAN,
            default=False,
            help_text="When enabled, runs when index == End Value (<=); otherwise stops before End Value (<)",
        ),
        ConfigField(
            name="while_condition",
            label="Continue While Condition",
            type=FieldType.TEXT,
            placeholder="{{step2.output.has_more}} == true",
            default="",
            help_text="Expression evaluated before each pass; loop continues while true",
        ),
        ConfigField(
            name="initial_cursor",
            label="Initial Page / Cursor",
            type=FieldType.TEXT,
            default="1",
            help_text="Starting page number or cursor token",
        ),
        ConfigField(
            name="cursor_variable",
            label="Cursor Variable Name",
            type=FieldType.TEXT,
            default="cursor",
            help_text="Variable name storing the active cursor/page token",
        ),
        ConfigField(
            name="index_variable",
            label="Index / Counter Variable Name",
            type=FieldType.TEXT,
            default="index",
            help_text="Variable name for the current index or numeric counter",
        ),
        ConfigField(
            name="execution_mode",
            label="Execution Mode",
            type=FieldType.SELECT,
            options=["Sequential", "Parallel", "Concurrent (batch)"],
            default="Sequential",
        ),
        ConfigField(
            name="batch_size",
            label="Batch Size",
            type=FieldType.NUMBER,
            default=5,
            help_text="For concurrent mode - how many items to process at once",
        ),
        ConfigField(
            name="max_iterations",
            label="Max Iterations (Safety Limit)",
            type=FieldType.NUMBER,
            default=1000,
            help_text="Hard cap to prevent infinite loops",
        ),
    ]

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        mode = str(config.get("loop_mode") or "For Each (Container)")
        index_var = str(config.get("index_variable") or "index").strip() or "index"
        item_var = str(config.get("loop_variable") or "item").strip() or "item"
        max_iter = int(config.get("max_iterations") or 1000)

        if mode == "Fixed Range":
            start_val = float(config.get("range_start") if config.get("range_start") is not None else 0)
            end_val = float(config.get("range_end") if config.get("range_end") is not None else 10)
            step_val = float(config.get("range_step") if config.get("range_step") is not None else 1)
            inclusive = bool(config.get("range_inclusive", False))
            if step_val == 0:
                return ExecutionResult(success=False, error="Step / Increment cannot be 0")

            if start_val.is_integer() and step_val.is_integer() and end_val.is_integer():
                start_val, end_val, step_val = int(start_val), int(end_val), int(step_val)

            values: List[Any] = []
            cur = start_val
            while len(values) < max_iter:
                if step_val > 0:
                    cond = (cur <= end_val) if inclusive else (cur < end_val)
                else:
                    cond = (cur >= end_val) if inclusive else (cur > end_val)
                if not cond:
                    break
                values.append(cur)
                cur = cur + step_val

            first_val = values[0] if values else start_val
            return ExecutionResult(
                success=True,
                data={
                    "loop_mode": mode,
                    "items": values,
                    "count": len(values),
                    index_var: first_val,
                    item_var: first_val,
                    "range": {"start": start_val, "end": end_val, "step": step_val, "inclusive": inclusive},
                },
                logs=[f"Loop Start (Fixed Range): initialized {index_var}={first_val} -> {end_val} (step {step_val}, {len(values)} passes)"],
            )

        if mode == "While Condition":
            cond_expr = str(config.get("while_condition") or "")
            should_run = evaluate_loop_condition(cond_expr, inputs)
            return ExecutionResult(
                success=True,
                data={
                    "loop_mode": mode,
                    "should_continue": should_run,
                    index_var: 0,
                    "while_condition": cond_expr,
                },
                logs=[f"Loop Start (While): initial condition '{cond_expr}' -> {should_run}"],
            )

        if mode == "Pagination (Cursor)":
            cursor_var = str(config.get("cursor_variable") or "cursor").strip() or "cursor"
            init_cursor = config.get("initial_cursor", "1")
            return ExecutionResult(
                success=True,
                data={
                    "loop_mode": mode,
                    index_var: 0,
                    cursor_var: init_cursor,
                },
                logs=[f"Loop Start (Pagination): initialized {cursor_var}={init_cursor!r}"],
            )

        items = extract_container_items(inputs, str(config.get("array_source") or ""))
        capped = items[:max_iter]
        first_item = capped[0] if capped else None
        return ExecutionResult(
            success=True,
            data={
                "loop_mode": "For Each (Container)",
                "items": capped,
                "records": capped,
                "count": len(capped),
                index_var: 0,
                item_var: first_item,
            },
            logs=[f"Loop Start (For Each): loaded {len(capped)} record(s)"],
        )


@register_component
class LoopEndComponent(BaseComponent):
    component_type = "loop_end"
    category = "standard"
    name = "Loop End"
    description = "Advance loop counter/item, check exit criteria, and aggregate iteration outputs"
    icon = "??"

    config_fields = [
        ConfigField(
            name="paired_loop_id",
            label="Paired Loop Start Node",
            type=FieldType.SELECT,
            options=[],
            default="",
            required=True,
            help_text="Automatically detects the connected Loop Start node, or select from all Loop Start nodes in this workflow",
        ),
        ConfigField(
            name="next_cursor_source",
            label="Next Cursor Expression (Pagination)",
            type=FieldType.TEXT,
            placeholder="{{step2.output.next_cursor}}",
            default="",
            help_text="For Pagination loops: reference to the next page/cursor returned inside the loop body",
        ),
        ConfigField(
            name="aggregation_mode",
            label="Output Aggregation Mode",
            type=FieldType.SELECT,
            options=["Collect All as Array", "Flatten Arrays", "Keep Last Only", "Discard / None"],
            default="Collect All as Array",
            help_text="How outputs from all iterations are combined when the loop finishes",
        ),
        ConfigField(
            name="break_condition",
            label="Early Break Condition",
            type=FieldType.TEXT,
            placeholder="{{step2.output.done}} == true",
            default="",
            help_text="Stop the loop immediately when this condition evaluates to true",
        ),
        ConfigField(
            name="on_error",
            label="Error Handling",
            type=FieldType.SELECT,
            options=["Stop Loop on Error", "Skip Failed Iteration & Continue"],
            default="Stop Loop on Error",
        ),
    ]

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        collected = inputs.get("_loop_collected")
        if not isinstance(collected, list):
            collected = [inputs] if inputs else []

        agg_mode = str(config.get("aggregation_mode") or "Collect All as Array")
        if agg_mode == "Flatten Arrays":
            flat: List[Any] = []
            for entry in collected:
                if isinstance(entry, list):
                    flat.extend(entry)
                else:
                    flat.append(entry)
            output_items: Any = flat
        elif agg_mode == "Keep Last Only":
            output_items = collected[-1] if collected else None
        elif agg_mode == "Discard / None":
            output_items = []
        else:
            output_items = collected

        count = len(collected)
        return ExecutionResult(
            success=True,
            data={
                "items": output_items if isinstance(output_items, list) else ([output_items] if output_items is not None else []),
                "records": output_items if isinstance(output_items, list) else ([output_items] if output_items is not None else []),
                "result": output_items,
                "count": count,
                "aggregation_mode": agg_mode,
            },
            logs=[f"Loop End completed: {count} iteration(s) ({agg_mode})"],
        )
