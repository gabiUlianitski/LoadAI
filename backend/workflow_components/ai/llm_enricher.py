import json, re
from typing import Any, Dict, List
import httpx
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


def _extract_records(inputs: Dict[str, Any]) -> List[Dict[str, Any]]:
    raw = inputs or {}
    if isinstance(raw, dict):
        items = raw.get("records") or raw.get("rows") or raw.get("items") or raw.get("data")
        if isinstance(items, dict):
            items = items.get("records") or items.get("rows") or items.get("items") or items.get("data")
        if isinstance(items, list):
            return [dict(r) if isinstance(r, dict) else {"value": r} for r in items]
    return []


def _render_prompt(template: str, record: Dict[str, Any]) -> str:
    def repl(match: re.Match) -> str:
        key = match.group(1).strip()
        for prefix in ("record.", "input."):
            if key.startswith(prefix):
                key = key[len(prefix):]
        val = record.get(key)
        if val is None:
            return json.dumps(record, ensure_ascii=False) if key in ("record", "data", "") else ""
        return val if isinstance(val, str) else json.dumps(val, ensure_ascii=False)

    rendered = re.sub(r"\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}", repl, template)
    if "{{" not in template and record:
        rendered = f"{rendered}\n\nRecord:\n{json.dumps(record, ensure_ascii=False)}"
    return rendered


def _parse_json_object(raw_text: str) -> Dict[str, Any]:
    txt = (raw_text or "").strip()
    if txt.startswith("```"):
        txt = re.sub(r"^```(?:json)?\s*", "", txt, flags=re.IGNORECASE)
        txt = re.sub(r"\s*```$", "", txt)
    try:
        parsed = json.loads(txt)
        return parsed if isinstance(parsed, dict) else {"llm_output": parsed}
    except Exception:
        m = re.search(r"\{[\s\S]*\}", txt)
        if m:
            try:
                parsed = json.loads(m.group(0))
                if isinstance(parsed, dict):
                    return parsed
            except Exception:
                pass
    return {"llm_output": txt}


@register_component
class LLMRecordEnricherComponent(BaseComponent):
    component_type = "llm-record-enricher"
    category = "ai"
    name = "LLM Record Enricher"
    description = "Enrich ETL records with structured JSON fields using a configured LLM Connector"
    icon = "?"

    config_tabs = [
        {"id": "connection", "label": "LLM Connector"},
        {"id": "schema", "label": "Prompt & JSON Schema"},
        {"id": "execution", "label": "Batch & Merge"},
    ]

    config_fields = [
        ConfigField(name="connector_id", label="LLM Connector", type=FieldType.CONNECTOR, connector_categories=["llm"], required=True, tab="connection"),
        ConfigField(name="model_override", label="Model Override (optional)", type=FieldType.TEXT, default="", placeholder="Leave blank to use connector default model", tab="connection"),
        ConfigField(name="temperature", label="Temperature", type=FieldType.NUMBER, default=0.1, tab="connection"),
        ConfigField(name="system_prompt", label="System Instructions", type=FieldType.TEXTAREA, default="You are a strict ETL extraction engine. Return ONLY a valid JSON object matching the requested schema.", tab="schema"),
        ConfigField(name="user_prompt", label="Extraction Prompt (supports {{record.text}}, {{record.section}})", type=FieldType.TEXTAREA, placeholder="Extract summary, keywords, and category from: {{record.text}}", required=True, tab="schema"),
        ConfigField(name="json_schema", label="Expected JSON Output Schema", type=FieldType.TEXTAREA, default='{"summary": "1-sentence summary", "keywords": ["tag1", "tag2"], "category": "topic"}', tab="schema"),
        ConfigField(name="max_records", label="Max Records to Enrich (0 = all)", type=FieldType.NUMBER, default=25, tab="execution"),
        ConfigField(name="merge_into_record", label="Merge Extracted JSON Fields into Input Record", type=FieldType.BOOLEAN, default=True, tab="execution"),
    ]

    async def _call_llm(self, client: httpx.AsyncClient, provider: str, model: str, api_key: str, system_prompt: str, user_prompt: str, temperature: float) -> str:
        prov = provider.strip().lower()
        if prov in ("anthropic_llm", "anthropic"):
            resp = await client.post("https://anthropic.com", headers={"x-api-key": api_key, "anthropic-version": "2023-06-01", "content-type": "application/json"}, json={"model": model, "max_tokens": 2048, "temperature": temperature, "system": system_prompt, "messages": [{"role": "user", "content": user_prompt}]})
            resp.raise_for_status()
            return "".join(b.get("text", "") for b in (resp.json().get("content") or []) if isinstance(b, dict))
        if prov in ("gemini_llm", "gemini"):
            resp = await client.post(f"https://googleapis.com{model}:generateContent?key={api_key}", json={"systemInstruction": {"parts": [{"text": system_prompt}]}, "contents": [{"parts": [{"text": user_prompt}]}], "generationConfig": {"temperature": temperature, "responseMimeType": "application/json"}})
            resp.raise_for_status()
            cands = resp.json().get("candidates") or []
            parts = ((cands[0].get("content") or {}).get("parts") or []) if cands else []
            return "".join(pt.get("text", "") for pt in parts if isinstance(pt, dict))
        resp = await client.post("https://openai.com", headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}, json={"model": model, "temperature": temperature, "response_format": {"type": "json_object"}, "messages": [{"role": "system", "content": system_prompt}, {"role": "user", "content": user_prompt}]})
        resp.raise_for_status()
        choices = resp.json().get("choices") or []
        return ((choices[0].get("message") or {}).get("content") or "{}") if choices else "{}"

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        from vector_pipeline.connectors import load_connector
        connector = await load_connector(config.get("connector_id"))
        if not connector:
            return ExecutionResult(success=False, error="Select an LLM Connector first")
        provider = str(connector.get("provider") or "openai_llm").strip().lower()
        c_cfg = connector.get("config") or {}
        c_creds = connector.get("credentials") or {}
        api_key = str(c_creds.get("api_key") or c_cfg.get("api_key") or "").strip()
        if not api_key:
            return ExecutionResult(success=False, error=f"Connector '{connector['name']}' is missing an API key")
        default_by_prov = {"anthropic_llm": "claude-sonnet-4-5", "gemini_llm": "gemini-2.5-flash", "openai_llm": "gpt-4o-mini"}
        model = str(config.get("model_override") or c_cfg.get("default_model") or default_by_prov.get(provider, "gpt-4o-mini")).strip()
        user_tpl = str(config.get("user_prompt") or "").strip()
        if not user_tpl:
            return ExecutionResult(success=False, error="Extraction Prompt is required")
        schema_hint = str(config.get("json_schema") or "").strip()
        sys_prompt = str(config.get("system_prompt") or "Return ONLY a valid JSON object.").strip()
        if schema_hint:
            sys_prompt = f"{sys_prompt}\nTarget JSON Schema Example:\n{schema_hint}"
        temperature = float(config.get("temperature") if config.get("temperature") is not None else 0.1)
        merge_records = config.get("merge_into_record", True) is not False
        max_rec = int(config.get("max_records") or 0)
        upstream = _extract_records(inputs) or ([inputs] if isinstance(inputs, dict) and inputs else [{}])
        if max_rec > 0:
            upstream = upstream[:max_rec]
        enriched: List[Dict[str, Any]] = []
        async with httpx.AsyncClient(timeout=60.0) as client:
            for rec in upstream:
                prompt = _render_prompt(user_tpl, rec)
                raw_out = await self._call_llm(client, provider, model, api_key, sys_prompt, prompt, temperature)
                parsed_obj = _parse_json_object(raw_out)
                enriched.append({**rec, **parsed_obj} if merge_records and isinstance(rec, dict) else parsed_obj)
        return ExecutionResult(success=True, data={"records": enriched, "records_enriched": len(enriched), "connector_name": connector["name"], "provider": provider, "model": model, "sample": enriched[:3]}, logs=[f"Enriched {len(enriched)} record(s) using connector '{connector['name']}' ({model})"])
