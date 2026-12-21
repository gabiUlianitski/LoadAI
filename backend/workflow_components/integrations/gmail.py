import asyncio, base64, email, imaplib, json, os, re, time
from email.header import decode_header
from typing import Any, Dict, List, Optional, Tuple
from ..base import BaseComponent, ConfigField, FieldType, ExecutionResult
from .. import register_component

GMAIL_API = "https://gmail.googleapis.com/gmail/v1"
TOKEN_URI = "https://oauth2.googleapis.com/token"
AUTH_URI = "https://accounts.google.com/o/oauth2/v2/auth"
GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/userinfo.email"

def _decode_mime(val: Any) -> str:
    if not val:
        return ""
    parts = []
    for chunk, enc in decode_header(str(val)):
        if isinstance(chunk, bytes):
            parts.append(chunk.decode(enc or "utf-8", errors="replace"))
        else:
            parts.append(str(chunk))
    return "".join(parts).strip()

def _extract_body(msg: email.message.Message) -> str:
    plain, html = [], []
    if msg.is_multipart():
        for part in msg.walk():
            ctype = part.get_content_type()
            disp = str(part.get("Content-Disposition") or "").lower()
            if "attachment" in disp:
                continue
            payload = part.get_payload(decode=True)
            if not payload:
                continue
            txt = payload.decode(part.get_content_charset() or "utf-8", errors="replace")
            if ctype == "text/plain":
                plain.append(txt)
            elif ctype == "text/html":
                html.append(txt)
    else:
        payload = msg.get_payload(decode=True)
        if payload:
            txt = payload.decode(msg.get_content_charset() or "utf-8", errors="replace")
            (html if msg.get_content_type() == "text/html" else plain).append(txt)
    if plain:
        return "\n".join(plain).strip()
    if html:
        return re.sub(r"<[^>]+>", " ", "\n".join(html)).strip()
    return ""
GMAIL_API = "https://gmail.googleapis.com/gmail/v1"
TOKEN_URI = "https://oauth2.googleapis.com/token"
AUTH_URI = "https://accounts.google.com/o/oauth2/v2/auth"
GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/userinfo.email"

async def get_gmail_access_token(creds: Dict[str, Any], conf: Dict[str, Any], timeout_sec: float = 20.0) -> Tuple[Optional[str], Optional[str]]:
    import httpx
    access_token = str(creds.get("access_token") or "").strip()
    refresh_token = str(creds.get("refresh_token") or "").strip()
    client_id = str(creds.get("client_id") or conf.get("client_id") or os.getenv("GOOGLE_CLIENT_ID") or "").strip()
    client_secret = str(creds.get("client_secret") or conf.get("client_secret") or os.getenv("GOOGLE_CLIENT_SECRET") or "").strip()
    if refresh_token and client_id and client_secret:
        async with httpx.AsyncClient(timeout=timeout_sec) as client:
            r = await client.post(TOKEN_URI, data={
                "client_id": client_id, "client_secret": client_secret,
                "refresh_token": refresh_token, "grant_type": "refresh_token",
            })
        if r.status_code < 400:
            tok = str(r.json().get("access_token") or "").strip()
            if tok:
                return tok, None
        if not access_token:
            return None, f"Gmail OAuth token refresh failed ({r.status_code}): {r.text[:200]}"
    if access_token:
        return access_token, None
    return None, "Missing Gmail credentials (sign in with Google OAuth or provide an App Password)"

def _fetch_imap_sync(email_addr: str, app_password: str, folder: str, query: str, max_results: int, mark_seen: bool, imap_port: int = 993) -> List[Dict[str, Any]]:
    try:
        M = imaplib.IMAP4_SSL("imap.gmail.com", imap_port)
    except OSError as e:
        raise RuntimeError(f"Cannot reach imap.gmail.com:{imap_port} ({e}). Check Ports in the connector Advanced tab or use Google OAuth2.") from e
    try:
        M.login(email_addr, app_password.replace(" ", ""))
        status, _ = M.select(f'"{folder}"' if " " in folder else folder, readonly=not mark_seen)
        if status != "OK":
            raise RuntimeError(f"Could not open Gmail folder '{folder}'")
        if query:
            typ, data = M.search(None, "X-GM-RAW", f'"{query.replace(chr(34), "")}"')
        else:
            typ, data = M.search(None, "ALL")
        if typ != "OK":
            return []
        ids = (data[0] or b"").split()[-max_results:][::-1]
        records: List[Dict[str, Any]] = []
        for num in ids:
            ftyp, fdata = M.fetch(num, "(RFC822)")
            if ftyp != "OK" or not fdata or not isinstance(fdata[0], tuple):
                continue
            msg = email.message_from_bytes(fdata[0][1])
            body = _extract_body(msg)
            subj = _decode_mime(msg.get("Subject"))
            frm = _decode_mime(msg.get("From"))
            to_val = _decode_mime(msg.get("To"))
            dt_val = str(msg.get("Date") or "").strip()
            mid = str(msg.get("Message-ID") or num.decode()).strip()
            records.append({
                "id": mid, "subject": subj, "from": frm, "to": to_val, "date": dt_val,
                "snippet": body[:240], "body": body, "folder": folder,
                "text": f"Subject: {subj}\nFrom: {frm}\nDate: {dt_val}\n\n{body}".strip(),
            })
        return records
    finally:
        try:
            M.logout()
        except Exception:
            pass
async def _fetch_gmail_rest(token: str, query: str, label: str, max_results: int, mark_read: bool, timeout_sec: float) -> List[Dict[str, Any]]:
    import httpx
    headers = {"Authorization": f"Bearer {token}"}
    params: Dict[str, Any] = {"maxResults": min(max(1, max_results), 500)}
    if query:
        params["q"] = query
    if label and label.upper() != "ALL":
        params["labelIds"] = label.upper()
    async with httpx.AsyncClient(timeout=timeout_sec) as client:
        lr = await client.get(f"{GMAIL_API}/users/me/messages", headers=headers, params=params)
        if lr.status_code >= 400:
            raise RuntimeError(f"Gmail API error ({lr.status_code}): {lr.text[:220]}")
        msg_refs = (lr.json().get("messages") or [])[:max_results]
        records: List[Dict[str, Any]] = []
        for ref in msg_refs:
            mid = ref.get("id")
            if not mid:
                continue
            mr = await client.get(f"{GMAIL_API}/users/me/messages/{mid}", headers=headers, params={"format": "raw"})
            if mr.status_code >= 400:
                continue
            mdata = mr.json()
            raw_b64 = mdata.get("raw") or ""
            raw_bytes = base64.urlsafe_b64decode(raw_b64 + "===") if raw_b64 else b""
            msg = email.message_from_bytes(raw_bytes)
            body = _extract_body(msg) if raw_bytes else str(mdata.get("snippet") or "")
            subj = _decode_mime(msg.get("Subject"))
            frm = _decode_mime(msg.get("From"))
            to_val = _decode_mime(msg.get("To"))
            dt_val = str(msg.get("Date") or "").strip()
            records.append({
                "id": mid, "threadId": mdata.get("threadId", ""), "subject": subj, "from": frm,
                "to": to_val, "date": dt_val, "snippet": str(mdata.get("snippet") or body[:240]),
                "body": body, "labels": mdata.get("labelIds") or [],
                "text": f"Subject: {subj}\nFrom: {frm}\nDate: {dt_val}\n\n{body}".strip(),
            })
            if mark_read and "UNREAD" in (mdata.get("labelIds") or []):
                await client.post(f"{GMAIL_API}/users/me/messages/{mid}/modify", headers=headers, json={"removeLabelIds": ["UNREAD"]})
        return records

@register_component
class GmailSourceComponent(BaseComponent):
    component_type = "gmail-source"
    category = "vector"
    name = "Gmail Source"
    description = "Read and search emails from a connected Gmail account"
    icon = "📧"

    config_fields = [
        ConfigField(name="connector_id", label="Gmail Connector", type=FieldType.CONNECTOR, required=True, connector_categories=["integrations"], connector_providers=["gmail"]),
        ConfigField(name="search_query", label="Gmail Search Query (optional)", type=FieldType.TEXT, placeholder="is:unread from:alerts@company.com"),
        ConfigField(name="label", label="Folder / Label", type=FieldType.SELECT, options=["INBOX", "SENT", "STARRED", "IMPORTANT", "ALL"], default="INBOX"),
        ConfigField(name="max_results", label="Max Emails", type=FieldType.NUMBER, default=20),
        ConfigField(name="mark_as_read", label="Mark Fetched Emails as Read", type=FieldType.BOOLEAN, default=False),
    ]

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        from database import get_connection
        from vector_pipeline.connectors import SELECT_COLUMNS, row_to_internal
        conn_id = str(config.get("connector_id") or "").strip()
        if not conn_id:
            return ExecutionResult(success=False, error="Select a Gmail connector")
        try:
            db = await get_connection()
            try:
                row = await db.fetchrow(f"SELECT {SELECT_COLUMNS} FROM connectors WHERE id = $1", conn_id)
            finally:
                await db.close()
            if not row:
                return ExecutionResult(success=False, error=f"Gmail connector '{conn_id}' not found")
            conn_data = row_to_internal(row)
        except Exception as e:
            return ExecutionResult(success=False, error=f"Failed to load Gmail connector: {e}")
        creds, conf = conn_data.get("credentials") or {}, conn_data.get("config") or {}
        query = str(config.get("search_query") or conf.get("default_query") or "").strip()
        label = str(config.get("label") or conf.get("default_label") or "INBOX").strip()
        max_results = max(1, min(500, int(config.get("max_results") or 20)))
        mark_read = str(config.get("mark_as_read") or "false").lower() == "true"
        timeout_sec = float(conf.get("timeout_sec") or 30)
        email_addr = str(creds.get("email") or conf.get("email") or "").strip()
        app_pw = str(creds.get("app_password") or "").strip()
        try:
            if email_addr and app_pw:
                imap_folder = "INBOX" if label.upper() in ("INBOX", "ALL") else f"[Gmail]/{label.title()}"
                records = await asyncio.to_thread(_fetch_imap_sync, email_addr, app_pw, imap_folder, query, max_results, mark_read)
            else:
                token, err = await get_gmail_access_token(creds, conf, timeout_sec=timeout_sec)
                if err:
                    return ExecutionResult(success=False, error=err)
                records = await _fetch_gmail_rest(token, query, label, max_results, mark_read, timeout_sec)
            return ExecutionResult(success=True, data={"records": records, "count": len(records), "query": query}, logs=[f"Fetched {len(records)} email(s) from Gmail"])
        except Exception as e:
            return ExecutionResult(success=False, error=f"Gmail read failed: {e}")

GmailComponent = GmailSourceComponent
