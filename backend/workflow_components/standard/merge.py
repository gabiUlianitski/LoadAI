"""
Merge Component
Combine data from multiple sources
"""
from typing import Any, Dict
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


@register_component
class MergeComponent(BaseComponent):
    component_type = "merge"
    category = "standard"
    name = "Merge Data"
    description = "Combine multiple inputs"
    icon = "🔗"
    
    config_fields = [
        ConfigField(
            name="source1",
            label="Source 1",
            type=FieldType.TEXT,
            placeholder="{{step1.output}}",
            required=True,
        ),
        ConfigField(
            name="source2",
            label="Source 2",
            type=FieldType.TEXT,
            placeholder="{{step2.output}}",
            required=True,
        ),
        ConfigField(
            name="source3",
            label="Source 3 (Optional)",
            type=FieldType.TEXT,
            placeholder="{{step3.output}}",
        ),
        ConfigField(
            name="strategy",
            label="Merge Strategy",
            type=FieldType.SELECT,
            options=["Shallow Merge", "Deep Merge", "Array Concat", "Object Assign", "Custom Key"],
            default="Shallow Merge",
        ),
        ConfigField(
            name="merge_key",
            label="Merge Key",
            type=FieldType.TEXT,
            placeholder="id",
            help_text="Key to use for matching (for Custom Key strategy)",
        ),
        ConfigField(
            name="conflict_resolution",
            label="On Conflict",
            type=FieldType.SELECT,
            options=["Keep First", "Keep Last", "Keep Both", "Merge Arrays"],
            default="Keep Last",
        ),
    ]
    
    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        """Merge data from multiple sources"""
        strategy = config.get("strategy", "Shallow Merge")
        merge_key = config.get("merge_key", "id")
        conflict = config.get("conflict_resolution", "Keep Last")

        def as_dict(val: Any) -> Dict[str, Any]:
            if isinstance(val, dict):
                return val
            if isinstance(val, list) and len(val) == 1 and isinstance(val[0], dict):
                return val[0]
            return {"value": val} if val is not None else {}

        def deep_merge(a: Dict[str, Any], b: Dict[str, Any]) -> Dict[str, Any]:
            out = dict(a)
            for k, v in b.items():
                if k in out and isinstance(out[k], dict) and isinstance(v, dict):
                    out[k] = deep_merge(out[k], v)
                elif k in out and conflict == "Keep First":
                    continue
                elif k in out and conflict == "Merge Arrays" and isinstance(out[k], list) and isinstance(v, list):
                    out[k] = [*out[k], *v]
                else:
                    out[k] = v
            return out

        source_keys = sorted(
            [k for k in inputs.keys() if k.startswith("source") and k[6:].isdigit()],
            key=lambda k: int(k[6:])
        ) or ["source1", "source2"]
        raw_sources = [inputs.get(k) for k in source_keys]
        sources = [s for s in raw_sources if s is not None and s != ""]

        try:
            if strategy == "Array Concat":
                result = []
                for s in sources:
                    if isinstance(s, list):
                        result.extend(s)
                    elif s is not None:
                        result.append(s)
            elif strategy == "Deep Merge":
                result: Dict[str, Any] = {}
                for s in sources:
                    result = deep_merge(result, as_dict(s))
            elif strategy == "Custom Key":
                join_type = config.get("join_type", "Inner Join")
                parsed = []
                for i, k_name in enumerate(source_keys, start=1):
                    val = inputs.get(k_name)
                    if val is None or val == "": continue
                    jk = (config.get(f"merge_key_{i}") or merge_key or "id").strip()
                    raw_f = (config.get(f"merge_fields_{i}") or "").strip()
                    keep = [x.strip() for x in raw_f.split(",") if x.strip()] if raw_f else None
                    rows = val if isinstance(val, list) else (val['records'] if isinstance(val, dict) and isinstance(val.get('records'), list) else ([val] if isinstance(val, dict) else []))
                    by_k = {}
                    for r in rows:
                        if isinstance(r, dict) and jk in r:
                            f_row = {k: v for k, v in r.items() if keep is None or k in keep}
                            by_k[r[jk]] = f_row
                    parsed.append(by_k)
                if not parsed:
                    result = []
                else:
                    keys = set(parsed[0].keys())
                    for b in parsed[1:]:
                        keys = (keys & set(b.keys())) if join_type == "Inner Join" else (keys | set(b.keys()) if join_type == "Full Outer Join" else keys)
                    result = []
                    for k in [x for x in parsed[0].keys() if x in keys] + [x for b in parsed[1:] for x in b.keys() if x in keys and x not in parsed[0]]:
                        row = {}
                        for b in parsed:
                            if k in b: row = deep_merge(row, b[k])
                        result.append(row)
            else:
                # Shallow Merge / Object Assign
                result = {}
                for s in sources:
                    d = as_dict(s)
                    for k, v in d.items():
                        if k in result and conflict == "Keep First":
                            continue
                        result[k] = v

            return ExecutionResult(
                success=True,
                data=result,
                logs=[f"Merged {len(sources)} source(s) using '{strategy}' strategy"]
            )
        except Exception as e:
            return ExecutionResult(
                success=False,
                error=str(e),
            )
