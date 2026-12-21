from __future__ import annotations
import json, os, re
from html.parser import HTMLParser
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urljoin
from .. import register_component
from ..base import BaseComponent, ConfigField, ExecutionResult, FieldType


def _parse_selector_token(token: str) -> Tuple[Optional[str], Optional[str], Optional[str]]:
    s = token.strip().lower()
    if not s:
        return (None, None, None)
    tag, cls, el_id = None, None, None
    if "#" in s:
        left, right = s.split("#", 1)
        tag = left or None
        el_id, cls = right.split(".", 1) if "." in right else (right, None)
    elif "." in s:
        left, right = s.split(".", 1)
        tag = left or None
        cls = right.split(".", 1)[0]
    else:
        tag = s
    return (tag, cls or None, el_id or None)


class _SimpleHTMLToMarkdownParser(HTMLParser):
    ALWAYS_SKIP_TAGS = {"script", "style", "noscript", "svg", "canvas", "iframe"}
    VOID_TAGS = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}
    BLOCK_TAGS = {"p", "div", "section", "article", "header", "footer", "nav", "aside", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "br", "blockquote", "pre"}

    def __init__(self, base_url: str = "", include_links: bool = True, excl: Optional[List[str]] = None) -> None:
        self._excl_rules = [p for raw in (excl or []) if any(p := _parse_selector_token(raw))]
        self._tag_cnt: Dict[str, int] = {}
        self._cls_cnt: Dict[str, int] = {}
        self._ids: List[str] = []
        super().__init__(convert_charrefs=True)
        self.base_url, self.include_links = base_url, include_links
        self._skip_stack: List[str] = []
        self._in_title = False
        self._current_href: Optional[str] = None
        self._link_text: List[str] = []
        self.title = self.description = ""
        self.links: List[Dict[str, str]] = []
        self.lines: List[str] = []
        self._buf: List[str] = []

    def _flush(self) -> None:
        if not self._buf:
            return
        line = re.sub(r"\s+", " ", "".join(self._buf)).strip()
        self._buf = []
        if line:
            self.lines.append(line)

    def _matches_exclude(self, tag: str, el_id: str, classes: set[str]) -> bool:
        if tag in self.ALWAYS_SKIP_TAGS:
            return True
        for r_tag, r_cls, r_id in self._excl_rules:
            if (not r_tag or r_tag == tag) and (not r_id or r_id == el_id) and (not r_cls or r_cls in classes):
                return True
        return False

    def handle_starttag(self, tag: str, attrs: List[tuple[str, Optional[str]]]) -> None:
        t = tag.lower()
        am = {k.lower(): (v or "") for k, v in attrs}
        if t == "meta":
            if am.get("name", "").lower() == "description" or am.get("property", "").lower() == "og:description":
                if not self.description and am.get("content"):
                    self.description = am["content"].strip()
            return
        el_id = am.get("id", "").strip().lower()
        raw_classes = am.get("class", "").split()
        if t in {"header", "nav", "footer", "aside", "form", "ul", "table", "button", "section", "article"}:
            self._tag_cnt[t] = self._tag_cnt.get(t, 0) + 1
        if am.get("id") and f"#{am['id']}" not in self._ids and len(self._ids) < 12:
            self._ids.append(f"#{am['id']}")
        for c in raw_classes:
            if 2 <= len(c) <= 36:
                self._cls_cnt[f".{c}"] = self._cls_cnt.get(f".{c}", 0) + 1
        if self._skip_stack or self._matches_exclude(t, el_id, {c.lower() for c in raw_classes}):
            if t not in self.VOID_TAGS:
                self._skip_stack.append(t)
            return
        if t == "title":
            self._in_title = True
        elif t == "a":
            href = am.get("href", "").strip()
            if href and not href.startswith(("#", "javascript:", "mailto:", "tel:")):
                self._current_href = urljoin(self.base_url, href) if self.base_url else href
                self._link_text = []
        elif t in self.BLOCK_TAGS:
            self._flush()

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in self.VOID_TAGS:
            return
        if self._skip_stack:
            if t in self._skip_stack:
                while self._skip_stack and self._skip_stack.pop() != t:
                    pass
            return
        if t == "title":
            self._in_title = False
        elif t == "a" and self._current_href is not None:
            lbl = re.sub(r"\s+", " ", "".join(self._link_text)).strip()
            href = self._current_href
            self._current_href, self._link_text = None, []
            if lbl:
                self.links.append({"text": lbl, "url": href})
                self._buf.append(f" [{lbl}]({href}) " if self.include_links else f" {lbl} ")
        elif t in self.BLOCK_TAGS:
            self._flush()

    def handle_data(self, data: str) -> None:
        if self._skip_stack:
            return
        if self._in_title:
            self.title += data
        elif self._current_href is not None:
            self._link_text.append(data)
        else:
            self._buf.append(data)

    def to_markdown(self) -> str:
        self._flush()
        return "\n".join(self.lines).strip()


def _apply_bounds(text: str, sa: str, eb: str) -> str:
    out = text or ""
    if sa.strip() and sa.strip() in out:
        out = out[out.find(sa.strip()):]
    if eb.strip() and eb.strip() in out:
        out = out[:out.find(eb.strip())]
    return out.strip()


def _parse_custom_headers(raw: Any) -> Dict[str, str]:
    if not raw:
        return {}
    if isinstance(raw, dict):
        return {str(k): str(v) for k, v in raw.items() if v is not None}
    if isinstance(raw, str) and raw.strip():
        try:
            p = json.loads(raw.strip())
            if isinstance(p, dict):
                return {str(k): str(v) for k, v in p.items() if v is not None}
        except Exception:
            return {ln.split(":", 1)[0].strip(): ln.split(":", 1)[1].strip() for ln in raw.splitlines() if ":" in ln and ln.split(":", 1)[0].strip()}
    return {}


def _join_base_and_path(base_url: str, path_or_url: str) -> str:
    raw = str(path_or_url or "").strip()
    base = str(base_url or "").strip()
    if raw.startswith(("http://", "https://")):
        return raw
    if not base:
        return raw
    if not raw:
        return base
    if raw.startswith(("?", "#")):
        return base.rstrip("/") + raw
    return base.rstrip("/") + "/" + raw.lstrip("/")


async def _resolve_firecrawl_connector(config: Dict[str, Any], inputs: Dict[str, Any]) -> Dict[str, Any]:
    flow_vars = inputs.get("_flow_variables") if isinstance(inputs.get("_flow_variables"), dict) else {}
    cid = str(config.get("connector_id") or inputs.get("connector_id") or flow_vars.get("connector_id") or "").strip()
    if not cid:
        return {}
    try:
        from vector_pipeline.connectors import load_connector
        conn = await load_connector(cid)
        if not conn:
            return {}
        ccfg = conn.get("config") or {}
        creds = conn.get("credentials") or {}
        return {
            "scrape_type": str(ccfg.get("scrape_type") or "").strip().lower(),
            "base_url": str(ccfg.get("base_url") or "").strip(),
            "api_key": str(creds.get("api_key") or ccfg.get("api_key") or "").strip(),
        }
    except Exception:
        return {}


@register_component
class FirecrawlComponent(BaseComponent):
    component_type = "firecrawl"
    category = "scraping"
    name = "Firecrawl"
    description = "Web scraping via Firecrawl API with built-in local fallback"
    icon = "??"
    config_tabs = [{"id": "basic", "label": "General"}, {"id": "advanced", "label": "Advanced"}]
    config_fields = [
        ConfigField(name="url", label="URL to Scrape", type=FieldType.TEXT, placeholder="https://example.com", required=True),
        ConfigField(name="output_format", label="Output Format", type=FieldType.SELECT, options=["Markdown", "HTML", "All (Markdown + HTML)"], default="Markdown"),
        ConfigField(name="wait_time", label="Wait Time (ms)", type=FieldType.NUMBER, default=1000),
        ConfigField(name="include_links", label="Include Links", type=FieldType.BOOLEAN, default=True),
        ConfigField(name="exclude_selectors", label="Exclude Tags / Selectors", type=FieldType.TEXT, placeholder="nav, footer, .ads"),
        ConfigField(name="start_after", label="Start Output From Marker", type=FieldType.TEXT, placeholder="e.g. ## ["),
        ConfigField(name="end_before", label="Stop Output Before Marker", type=FieldType.TEXT, placeholder="e.g. Next Page"),
        ConfigField(name="headers", label="Custom Headers / Cookie (Optional)", type=FieldType.TEXTAREA, placeholder='{"Cookie": "session=..."}'),
    ]

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        import httpx
        conn_info = await _resolve_firecrawl_connector(config, inputs)
        raw_path = str(config.get("path") or config.get("url") or inputs.get("path") or inputs.get("url") or "").strip()
        flow_vars = inputs.get("_flow_variables") if isinstance(inputs.get("_flow_variables"), dict) else {}
        if "{{" in raw_path and flow_vars:
            raw_path = re.sub(r"\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}", lambda m: str(flow_vars[m.group(1)]) if m.group(1) in flow_vars and flow_vars[m.group(1)] is not None else m.group(0), raw_path)
        eff_base = str(conn_info.get("base_url") or inputs.get("base_url") or flow_vars.get("base_url") or "").strip()
        url = _join_base_and_path(eff_base, raw_path)
        if not url:
            return ExecutionResult(success=False, error="URL or Path is required")
        if not url.startswith(("http://", "https://")):
            url = f"https://{url}"

        conn_type = conn_info.get("scrape_type")
        if not conn_type:
            return ExecutionResult(
                success=False,
                error="Please select a Scrape Connector in Firecrawl's configuration before running.",
            )
        mode = "Firecrawl API Only" if conn_type == "api" else "Local Scraper Only (Free)"
        api_key = str(conn_info.get("api_key") or os.getenv("FIRECRAWL_API_KEY") or "").strip()
        out_fmt = str(config.get("output_format") or "Markdown")
        inc_links = bool(config.get("include_links", True))
        headers = _parse_custom_headers(config.get("headers"))
        excl = [x.strip() for x in str(config.get("exclude_selectors") or "").split(",") if x.strip()]
        logs: List[str] = []

        if mode == "Firecrawl API Only" and not api_key:
            return ExecutionResult(success=False, error="Firecrawl API Key is required when Mode is 'Firecrawl API Only'.")

        if mode == "Firecrawl API Only" or (mode.startswith("Auto") and bool(api_key)):
            fmts = ["html"] if out_fmt == "HTML" else (["markdown", "html"] if out_fmt.startswith("All") else ["markdown"])
            if inc_links and "links" not in fmts:
                fmts.append("links")
            payload: Dict[str, Any] = {"url": url, "formats": fmts, "onlyMainContent": not bool(excl), "waitFor": int(config.get("wait_time") or 1000)}
            if excl:
                payload["excludeTags"] = excl
            if headers:
                payload["headers"] = headers
            try:
                async with httpx.AsyncClient(verify=bool(config.get("verify_ssl", False)), timeout=45.0) as client:
                    resp = await client.post("https://firecrawl.dev", headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}, json=payload)
                    if resp.status_code == 200:
                        doc = resp.json().get("data") or resp.json()
                        raw_md, html, meta = str(doc.get("markdown") or ""), str(doc.get("html") or ""), doc.get("metadata") or {}
                        md = _apply_bounds(raw_md, str(config.get("start_after") or ""), str(config.get("end_before") or ""))
                        title = str(meta.get("title") or url)
                        ptext = html if out_fmt == "HTML" else (md or html)
                        logs.append(f"Firecrawl API scraped {url} ({len(ptext)} chars)")
                        rec: Dict[str, Any] = {"text": ptext, "url": url, "title": title, "source": url}
                        sel = config.get("selected_fields")
                        if isinstance(sel, list) and len(sel) > 0:
                            rec = {k: rec[k] for k in ("text", "url", "title", "source") if k in sel or k == "text"}
                        out_data: Dict[str, Any] = {"provider": "firecrawl_api", "url": url, "title": title, "content": ptext, "text": ptext, "markdown": "" if out_fmt == "HTML" else md, "raw_markdown": raw_md, "raw_html": (html or resp.text)[:1500000], "html": html if out_fmt != "Markdown" else "", "links": doc.get("links") or [], "metadata": meta, "records": [rec]}
                        if isinstance(sel, list) and len(sel) > 0:
                            out_data = {k: v for k, v in out_data.items() if k in (set(sel) | {"records", "raw_html", "raw_markdown", "detected_selectors"})}
                        return ExecutionResult(success=True, data=out_data, logs=logs)
                    if mode == "Firecrawl API Only":
                        return ExecutionResult(success=False, error=f"Firecrawl API HTTP {resp.status_code}", logs=logs)
                    logs.append(f"Firecrawl API HTTP {resp.status_code} -> falling back to local scraper")
            except Exception as exc:
                if mode == "Firecrawl API Only":
                    return ExecutionResult(success=False, error=f"Firecrawl API error: {exc}", logs=logs)
                logs.append(f"Firecrawl API error ({exc}) -> falling back to local scraper")

        req_h = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36", "Accept": "text/html,application/xhtml+xml,*/*;q=0.8"}
        req_h.update(headers)
        try:
            async with httpx.AsyncClient(verify=bool(config.get("verify_ssl", False)), timeout=30.0, follow_redirects=True) as client:
                resp = await client.get(url, headers=req_h)
                resp.raise_for_status()
                f_url = str(resp.url)
                parser = _SimpleHTMLToMarkdownParser(base_url=f_url, include_links=inc_links, excl=excl)
                parser.feed(resp.text)
                raw_md = parser.to_markdown()
                md = _apply_bounds(raw_md, str(config.get("start_after") or ""), str(config.get("end_before") or ""))
                title = " ".join(parser.title.split()).strip() or f_url
                clean_html = _apply_bounds(resp.text, str(config.get("start_after") or ""), str(config.get("end_before") or ""))
                ptext = clean_html if out_fmt == "HTML" else md
                logs.append(f"Local scraper extracted {len(ptext)} chars ({out_fmt}) from {f_url}")
                rec: Dict[str, Any] = {"text": ptext, "url": f_url, "title": title, "source": f_url}
                sel = config.get("selected_fields")
                if isinstance(sel, list) and len(sel) > 0:
                    rec = {k: rec[k] for k in ("text", "url", "title", "source") if k in sel or k == "text"}
                out_data: Dict[str, Any] = {
                    "provider": "local_scraper",
                    "url": f_url,
                    "title": title,
                    "content": ptext,
                    "text": ptext,
                    "markdown": "" if out_fmt == "HTML" else md,
                    "html": clean_html if out_fmt != "Markdown" else "",
                    "links": parser.links if inc_links else [],
                    "raw_markdown": raw_md,
                    "raw_html": resp.text[:1500000],
                    "detected_selectors": [{"selector": k, "count": v} for k, v in list(parser._tag_cnt.items()) + sorted(parser._cls_cnt.items(), key=lambda x: -x[1])[:12]] + [{"selector": i, "count": 1} for i in parser._ids],
                    "metadata": {"title": title, "description": parser.description, "sourceURL": f_url, "statusCode": resp.status_code},
                    "records": [rec],
                }
                if isinstance(sel, list) and len(sel) > 0:
                    out_data = {k: v for k, v in out_data.items() if k in (set(sel) | {"records", "raw_html", "raw_markdown", "detected_selectors"})}
                return ExecutionResult(success=True, data=out_data, logs=logs)
        except Exception as exc:
            return ExecutionResult(success=False, error=f"Scrape failed for {url}: {exc}", logs=logs)
