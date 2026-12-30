"""LoadAI Canonical Type System & Pre-Compiled High-Speed Dialect Converters."""
from __future__ import annotations

import json
import re
import uuid as _uuid
from dataclasses import dataclass, asdict
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from enum import Enum
from typing import Any, Callable, Dict, List, Optional, Sequence


class LoadAIType(str, Enum):
    STRING = "STRING"
    INT64 = "INT64"
    DECIMAL = "DECIMAL"
    FLOAT64 = "FLOAT64"
    BOOLEAN = "BOOLEAN"
    DATE = "DATE"
    TIMESTAMP = "TIMESTAMP"
    UUID = "UUID"
    ARRAY = "ARRAY"
    OBJECT = "OBJECT"
    BINARY = "BINARY"
    VECTOR = "VECTOR"
    UNKNOWN = "UNKNOWN"


SHORT_TYPE_LABELS: Dict[str, str] = {
    "STRING": "STR",
    "INT64": "INT",
    "DECIMAL": "DEC",
    "FLOAT64": "FLT",
    "BOOLEAN": "BOOL",
    "DATE": "DATE",
    "TIMESTAMP": "TS",
    "UUID": "UUID",
    "ARRAY": "ARR",
    "OBJECT": "OBJ",
    "BINARY": "BIN",
    "VECTOR": "VEC",
    "UNKNOWN": "ANY",
}


@dataclass
class FieldSchema:
    name: str
    type: str = LoadAIType.STRING.value
    nullable: bool = True
    precision: Optional[int] = None
    scale: Optional[int] = None
    max_length: Optional[int] = None
    with_timezone: bool = True
    element_type: Optional[str] = None
    dimensions: Optional[int] = None
    primary_key: bool = False
    native_type: Optional[str] = None

    def to_dict(self) -> Dict[str, Any]:
        d = {k: v for k, v in asdict(self).items() if v is not None}
        d["short_label"] = SHORT_TYPE_LABELS.get(self.type, "ANY")
        return d

    @classmethod
    def from_dict(cls, data: Dict[str, Any]) -> "FieldSchema":
        return cls(
            name=str(data.get("name") or ""),
            type=str(data.get("type") or LoadAIType.STRING.value),
            nullable=bool(data.get("nullable", True)),
            precision=data.get("precision"),
            scale=data.get("scale"),
            max_length=data.get("max_length"),
            with_timezone=bool(data.get("with_timezone", True)),
            element_type=data.get("element_type"),
            dimensions=data.get("dimensions"),
            primary_key=bool(data.get("primary_key", False)),
            native_type=data.get("native_type"),
        )


_ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_ISO_TS_RE = re.compile(r"^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}")
_UUID_RE = re.compile(r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")


def _detect_scalar_type(val: Any) -> str:
    if val is None:
        return LoadAIType.UNKNOWN.value
    if isinstance(val, bool):
        return LoadAIType.BOOLEAN.value
    if isinstance(val, int):
        return LoadAIType.INT64.value
    if isinstance(val, Decimal):
        return LoadAIType.DECIMAL.value
    if isinstance(val, float):
        return LoadAIType.FLOAT64.value
    if isinstance(val, datetime):
        return LoadAIType.TIMESTAMP.value
    if isinstance(val, date):
        return LoadAIType.DATE.value
    if isinstance(val, _uuid.UUID):
        return LoadAIType.UUID.value
    if isinstance(val, (bytes, bytearray, memoryview)):
        return LoadAIType.BINARY.value
    if isinstance(val, list):
        if val and all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in val) and len(val) >= 32:
            return LoadAIType.VECTOR.value
        return LoadAIType.ARRAY.value
    if isinstance(val, dict):
        return LoadAIType.OBJECT.value
    if isinstance(val, str):
        s = val.strip()
        if not s:
            return LoadAIType.STRING.value
        if len(s) == 36 and _UUID_RE.match(s):
            return LoadAIType.UUID.value
        if len(s) == 10 and _ISO_DATE_RE.match(s):
            return LoadAIType.DATE.value
        if len(s) >= 19 and _ISO_TS_RE.match(s):
            return LoadAIType.TIMESTAMP.value
        return LoadAIType.STRING.value
    return LoadAIType.STRING.value


_WIDEN_PRECEDENCE = {
    (LoadAIType.INT64.value, LoadAIType.DECIMAL.value): LoadAIType.DECIMAL.value,
    (LoadAIType.DECIMAL.value, LoadAIType.INT64.value): LoadAIType.DECIMAL.value,
    (LoadAIType.INT64.value, LoadAIType.FLOAT64.value): LoadAIType.FLOAT64.value,
    (LoadAIType.FLOAT64.value, LoadAIType.INT64.value): LoadAIType.FLOAT64.value,
    (LoadAIType.DECIMAL.value, LoadAIType.FLOAT64.value): LoadAIType.FLOAT64.value,
    (LoadAIType.FLOAT64.value, LoadAIType.DECIMAL.value): LoadAIType.FLOAT64.value,
    (LoadAIType.DATE.value, LoadAIType.TIMESTAMP.value): LoadAIType.TIMESTAMP.value,
    (LoadAIType.TIMESTAMP.value, LoadAIType.DATE.value): LoadAIType.TIMESTAMP.value,
}


def _widen_types(t1: str, t2: str) -> str:
    if t1 == LoadAIType.UNKNOWN.value:
        return t2
    if t2 == LoadAIType.UNKNOWN.value or t1 == t2:
        return t1
    if (t1, t2) in _WIDEN_PRECEDENCE:
        return _WIDEN_PRECEDENCE[(t1, t2)]
    return LoadAIType.STRING.value


def infer_schema_from_records(
    records: Sequence[Dict[str, Any]],
    sample_limit: int = 200,
    existing_schema: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """Infer canonical field schema from up to `sample_limit` rows in <0.5ms."""
    existing_map: Dict[str, FieldSchema] = {}
    if isinstance(existing_schema, dict):
        for fd in existing_schema.get("fields") or []:
            if isinstance(fd, dict) and fd.get("name"):
                fs = FieldSchema.from_dict(fd)
                existing_map[fs.name] = fs

    if not records:
        return {"fields": [fs.to_dict() for fs in existing_map.values()]}

    field_order: List[str] = list(existing_map.keys())
    inferred_types: Dict[str, str] = {k: v.type for k, v in existing_map.items()}
    nullable_flags: Dict[str, bool] = {k: v.nullable for k, v in existing_map.items()}
    elem_types: Dict[str, Optional[str]] = {k: v.element_type for k, v in existing_map.items()}
    vec_dims: Dict[str, Optional[int]] = {k: v.dimensions for k, v in existing_map.items()}

    for row in records[:sample_limit]:
        if not isinstance(row, dict):
            continue
        for k, val in row.items():
            if k not in inferred_types:
                field_order.append(k)
                inferred_types[k] = LoadAIType.UNKNOWN.value
                nullable_flags[k] = False
                elem_types[k] = None
                vec_dims[k] = None
            if val is None:
                nullable_flags[k] = True
                continue
            dt = _detect_scalar_type(val)
            inferred_types[k] = _widen_types(inferred_types[k], dt)
            if dt == LoadAIType.ARRAY.value and isinstance(val, list) and val:
                sub_t = LoadAIType.UNKNOWN.value
                for item in val[:20]:
                    if item is not None:
                        sub_t = _widen_types(sub_t, _detect_scalar_type(item))
                if sub_t != LoadAIType.UNKNOWN.value:
                    prev_el = elem_types[k]
                    elem_types[k] = _widen_types(prev_el, sub_t) if prev_el else sub_t
            elif dt == LoadAIType.VECTOR.value and isinstance(val, list):
                vec_dims[k] = len(val)

    out_fields: List[Dict[str, Any]] = []
    for k in field_order:
        base = existing_map.get(k)
        final_t = inferred_types[k] if inferred_types[k] != LoadAIType.UNKNOWN.value else LoadAIType.STRING.value
        fs = FieldSchema(
            name=k,
            type=final_t,
            nullable=nullable_flags.get(k, True),
            precision=base.precision if base else (38 if final_t == LoadAIType.DECIMAL.value else None),
            scale=base.scale if base else (9 if final_t == LoadAIType.DECIMAL.value else None),
            max_length=base.max_length if base else None,
            with_timezone=base.with_timezone if base else True,
            element_type=elem_types.get(k),
            dimensions=vec_dims.get(k),
            primary_key=base.primary_key if base else False,
            native_type=base.native_type if base else None,
        )
        out_fields.append(fs.to_dict())

    return {"fields": out_fields}


def native_sql_type_to_canonical(native_type: str) -> str:
    """Map PostgreSQL, MSSQL, or Oracle native SQL type names to LoadAIType."""
    nt = str(native_type or "").strip().lower()
    if not nt:
        return LoadAIType.STRING.value
    if "vector" in nt:
        return LoadAIType.VECTOR.value
    if any(k in nt for k in ("json", "jsonb")):
        return LoadAIType.OBJECT.value
    if nt.endswith("[]") or "array" in nt:
        return LoadAIType.ARRAY.value
    if "uuid" in nt or "uniqueidentifier" in nt:
        return LoadAIType.UUID.value
    if any(k in nt for k in ("bool", "bit")):
        return LoadAIType.BOOLEAN.value
    if any(k in nt for k in ("smallint", "integer", "bigint", "int", "tinyint", "serial")):
        if "point" not in nt and "interval" not in nt:
            return LoadAIType.INT64.value
    if any(k in nt for k in ("numeric", "decimal", "number", "money", "smallmoney")):
        return LoadAIType.DECIMAL.value
    if any(k in nt for k in ("double", "real", "float", "binary_double", "binary_float")):
        return LoadAIType.FLOAT64.value
    if "timestamp" in nt or "datetime" in nt or "smalldatetime" in nt:
        return LoadAIType.TIMESTAMP.value
    if nt == "date":
        return LoadAIType.DATE.value
    if any(k in nt for k in ("bytea", "binary", "varbinary", "blob", "raw", "image")):
        return LoadAIType.BINARY.value
    return LoadAIType.STRING.value


def canonical_to_ddl_type(field_schema: FieldSchema, dialect: str = "postgres") -> str:
    """Translate a LoadAI FieldSchema into native Postgres, MSSQL, or Oracle DDL type."""
    d = dialect.strip().lower()
    t = field_schema.type
    if d == "mssql":
        mapping = {
            LoadAIType.STRING.value: f"NVARCHAR({field_schema.max_length})" if field_schema.max_length else "NVARCHAR(MAX)",
            LoadAIType.INT64.value: "BIGINT",
            LoadAIType.DECIMAL.value: f"DECIMAL({field_schema.precision or 38},{field_schema.scale or 9})",
            LoadAIType.FLOAT64.value: "FLOAT",
            LoadAIType.BOOLEAN.value: "BIT",
            LoadAIType.DATE.value: "DATE",
            LoadAIType.TIMESTAMP.value: "DATETIMEOFFSET" if field_schema.with_timezone else "DATETIME2",
            LoadAIType.UUID.value: "UNIQUEIDENTIFIER",
            LoadAIType.ARRAY.value: "NVARCHAR(MAX)",
            LoadAIType.OBJECT.value: "NVARCHAR(MAX)",
            LoadAIType.BINARY.value: "VARBINARY(MAX)",
            LoadAIType.VECTOR.value: f"VECTOR({field_schema.dimensions or 1536})",
        }
        return mapping.get(t, "NVARCHAR(MAX)")
    if d == "oracle":
        mapping = {
            LoadAIType.STRING.value: f"VARCHAR2({min(field_schema.max_length, 4000)})" if field_schema.max_length else "CLOB",
            LoadAIType.INT64.value: "NUMBER(19,0)",
            LoadAIType.DECIMAL.value: f"NUMBER({field_schema.precision or 38},{field_schema.scale or 9})",
            LoadAIType.FLOAT64.value: "BINARY_DOUBLE",
            LoadAIType.BOOLEAN.value: "NUMBER(1,0)",
            LoadAIType.DATE.value: "DATE",
            LoadAIType.TIMESTAMP.value: "TIMESTAMP WITH TIME ZONE" if field_schema.with_timezone else "TIMESTAMP",
            LoadAIType.UUID.value: "VARCHAR2(36)",
            LoadAIType.ARRAY.value: "CLOB",
            LoadAIType.OBJECT.value: "CLOB",
            LoadAIType.BINARY.value: "BLOB",
            LoadAIType.VECTOR.value: f"VECTOR({field_schema.dimensions or 1536}, FLOAT32)",
        }
        return mapping.get(t, "CLOB")
    if d in ("mysql", "mariadb"):
        return {LoadAIType.STRING.value: f"VARCHAR({min(field_schema.max_length, 16383)})" if field_schema.max_length else "LONGTEXT", LoadAIType.INT64.value: "BIGINT", LoadAIType.DECIMAL.value: f"DECIMAL({field_schema.precision or 38},{field_schema.scale or 9})", LoadAIType.FLOAT64.value: "DOUBLE", LoadAIType.BOOLEAN.value: "TINYINT(1)", LoadAIType.DATE.value: "DATE", LoadAIType.TIMESTAMP.value: "DATETIME(6)", LoadAIType.UUID.value: "CHAR(36)", LoadAIType.ARRAY.value: "JSON", LoadAIType.OBJECT.value: "JSON", LoadAIType.BINARY.value: "LONGBLOB", LoadAIType.VECTOR.value: "JSON"}.get(t, "LONGTEXT")
    if d == "sqlite":
        return {LoadAIType.INT64.value: "INTEGER", LoadAIType.DECIMAL.value: "REAL", LoadAIType.FLOAT64.value: "REAL", LoadAIType.BOOLEAN.value: "INTEGER", LoadAIType.BINARY.value: "BLOB"}.get(t, "TEXT")
    mapping = {
        LoadAIType.STRING.value: f"VARCHAR({field_schema.max_length})" if field_schema.max_length else "TEXT",
        LoadAIType.INT64.value: "BIGINT",
        LoadAIType.DECIMAL.value: f"NUMERIC({field_schema.precision or 38},{field_schema.scale or 9})",
        LoadAIType.FLOAT64.value: "DOUBLE PRECISION",
        LoadAIType.BOOLEAN.value: "BOOLEAN",
        LoadAIType.DATE.value: "DATE",
        LoadAIType.TIMESTAMP.value: "TIMESTAMPTZ" if field_schema.with_timezone else "TIMESTAMP",
        LoadAIType.UUID.value: "UUID",
        LoadAIType.ARRAY.value: "JSONB",
        LoadAIType.OBJECT.value: "JSONB",
        LoadAIType.BINARY.value: "BYTEA",
        LoadAIType.VECTOR.value: f"vector({field_schema.dimensions or 1536})",
    }
    return mapping.get(t, "TEXT")


def compile_pg_column_coercer(dt_kind: str) -> Callable[[Any], Any]:
    """Compile a direct per-column converter function ONCE per batch for zero inner-loop branching."""
    dt = str(dt_kind or "").strip().lower()
    if not dt:
        return lambda v: v
    if dt in ("text", "character varying", "character", "varchar", "char", "citext", "name"):
        return lambda val: val if (val is None or isinstance(val, str)) else (json.dumps(val, default=str) if isinstance(val, (dict, list)) else str(val))
    if dt in ("smallint", "integer", "bigint"):
        def _to_int(val: Any) -> Any:
            if val is None: return None
            if isinstance(val, bool): return int(val)
            if isinstance(val, int): return val
            s = str(val).strip()
            if not s: return None
            try: return int(float(s))
            except (ValueError, TypeError): return val
        return _to_int
    if dt in ("numeric", "decimal", "money"):
        def _to_dec(val: Any) -> Any:
            if val is None or isinstance(val, Decimal): return val
            if isinstance(val, bool): return Decimal(int(val))
            if isinstance(val, int): return Decimal(val)
            s = str(val).strip()
            if not s: return None
            try: return Decimal(s)
            except InvalidOperation: return val
        return _to_dec
    if dt in ("real", "double precision", "float"):
        def _to_float(val: Any) -> Any:
            if val is None or isinstance(val, float): return val
            if isinstance(val, (int, Decimal)): return float(val)
            s = str(val).strip()
            if not s: return None
            try: return float(s)
            except (ValueError, TypeError): return val
        return _to_float
    if dt == "boolean":
        def _to_bool(val: Any) -> Any:
            if val is None or isinstance(val, bool): return val
            if isinstance(val, (int, float)): return bool(val)
            s = str(val).strip().lower()
            if s in ("true", "t", "1", "yes", "y", "on"): return True
            if s in ("false", "f", "0", "no", "n", "off", ""): return False
            return val
        return _to_bool
    if "timestamp" in dt:
        def _to_ts(val: Any) -> Any:
            if val is None or isinstance(val, datetime): return val
            if isinstance(val, date): return datetime(val.year, val.month, val.day)
            s = str(val).strip()
            if not s: return None
            if s.endswith("Z"): s = s[:-1] + "+00:00"
            try: return datetime.fromisoformat(s)
            except ValueError: return val
        return _to_ts
    if dt == "date":
        def _to_date(val: Any) -> Any:
            if val is None or (isinstance(val, date) and not isinstance(val, datetime)): return val
            if isinstance(val, datetime): return val.date()
            s = str(val).strip()
            if not s: return None
            try: return date.fromisoformat(s[:10])
            except ValueError: return val
        return _to_date
    if dt == "uuid":
        def _to_uuid(val: Any) -> Any:
            if val is None or isinstance(val, _uuid.UUID): return val
            s = str(val).strip()
            if not s: return None
            try: return _uuid.UUID(s)
            except ValueError: return val
        return _to_uuid
    if dt in ("json", "jsonb"):
        return lambda val: val if (val is None or isinstance(val, str)) else json.dumps(val, default=str)
    return lambda v: v
