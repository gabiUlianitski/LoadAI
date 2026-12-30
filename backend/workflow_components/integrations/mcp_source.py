from __future__ import annotations
import json, os, shlex
from contextlib import asynccontextmanager
from typing import Any, Dict, List, Optional, Tuple
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


def _parse_json_dict(raw: Any, label: str) -> Dict[str, Any]:
    if not raw:
        return {}
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str):
        s = raw.strip()
        if not s:
            return {}
        val = json.loads(s)
        if not isinstance(val, dict):
            raise ValueError(f"{label} must be a JSON object")
        return val
    raise ValueError(f"{label} must be a JSON object")


async def resolve_mcp_config(config: Dict[str, Any]) -> Dict[str, Any]:
    merged: Dict[str, Any] = dict(config or {})
    conn_id = str(merged.get("connector_id") or "").strip()
    if conn_id:
        from engine.connectors import load_connector
        conn = await load_connector(conn_id)
        if conn is None:
            raise ValueError(f"MCP Connector '{conn_id}' not found")
        conn_cfg = {**(conn.get("config") or {}), **(conn.get("credentials") or {})}
        if conn_cfg.get("api_key") and not conn_cfg.get("headers_json"):
            conn_cfg["headers_json"] = {"Authorization": f"Bearer {conn_cfg['api_key']}"}
        for k, v in conn_cfg.items():
            if merged.get(k) in (None, ""):
                merged[k] = v
    return merged


def stdio_allowed() -> bool:
    """stdio starts a program on this server, so shared (SaaS) servers must opt in with MCP_ALLOW_STDIO=true."""
    override = os.getenv("MCP_ALLOW_STDIO", "").strip().lower()
    if override:
        return override in ("1", "true", "yes")
    return os.getenv("DEPLOYMENT_MODE", "self_hosted").strip().lower() == "self_hosted"


@asynccontextmanager
async def open_mcp_session(raw_config: Dict[str, Any]):
    config = await resolve_mcp_config(raw_config)
    transport = str(config.get("transport") or "streamable_http").strip().lower()
    if transport == "stdio" and not stdio_allowed():
        raise ValueError("MCP stdio is disabled on this server because it starts a program on it. Use streamable_http or sse.")

    from mcp import ClientSession, StdioServerParameters
    from mcp.client.stdio import stdio_client

    if transport == "stdio":
        command = str(config.get("command") or "").strip()
        if not command:
            raise ValueError("MCP Stdio Command is required (e.g. npx, python, uvx)")
        raw_args = config.get("args") or ""
        args = [str(a) for a in raw_args] if isinstance(raw_args, list) else (
            shlex.split(str(raw_args), posix=False) if str(raw_args).strip() else []
        )
        env_map = _parse_json_dict(config.get("env_json"), "Environment Variables")
        merged_env = {**os.environ, **{str(k): str(v) for k, v in env_map.items()}} if env_map else None
        params = StdioServerParameters(command=command, args=args, env=merged_env)
        async with stdio_client(params) as (read_stream, write_stream):
            async with ClientSession(read_stream, write_stream) as session:
                await session.initialize()
                yield session
    elif transport == "sse":
        from mcp.client.sse import sse_client
        url = str(config.get("server_url") or "").strip()
        if not url:
            raise ValueError("MCP Server URL is required")
        headers = {str(k): str(v) for k, v in _parse_json_dict(config.get("headers_json"), "HTTP Headers").items()}
        async with sse_client(url=url, headers=headers or None) as (read_stream, write_stream):
            async with ClientSession(read_stream, write_stream) as session:
                await session.initialize()
                yield session
    else:
        from mcp.client.streamable_http import create_mcp_http_client, streamable_http_client
        url = str(config.get("server_url") or "").strip()
        if not url:
            raise ValueError("MCP Server URL is required")
        headers = {str(k): str(v) for k, v in _parse_json_dict(config.get("headers_json"), "HTTP Headers").items()}
        async with streamable_http_client(url=url, http_client=create_mcp_http_client(headers=headers) if headers else None) as (read_stream, write_stream):
            async with ClientSession(read_stream, write_stream) as session:
                await session.initialize()
                yield session


def _normalize_payload(payload: Any, records_path: str = "", source_tag: str = "mcp") -> List[Dict[str, Any]]:
    if payload is None:
        return []
    if isinstance(payload, str):
        s = payload.strip()
        if not s:
            return []
        try:
            payload = json.loads(s)
        except json.JSONDecodeError:
            lines = [ln.strip() for ln in s.splitlines() if ln.strip()]
            if len(lines) > 1 and all(ln.startswith("{") and ln.endswith("}") for ln in lines):
                try:
                    payload = [json.loads(ln) for ln in lines]
                except json.JSONDecodeError:
                    return [{"id": f"{source_tag}_1", "text": s, "source": source_tag}]
            else:
                return [{"id": f"{source_tag}_1", "text": s, "source": source_tag}]

    if records_path and isinstance(payload, dict):
        cur: Any = payload
        for part in records_path.split("."):
            cur = cur.get(part) if isinstance(cur, dict) else None
        if cur is not None:
            payload = cur

    if isinstance(payload, dict):
        for key in ("records", "items", "results", "rows", "data", "documents", "entries"):
            if isinstance(payload.get(key), list):
                payload = payload[key]
                break

    items = payload if isinstance(payload, list) else [payload]
    records: List[Dict[str, Any]] = []
    for idx, item in enumerate(items, 1):
        if isinstance(item, dict):
            rec = dict(item)
            rec.setdefault("id", str(rec.get("id") or rec.get("uri") or rec.get("key") or f"{source_tag}_{idx}"))
            if not rec.get("text"):
                for cand in ("text", "content", "body", "description", "summary", "message", "title", "name"):
                    if isinstance(rec.get(cand), str) and rec[cand].strip():
                        rec["text"] = rec[cand].strip()
                        break
                if not rec.get("text"):
                    rec["text"] = " | ".join(
                        f"{k}: {v}" for k, v in rec.items()
                        if k not in ("id", "vector", "embedding") and v not in (None, "")
                    )
            rec.setdefault("source", source_tag)
            records.append(rec)
        elif item not in (None, ""):
            records.append({"id": f"{source_tag}_{idx}", "text": str(item), "source": source_tag})
    return records


async def fetch_mcp_records(config: Dict[str, Any], limit_override: Optional[int] = None) -> Tuple[List[Dict[str, Any]], List[str]]:
    mode = str(config.get("operation") or "tool").strip().lower()
    records_path = str(config.get("records_path") or "").strip()
    max_records = limit_override if limit_override is not None else int(config.get("max_records") or 0)
    logs: List[str] = []

    async with open_mcp_session(config) as session:
        if mode == "resource":
            uri = str(config.get("resource_uri") or "").strip()
            if not uri:
                raise ValueError("Resource URI is required when Operation is 'resource'")
            res = await session.read_resource(uri)
            records: List[Dict[str, Any]] = []
            for item in getattr(res, "contents", []) or []:
                txt = getattr(item, "text", None)
                if txt is not None:
                    records.extend(_normalize_payload(txt, records_path, source_tag=uri))
            logs.append(f"Read MCP resource '{uri}' ({len(records)} records)")
        else:
            tool_name = str(config.get("tool_name") or "").strip()
            if not tool_name:
                raise ValueError("MCP Tool Name is required")
            tool_args = _parse_json_dict(config.get("tool_args_json"), "Tool Arguments")
            result = await session.call_tool(tool_name, arguments=tool_args)
            if getattr(result, "isError", False):
                err_texts = [getattr(c, "text", str(c)) for c in (getattr(result, "content", []) or [])]
                raise RuntimeError(f"MCP tool '{tool_name}' error: {' '.join(err_texts)}")
            records = []
            structured = getattr(result, "structuredContent", None)
            if structured is not None:
                records.extend(_normalize_payload(structured, records_path, source_tag=tool_name))
            if not records:
                for block in getattr(result, "content", []) or []:
                    txt = getattr(block, "text", None)
                    if txt is not None:
                        records.extend(_normalize_payload(txt, records_path, source_tag=tool_name))
            logs.append(f"Called MCP tool '{tool_name}' ({len(records)} records)")

    if max_records > 0:
        records = records[:max_records]
    return records, logs


@register_component
class MCPSourceComponent(BaseComponent):
    component_type = "mcp-source"
    category = "integrations"
    name = "MCP Source"
    description = "Pull structured records or documents from an external Model Context Protocol (MCP) server"
    icon = "🔌"
    config_tabs = [
        {"id": "basic", "label": "Connection"},
        {"id": "query", "label": "Tool / Resource"},
    ]
    config_fields = [
        ConfigField(name="connector_id", label="Saved MCP Connector (optional)", type=FieldType.CONNECTOR, connector_categories=["integrations"], required=False, tab="basic"),
        ConfigField(
            name="transport",
            label="Transport (if not using saved connector)",
            type=FieldType.SELECT,
            default="streamable_http",
            options=["streamable_http", "sse", "stdio"],
            tab="basic",
        ),
        ConfigField(name="server_url", label="MCP Server URL", type=FieldType.TEXT, placeholder="http://localhost:3001/mcp", tab="basic"),
        ConfigField(name="headers_json", label="HTTP Headers (JSON)", type=FieldType.JSON, placeholder='{"Authorization": "Bearer ..."}', tab="basic"),
        ConfigField(name="command", label="Stdio Command", type=FieldType.TEXT, placeholder="npx", tab="basic"),
        ConfigField(name="args", label="Command Arguments", type=FieldType.TEXT, placeholder="-y @modelcontextprotocol/server-filesystem C:\\data", tab="basic"),
        ConfigField(name="env_json", label="Environment Variables (JSON)", type=FieldType.JSON, placeholder='{"API_KEY": "..."}', tab="basic"),
        ConfigField(
            name="operation",
            label="Operation",
            type=FieldType.SELECT,
            default="tool",
            options=["tool", "resource"],
            tab="query",
        ),
        ConfigField(name="tool_name", label="MCP Tool Name", type=FieldType.TEXT, placeholder="search_issues", tab="query"),
        ConfigField(name="tool_args_json", label="Tool Arguments (JSON)", type=FieldType.JSON, placeholder='{"query": "status:open", "limit": 50}', tab="query"),
        ConfigField(name="resource_uri", label="MCP Resource URI", type=FieldType.TEXT, placeholder="file:///docs/guide.md", tab="query"),
        ConfigField(name="records_path", label="JSON Records Path (optional)", type=FieldType.TEXT, placeholder="data.items", tab="query"),
        ConfigField(name="max_records", label="Max Records (0 = all)", type=FieldType.NUMBER, default=0, tab="query"),
    ]

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        try:
            records, logs = await fetch_mcp_records(config)
        except Exception as exc:
            return ExecutionResult(success=False, error=f"MCP Source error: {exc}")
        return ExecutionResult(
            success=True,
            data={"records": records, "records_read": len(records), "sample": records[:3], "fields": list(records[0].keys()) if records else []},
            logs=logs,
        )
