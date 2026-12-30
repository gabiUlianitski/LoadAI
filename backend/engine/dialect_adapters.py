"""Pluggable Connector Dialect & Auto-DDL Type Adapter Registry for LoadAI.

HOW TO ADD A NEW CONNECTOR TYPE IN THE FUTURE:
1. Subclass `BaseConnectorTypeAdapter` (see `FutureConnectorTemplateAdapter` below).
2. Implement `map_canonical_to_native(field: FieldSchema) -> str` and `coerce_value(field: FieldSchema, val: Any) -> Any`.
3. Register it with `@register_dialect_adapter("your_connector_type", aliases=["alias1"])`.
4. All Auto-DDL (`Create Table` / collection / base schema) and target writers will automatically use it.
"""
from __future__ import annotations

import json
from abc import ABC, abstractmethod
from typing import Any, Dict, List, Optional, Type

from engine.schema_types import FieldSchema, LoadAIType, canonical_to_ddl_type


class BaseConnectorTypeAdapter(ABC):
    dialect_name: str = "generic"
    supports_sql_ddl: bool = True

    @abstractmethod
    def map_canonical_to_native(self, field: FieldSchema) -> str:
        """Convert a LoadAI FieldSchema into the target connector's native column/field type."""

    def build_create_table_ddl(
        self,
        table_name: str,
        fields: List[FieldSchema],
        quote_fn=lambda ident: f'"{ident}"',
    ) -> str:
        """Generate dialect-accurate CREATE TABLE / schema DDL from canonical FieldSchemas."""
        col_defs: List[str] = []
        for f in fields:
            native_t = self.map_canonical_to_native(f)
            col_sql = f"{quote_fn(f.name)} {native_t}"
            if f.primary_key:
                col_sql += " PRIMARY KEY"
            elif not f.nullable:
                col_sql += " NOT NULL"
            col_defs.append(col_sql)
        return f"CREATE TABLE IF NOT EXISTS {quote_fn(table_name)} ({', '.join(col_defs)})"

    def coerce_value(self, field: FieldSchema, val: Any) -> Any:
        """Optional target-specific value coercion before insert/upsert."""
        if val is None:
            return None
        if field.type in (LoadAIType.ARRAY.value, LoadAIType.OBJECT.value) and not isinstance(val, str):
            return json.dumps(val, default=str)
        return val


_ADAPTER_REGISTRY: Dict[str, BaseConnectorTypeAdapter] = {}


def register_dialect_adapter(name: str, aliases: Optional[List[str]] = None):
    def _decorator(cls: Type[BaseConnectorTypeAdapter]):
        inst = cls()
        _ADAPTER_REGISTRY[name.strip().lower()] = inst
        for al in aliases or []:
            _ADAPTER_REGISTRY[al.strip().lower()] = inst
        return cls
    return _decorator


def get_dialect_adapter(dialect_or_connector_type: str) -> BaseConnectorTypeAdapter:
    key = str(dialect_or_connector_type or "postgres").strip().lower()
    if key in _ADAPTER_REGISTRY:
        return _ADAPTER_REGISTRY[key]
    for reg_k, adapter in _ADAPTER_REGISTRY.items():
        if reg_k in key:
            return adapter
    return _ADAPTER_REGISTRY["postgres"]


def list_registered_dialects() -> List[str]:
    return sorted(set(a.dialect_name for a in _ADAPTER_REGISTRY.values()))


@register_dialect_adapter("postgres", aliases=["postgresql", "pg", "rdb-postgres", "supabase", "neon"])
class PostgresTypeAdapter(BaseConnectorTypeAdapter):
    dialect_name = "postgres"

    def map_canonical_to_native(self, field: FieldSchema) -> str:
        return canonical_to_ddl_type(field, dialect="postgres")


@register_dialect_adapter("mssql", aliases=["sqlserver", "sql_server", "azure_sql", "tsql"])
class MssqlTypeAdapter(BaseConnectorTypeAdapter):
    dialect_name = "mssql"

    def map_canonical_to_native(self, field: FieldSchema) -> str:
        return canonical_to_ddl_type(field, dialect="mssql")

    def build_create_table_ddl(self, table_name: str, fields: List[FieldSchema], quote_fn=lambda i: f"[{i}]") -> str:
        col_defs: List[str] = []
        for f in fields:
            native_t = self.map_canonical_to_native(f)
            col_sql = f"[{f.name}] {native_t}"
            if f.primary_key:
                col_sql += " PRIMARY KEY"
            elif not f.nullable:
                col_sql += " NOT NULL"
            col_defs.append(col_sql)
        return f"IF OBJECT_ID(N'{table_name}', N'U') IS NULL CREATE TABLE [{table_name}] ({', '.join(col_defs)})"


@register_dialect_adapter("oracle", aliases=["oracledb", "oci", "autonomous_db"])
class OracleTypeAdapter(BaseConnectorTypeAdapter):
    dialect_name = "oracle"

    def map_canonical_to_native(self, field: FieldSchema) -> str:
        return canonical_to_ddl_type(field, dialect="oracle")

    def build_create_table_ddl(self, table_name: str, fields: List[FieldSchema], quote_fn=lambda i: f'"{i.upper()}"') -> str:
        col_defs: List[str] = []
        for f in fields:
            native_t = self.map_canonical_to_native(f)
            col_sql = f'"{f.name.upper()}" {native_t}'
            if f.type in (LoadAIType.ARRAY.value, LoadAIType.OBJECT.value):
                col_sql += f' CHECK ("{f.name.upper()}" IS JSON)'
            if f.primary_key:
                col_sql += " PRIMARY KEY"
            elif not f.nullable:
                col_sql += " NOT NULL"
            col_defs.append(col_sql)
        return f'CREATE TABLE "{table_name.upper()}" ({", ".join(col_defs)})'


@register_dialect_adapter("mysql", aliases=["mariadb"])
class MysqlTypeAdapter(BaseConnectorTypeAdapter):
    dialect_name = "mysql"
    def map_canonical_to_native(self, field: FieldSchema) -> str: return canonical_to_ddl_type(field, dialect="mysql")

@register_dialect_adapter("sqlite", aliases=["sqlite3"])
class SqliteTypeAdapter(BaseConnectorTypeAdapter):
    dialect_name = "sqlite"
    def map_canonical_to_native(self, field: FieldSchema) -> str: return canonical_to_ddl_type(field, dialect="sqlite")

@register_dialect_adapter("airtable", aliases=["airtable-target", "airtable-source"])
class AirtableTypeAdapter(BaseConnectorTypeAdapter):
    dialect_name = "airtable"
    supports_sql_ddl = False

    def map_canonical_to_native(self, field: FieldSchema) -> str:
        return {
            LoadAIType.STRING.value: "singleLineText",
            LoadAIType.INT64.value: "number",
            LoadAIType.DECIMAL.value: "number",
            LoadAIType.FLOAT64.value: "number",
            LoadAIType.BOOLEAN.value: "checkbox",
            LoadAIType.DATE.value: "date",
            LoadAIType.TIMESTAMP.value: "dateTime",
            LoadAIType.UUID.value: "singleLineText",
            LoadAIType.ARRAY.value: "multipleSelects",
            LoadAIType.OBJECT.value: "multilineText",
            LoadAIType.BINARY.value: "multipleAttachments",
            LoadAIType.VECTOR.value: "multilineText",
        }.get(field.type, "singleLineText")

    def build_airtable_field_schema(self, fields: List[FieldSchema]) -> List[Dict[str, Any]]:
        out: List[Dict[str, Any]] = []
        for f in fields:
            at_type = self.map_canonical_to_native(f)
            spec: Dict[str, Any] = {"name": f.name, "type": at_type}
            if at_type == "number":
                spec["options"] = {"precision": 0 if f.type == LoadAIType.INT64.value else (f.scale or 2)}
            elif at_type == "checkbox":
                spec["options"] = {"icon": "check", "color": "greenBright"}
            elif at_type in ("date", "dateTime"):
                spec["options"] = {"dateFormat": {"name": "iso"}}
            out.append(spec)
        return out


@register_dialect_adapter("vectordb", aliases=["vector-target", "pgvector", "qdrant", "pinecone", "milvus", "chroma", "weaviate"])
class VectorDBTypeAdapter(BaseConnectorTypeAdapter):
    dialect_name = "vectordb"
    supports_sql_ddl = False

    def map_canonical_to_native(self, field: FieldSchema) -> str:
        return {
            LoadAIType.VECTOR.value: f"dense_vector({field.dimensions or 1536})",
            LoadAIType.STRING.value: "keyword",
            LoadAIType.UUID.value: "keyword",
            LoadAIType.INT64.value: "integer",
            LoadAIType.DECIMAL.value: "float",
            LoadAIType.FLOAT64.value: "float",
            LoadAIType.BOOLEAN.value: "bool",
            LoadAIType.DATE.value: "datetime",
            LoadAIType.TIMESTAMP.value: "datetime",
            LoadAIType.ARRAY.value: "keyword[]" if field.element_type == LoadAIType.STRING.value else "json_payload",
            LoadAIType.OBJECT.value: "json_payload",
            LoadAIType.BINARY.value: "skip_binary",
        }.get(field.type, "keyword")

    def coerce_value(self, field: FieldSchema, val: Any) -> Any:
        if val is None:
            return None
        if field.type == LoadAIType.VECTOR.value and isinstance(val, list):
            return [float(x) for x in val]
        if field.type == LoadAIType.ARRAY.value and isinstance(val, list):
            if field.element_type in (LoadAIType.STRING.value, LoadAIType.INT64.value):
                return val
            return json.dumps(val, default=str)
        if field.type == LoadAIType.OBJECT.value and isinstance(val, dict):
            return json.dumps(val, default=str)
        return val


# ==============================================================================
# PLACEHOLDER TEMPLATE FOR FUTURE CONNECTOR TYPES
# Copy & register this class whenever a new connector is added to LoadAI.
# ==============================================================================
class FutureConnectorTemplateAdapter(BaseConnectorTypeAdapter):
    """Template placeholder: copy this class & decorate with @register_dialect_adapter('new_type')."""
    dialect_name = "future_connector_placeholder"

    def map_canonical_to_native(self, field: FieldSchema) -> str:
        # TODO: Map each LoadAIType (STRING, INT64, DECIMAL, FLOAT64, BOOLEAN, DATE, TIMESTAMP, UUID, ARRAY, OBJECT, BINARY, VECTOR)
        # to the target connector's native type definition so zero data precision is lost.
        return canonical_to_ddl_type(field, dialect="postgres")
