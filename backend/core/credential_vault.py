from __future__ import annotations
import json, sys
from pathlib import Path
from typing import Any
from cryptography.fernet import Fernet

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
import core.config as config

SECRET_KEYS = frozenset({
    "api_key", "password", "secret", "secret_key", "access_token",
    "private_key", "connection_string", "dsn", "token", "client_secret", "bot_token", "webhook_url", "refresh_token", "app_password",
})
MASK = "********"


def _fernet() -> Fernet:
    raw = getattr(config, "ENCRYPTION_KEY", "")
    if not raw:
        raise RuntimeError("ENCRYPTION_KEY is not configured in backend/config.py")
    key_bytes = raw.strip().encode("utf-8") if isinstance(raw, str) else raw
    try:
        return Fernet(key_bytes)
    except ValueError:
        import base64, hashlib
        return Fernet(base64.urlsafe_b64encode(hashlib.sha256(key_bytes).digest()))


def split_and_encrypt_config(raw_config: dict[str, Any], existing_encrypted: bytes | None = None) -> tuple[dict[str, Any], bytes | None]:
    public_cfg: dict[str, Any] = {}
    secrets: dict[str, Any] = decrypt_secrets(existing_encrypted)

    for k, v in (raw_config or {}).items():
        if k.lower() in SECRET_KEYS:
            if v == MASK or v is None or v == "":
                continue
            secrets[k] = v
        else:
            public_cfg[k] = v

    if not secrets:
        return public_cfg, None
    token = _fernet().encrypt(json.dumps(secrets).encode("utf-8"))
    return public_cfg, token


def decrypt_secrets(encrypted_blob: bytes | None) -> dict[str, Any]:
    if not encrypted_blob:
        return {}
    raw = bytes(encrypted_blob)
    return json.loads(_fernet().decrypt(raw).decode("utf-8"))


_ENC_PREFIX = "enc:"


def encrypt_text(value: str | None) -> str | None:
    if not value:
        return value
    if value.startswith(_ENC_PREFIX):
        return value
    return _ENC_PREFIX + _fernet().encrypt(value.encode("utf-8")).decode("utf-8")


def decrypt_text(value: str | None) -> str | None:
    if not value or not isinstance(value, str):
        return value
    if not value.startswith(_ENC_PREFIX):
        return value
    return _fernet().decrypt(value[len(_ENC_PREFIX):].encode("utf-8")).decode("utf-8")


def extract_uri_passwords(config_dict: dict[str, Any], credentials: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    """Move any plain-text password out of connection URIs in config into encrypted credentials."""
    from urllib.parse import urlsplit, urlunsplit
    clean_cfg = dict(config_dict or {})
    clean_creds = dict(credentials or {})
    for key in ("connection_uri", "uri", "dsn", "connection_string"):
        val = clean_cfg.get(key)
        if not isinstance(val, str) or "://" not in val or "@" not in val:
            continue
        parsed = urlsplit(val)
        if parsed.password and parsed.password != "****" and not parsed.password.startswith("****"):
            clean_creds[f"_uri_pw_{key}"] = parsed.password
            host = parsed.hostname or ""
            if ":" in host and not host.startswith("["):
                host = f"[{host}]"
            port = f":{parsed.port}" if parsed.port else ""
            user = f"{parsed.username}:****@" if parsed.username else "****@"
            clean_cfg[key] = urlunsplit((parsed.scheme, f"{user}{host}{port}", parsed.path, parsed.query, parsed.fragment))
    return clean_cfg, clean_creds


def restore_uri_passwords(config_dict: dict[str, Any], credentials: dict[str, Any]) -> dict[str, Any]:
    """Restore encrypted URI passwords into an internal (in-memory) config dict."""
    from urllib.parse import urlsplit, urlunsplit
    out = dict(config_dict or {})
    for key in ("connection_uri", "uri", "dsn", "connection_string"):
        pw = (credentials or {}).get(f"_uri_pw_{key}")
        val = out.get(key)
        if pw and isinstance(val, str) and "://" in val and "@" in val:
            parsed = urlsplit(val)
            if parsed.password == "****":
                host = parsed.hostname or ""
                if ":" in host and not host.startswith("["):
                    host = f"[{host}]"
                port = f":{parsed.port}" if parsed.port else ""
                user = f"{parsed.username}:{pw}@" if parsed.username else f"{pw}@"
                out[key] = urlunsplit((parsed.scheme, f"{user}{host}{port}", parsed.path, parsed.query, parsed.fragment))
    return out


def hydrate_connector_config(
    config_json: dict[str, Any] | str | None,
    encrypted_secrets: bytes | None,
    *,
    mask_secrets: bool = True,
) -> dict[str, Any]:
    base = json.loads(config_json) if isinstance(config_json, str) else dict(config_json or {})
    secrets = decrypt_secrets(encrypted_secrets)

    for k, v in list(base.items()):
        if k.lower() in SECRET_KEYS and v:
            base[k] = MASK if mask_secrets else v

    for k, v in secrets.items():
        if v:
            base[k] = MASK if mask_secrets else v

    return base
