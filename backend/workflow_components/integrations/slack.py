from typing import Any, Dict, List, Optional
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component


async def _resolve_slack_creds(config: Dict[str, Any]):
    import os
    token = os.getenv("SLACK_BOT_TOKEN", "").strip()
    webhook_url, default_channel = "", ""
    conn_id = str(config.get("connector_id") or "").strip()
    if conn_id:
        from vector_pipeline.connectors import load_connector
        conn = await load_connector(conn_id)
        if not conn:
            return None, None, None, f"Slack connector '{conn_id}' not found"
        creds, conf = conn.get("credentials") or {}, conn.get("config") or {}
        token = str(creds.get("bot_token") or creds.get("api_key") or conf.get("bot_token") or token).strip()
        webhook_url = str(creds.get("webhook_url") or conf.get("webhook_url") or "").strip()
        default_channel = str(conf.get("default_channel") or "").strip()
    return token, webhook_url, default_channel, None


async def _resolve_channel_id(client, token: str, channel: str) -> str:
    ch = channel.strip()
    if ch.startswith(("C", "G", "D")) and len(ch) >= 9 and ch.isalnum() and ch.isupper():
        return ch
    target_name = ch.lstrip("#").lower()
    cursor = None
    while True:
        params: Dict[str, Any] = {"types": "public_channel,private_channel", "limit": 200, "exclude_archived": "true"}
        if cursor:
            params["cursor"] = cursor
        r = await client.get("https://slack.com" + "/api/conversations.list", headers={"Authorization": f"Bearer {token}"}, params=params)
        data = r.json()
        if not data.get("ok"):
            raise RuntimeError(f"conversations.list failed ({data.get('error', 'unknown')})")
        for c in data.get("channels") or []:
            if str(c.get("name") or "").lower() == target_name:
                return str(c["id"])
        cursor = (data.get("response_metadata") or {}).get("next_cursor")
        if not cursor:
            break
    raise RuntimeError(f"Slack channel '{channel}' not found or bot is not a member")


@register_component
class SlackSourceComponent(BaseComponent):
    component_type = "slack-source"
    category = "vector"
    name = "Slack Source"
    description = "Read messages & threads from a Slack channel"
    icon = "💬"
    config_fields = [
        ConfigField(name="connector_id", label="Slack Connector", type=FieldType.CONNECTOR, connector_categories=["integrations"], required=False),
        ConfigField(name="channel", label="Channel", type=FieldType.TEXT, default="#general", placeholder="#social or C01234567", required=True),
        ConfigField(name="limit", label="Max Messages", type=FieldType.NUMBER, default=50, required=False),
        ConfigField(name="include_threads", label="Include Thread Replies", type=FieldType.BOOLEAN, default=False),
        ConfigField(name="include_bots", label="Include Bot Messages", type=FieldType.BOOLEAN, default=False),
        ConfigField(name="oldest", label="Oldest Timestamp (optional)", type=FieldType.TEXT, placeholder="1700000000.000000"),
    ]

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        import httpx
        token, _, default_channel, err = await _resolve_slack_creds(config)
        if err:
            return ExecutionResult(success=False, error=err)
        if not token:
            return ExecutionResult(success=False, error="Slack Bot Token (xoxb-...) is required to read messages")

        channel = str(config.get("channel") or default_channel or "#general").strip()
        limit = max(1, min(int(config.get("limit") or 50), 1000))
        include_threads = bool(config.get("include_threads", False))
        include_bots = bool(config.get("include_bots", False))
        oldest = str(config.get("oldest") or "").strip()

        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                channel_id = await _resolve_channel_id(client, token, channel)
                headers = {"Authorization": f"Bearer {token}"}
                messages: List[Dict[str, Any]] = []
                cursor = None
                while len(messages) < limit:
                    params: Dict[str, Any] = {"channel": channel_id, "limit": min(200, limit - len(messages))}
                    if cursor: params["cursor"] = cursor
                    if oldest: params["oldest"] = oldest
                    r = await client.get("https://slack.com" + "/api/conversations.history", headers=headers, params=params)
                    data = r.json()
                    if not data.get("ok"):
                        return ExecutionResult(success=False, error=f"conversations.history error: {data.get('error', 'unknown')}")
                    batch = data.get("messages") or []
                    if not batch: break
                    messages.extend(batch)
                    cursor = (data.get("response_metadata") or {}).get("next_cursor")
                    if not cursor: break

                user_cache: Dict[str, str] = {}
                async def get_user_name(uid: Optional[str]) -> str:
                    if not uid: return "bot"
                    if uid in user_cache: return user_cache[uid]
                    ur = await client.get("https://slack.com" + "/api/users.info", headers=headers, params={"user": uid})
                    ud = ur.json()
                    name = uid
                    if ud.get("ok"):
                        u = ud.get("user") or {}
                        prof = u.get("profile") or {}
                        name = prof.get("display_name") or prof.get("real_name") or u.get("name") or uid
                    user_cache[uid] = name
                    return name

                records: List[Dict[str, Any]] = []
                skip_subtypes = {"channel_join", "channel_leave", "channel_topic", "channel_purpose", "channel_name", "channel_archive", "channel_unarchive"}
                for m in messages[:limit]:
                    if m.get("subtype") in skip_subtypes:
                        continue
                    if not include_bots and (m.get("bot_id") or m.get("subtype") == "bot_message"):
                        continue
                    text = str(m.get("text") or "").strip()
                    if not text: continue
                    uid = m.get("user")
                    uname = await get_user_name(uid)
                    ts = str(m.get("ts") or "")
                    records.append({"text": text, "user": uid or "", "user_name": uname, "channel": channel_id, "channel_name": channel, "ts": ts, "thread_ts": str(m.get("thread_ts") or ts), "is_reply": False})
                    if include_threads and int(m.get("reply_count") or 0) > 0 and ts:
                        tr = await client.get("https://slack.com" + "/api/conversations.replies", headers=headers, params={"channel": channel_id, "ts": ts, "limit": 200})
                        td = tr.json()
                        if td.get("ok"):
                            for rm in (td.get("messages") or [])[1:]:
                                if not include_bots and (rm.get("bot_id") or rm.get("subtype") == "bot_message"): continue
                                rtext = str(rm.get("text") or "").strip()
                                if not rtext: continue
                                ruid = rm.get("user")
                                records.append({"text": rtext, "user": ruid or "", "user_name": await get_user_name(ruid), "channel": channel_id, "channel_name": channel, "ts": str(rm.get("ts") or ""), "thread_ts": ts, "is_reply": True})

                return ExecutionResult(success=True, data={"records": records, "count": len(records), "channel": channel, "channel_id": channel_id}, logs=[f"Read {len(records)} messages from {channel}"])
        except Exception as e:
            return ExecutionResult(success=False, error=str(e))


class _BaseSlackTarget(BaseComponent):
    category = "vector"
    description = "Send messages to a Slack channel"
    icon = "📨"
    config_fields = [
        ConfigField(name="connector_id", label="Slack Connector", type=FieldType.CONNECTOR, connector_categories=["integrations"], required=False),
        ConfigField(name="channel", label="Channel", type=FieldType.TEXT, default="#general", required=True),
        ConfigField(name="message", label="Message", type=FieldType.TEXTAREA, placeholder="Result: {{step1.output.summary}}", required=False),
        ConfigField(name="format", label="Format", type=FieldType.SELECT, options=["Plain Text", "Markdown", "Rich Blocks"], default="Markdown"),
        ConfigField(name="username", label="Bot Username", type=FieldType.TEXT, placeholder="Workflow Bot"),
        ConfigField(name="icon_emoji", label="Icon Emoji", type=FieldType.TEXT, placeholder=":robot_face:"),
        ConfigField(name="thread_ts", label="Reply to Thread", type=FieldType.TEXT, placeholder="{{input.thread_ts}}"),
    ]

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        import httpx, json
        token, webhook_url, default_channel, err = await _resolve_slack_creds(config)
        if err:
            return ExecutionResult(success=False, error=err)

        channel = str(config.get("channel") or default_channel or "#general").strip()
        message = str(config.get("message") or "").strip()
        if not message and isinstance(inputs, dict):
            recs = inputs.get("records")
            if isinstance(recs, list) and recs:
                message = "\n".join(str(r.get("text") or json.dumps(r, ensure_ascii=False)) for r in recs[:20] if isinstance(r, dict)).strip()
            elif inputs.get("text"):
                message = str(inputs["text"]).strip()
        if not message:
            return ExecutionResult(success=False, error="Message is empty and no upstream records/text were provided")
        if not webhook_url and not token:
            return ExecutionResult(success=False, error="Slack credentials not configured")

        try:
            async with httpx.AsyncClient(timeout=15.0) as client:
                if webhook_url:
                    payload: Dict[str, Any] = {"text": message}
                    if config.get("username"): payload["username"] = config["username"]
                    if config.get("icon_emoji"): payload["icon_emoji"] = config["icon_emoji"]
                    r = await client.post(webhook_url, json=payload)
                    if r.status_code >= 400 or r.text.strip().lower() != "ok":
                        return ExecutionResult(success=False, error=f"Slack webhook error ({r.status_code}): {r.text[:200]}")
                    return ExecutionResult(success=True, data={"ok": True, "mode": "webhook", "channel": channel}, logs=["Message sent via Slack webhook"])

                r = await client.post(
                    "https://slack.com" + "/api/chat.postMessage",
                    headers={"Authorization": f"Bearer {token}"},
                    json={"channel": channel, "text": message, "mrkdwn": config.get("format", "Markdown") != "Plain Text", "username": config.get("username") or None, "icon_emoji": config.get("icon_emoji") or None, "thread_ts": config.get("thread_ts") or None},
                )
                data = r.json()
                if data.get("ok"):
                    return ExecutionResult(success=True, data={"ts": data.get("ts"), "channel": data.get("channel")}, logs=[f"Message sent to {channel}"])
                return ExecutionResult(success=False, error=data.get("error", "Unknown error"))
        except Exception as e:
            return ExecutionResult(success=False, error=str(e))


@register_component
class SlackTargetComponent(_BaseSlackTarget):
    component_type = "slack-target"
    name = "Slack Target"


@register_component
class SlackComponent(_BaseSlackTarget):
    component_type = "slack"
    name = "Slack Target"
