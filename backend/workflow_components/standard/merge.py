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

        def as_rows(val: Any) -> list:
            if isinstance(val, dict) and isinstance(val.get("records"), list):
                val = val["records"]
            if isinstance(val, list):
                return val
            return [val]

        source_keys = sorted(
            (k for k in inputs if k.startswith("source") and k[6:].isdigit() and inputs[k] is not None and inputs[k] != ""),
            key=lambda k: int(k[6:]),
        )
        if not source_keys:
            return ExecutionResult(success=False, error="Merge Data received no inputs. Connect at least two steps to it.")
        sources = [as_rows(inputs[k]) for k in source_keys]

        if strategy not in ("Array Concat", "Custom Key"):
            for key, rows in zip(source_keys, sources):
                if len(rows) > 1:
                    return ExecutionResult(success=False, error=(
                        f"'{strategy}' combines single records, but Source {key[6:]} has {len(rows)} rows. "
                        "Use 'Array Concat' to append rows or 'Custom Key' to join them."
                    ))

        try:
            if strategy == "Array Concat":
                records = [r for rows in sources for r in rows]
            elif strategy == "Custom Key":
                records = self._join(source_keys, sources, config, deep_merge)
            else:
                result: Dict[str, Any] = {}
                for rows in sources:
                    d = as_dict(rows) if rows else {}
                    if strategy == "Deep Merge":
                        result = deep_merge(result, d)
                        continue
                    for k, v in d.items():
                        if k in result and conflict == "Keep First":
                            continue
                        result[k] = v
                records = [result] if result else []

            return ExecutionResult(
                success=True,
                data={"records": records},
                logs=[f"Merged {len(sources)} source(s) using '{strategy}' strategy: {len(records)} record(s)"]
            )
        except Exception as e:
            return ExecutionResult(
                success=False,
                error=str(e),
            )

    @staticmethod
    def _join(source_keys, sources, config: Dict[str, Any], deep_merge) -> list:
        """Join rows on each source's key. Repeated keys give one output row per match, as in SQL."""
        join_type = config.get("join_type", "Inner Join")
        joined: list = []
        for pos, (name, rows) in enumerate(zip(source_keys, sources)):
            num = name[6:]
            key_field = str(config.get(f"merge_key_{num}") or config.get("merge_key") or "id").strip()
            keep = {f.strip() for f in str(config.get(f"merge_fields_{num}") or "").split(",") if f.strip()}
            # (key, row) pairs; a missing key is None and never matches another row
            pairs = [
                (r.get(key_field), {k: v for k, v in r.items() if not keep or k in keep})
                for r in rows if isinstance(r, dict)
            ]
            if pos == 0:
                joined = pairs
                continue
            by_key: Dict[Any, list] = {}
            for key, row in pairs:
                if key is not None:
                    by_key.setdefault(key, []).append(row)
            matched = set()
            result: list = []
            for key, left in joined:
                hits = by_key.get(key) if key is not None else None
                if hits:
                    matched.add(key)
                    result.extend((key, deep_merge(left, right)) for right in hits)
                elif join_type != "Inner Join":
                    result.append((key, left))
            if join_type == "Full Outer Join":
                result.extend((key, row) for key, row in pairs if key is None or key not in matched)
            joined = result
        return [row for _, row in joined]
