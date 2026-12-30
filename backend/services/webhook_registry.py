"""Webhook addresses are public and shared by all customers, so each one belongs to one registry entry."""
from typing import Any

from fastapi import HTTPException

HOOK_PREFIX = "/custom-apis/hooks/"


async def ensure_webhook_address_free(conn, ctx: Any, endpoint: str, api_key: str) -> None:
    """409 when another entry has this address. Entries of other customers are not described."""
    if not str(endpoint or "").startswith(HOOK_PREFIX):
        return
    taken = await conn.fetchrow(
        "SELECT name, api_key, org_id = $3 AND project_id = $4 AS own FROM flw_api_registry "
        "WHERE endpoint = $1 AND NOT (api_key = $2 AND org_id = $3 AND project_id = $4)",
        endpoint, api_key, ctx.org_id, ctx.project_id,
    )
    if not taken:
        return
    slug = endpoint[len(HOOK_PREFIX):]
    by = f" by '{taken['name']}' ({taken['api_key']})" if taken["own"] else ""
    raise HTTPException(status_code=409, detail=f"Webhook address '{slug}' is already in use{by}. Choose another address.")
