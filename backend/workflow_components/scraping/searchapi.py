from __future__ import annotations
import os
from html.parser import HTMLParser
from typing import Any, Dict, List
from urllib.parse import parse_qs, unquote, urlparse
from .. import register_component
from ..base import BaseComponent, ConfigField, ExecutionResult, FieldType

class _DDGResultParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.results: List[Dict[str, Any]] = []
        self._in_title = self._in_snip = False
        self._title: List[str] = []
        self._href = ""
        self._snip: List[str] = []

    @staticmethod
    def _clean(href: str) -> str:
        if "https://duckduckgo.com?" in href or href.startswith("/l/?"):
            u = parse_qs(urlparse(href).query).get("uddg")
            if u: return unquote(u[0])
        return href

    def handle_starttag(self, tag: str, attrs: List[tuple[str, str | None]]) -> None:
        am = {k.lower(): (v or "") for k, v in attrs}
        cls = am.get("class", "")
        if tag.lower() == "a" and "result__a" in cls:
            self._in_title, self._title, self._href = True, [], self._clean(am.get("href", ""))
        elif "result__snippet" in cls:
            self._in_snip, self._snip = True, []

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t == "a" and self._in_title:
            self._in_title = False
            title = " ".join("".join(self._title).split()).strip()
            if title and self._href:
                self.results.append({"position": len(self.results) + 1, "title": title, "url": self._href, "link": self._href, "snippet": ""})
        elif self._in_snip and t in ("a", "div", "span", "td"):
            self._in_snip = False
            snip = " ".join("".join(self._snip).split()).strip()
            if self.results and snip: self.results[-1]["snippet"] = snip

    def handle_data(self, data: str) -> None:
        if self._in_title: self._title.append(data)
        elif self._in_snip: self._snip.append(data)

def _norm(items: List[Dict[str, Any]], limit: int) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    for idx, it in enumerate(items[:limit], 1):
        url = str(it.get("url") or it.get("link") or "").strip()
        title = str(it.get("title") or url).strip()
        snip = str(it.get("snippet") or it.get("content") or it.get("description") or "").strip()
        if url or title:
            out.append({"position": idx, "title": title, "url": url, "link": url, "snippet": snip})
    return out

async def _resolve_searchapi_connector(config: Dict[str, Any], inputs: Dict[str, Any]) -> Dict[str, Any]:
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
            "connector_provider": str(conn.get("provider") or "").strip().lower(),
            "connector_name": str(conn.get("name") or "").strip(),
            "provider": str(ccfg.get("provider") or "").strip(),
            "api_key": str(creds.get("api_key") or ccfg.get("api_key") or "").strip(),
        }
    except Exception:
        return {}

@register_component
class SearchApiComponent(BaseComponent):
    component_type = "searchapi"
    category = "scraping"
    name = "SearchAPI"
    description = "Web search via SearchAPI, Serper, Tavily, or DuckDuckGo fallback"
    icon = "??"
    config_fields = [
        ConfigField(name="connector_id", label="Scrape Connector", type=FieldType.TEXT, placeholder="Select Scrape Connector", required=True),
        ConfigField(name="engine", label="Search Engine", type=FieldType.SELECT, options=["Google Search", "Google News", "Bing"], default="Google Search"),
        ConfigField(name="query", label="Search Query", type=FieldType.TEXT, placeholder="latest RAG vector database benchmarks", required=True),
        ConfigField(name="num_results", label="Number of Results", type=FieldType.NUMBER, default=10),
        ConfigField(name="location", label="Location", type=FieldType.TEXT, placeholder="Israel"),
        ConfigField(name="language", label="Language", type=FieldType.SELECT, options=["en", "he", "ar", "ru", "es", "fr", "de"], default="en"),
    ]

    async def execute(self, inputs: Dict[str, Any], config: Dict[str, Any]) -> ExecutionResult:
        import httpx
        import re as _qre
        raw_query = str(config.get("query") or inputs.get("query") or "").strip()
        flow_vars = inputs.get("_flow_variables") if isinstance(inputs.get("_flow_variables"), dict) else {}
        def _sub_var(m: Any) -> str:
            k = str(m.group(1) or "").strip()
            if k in flow_vars and flow_vars[k] is not None: return str(flow_vars[k])
            if k in inputs and inputs[k] is not None: return str(inputs[k])
            return m.group(0)
        query = _qre.sub(r"\{\{\s*([^{}]+?)\s*\}\}", _sub_var, raw_query).strip()
        if not query: return ExecutionResult(success=False, error="Search query is required")
        conn_info = await _resolve_searchapi_connector(config, inputs)
        cid = str(config.get("connector_id") or inputs.get("connector_id") or "").strip()
        if cid and not conn_info:
            return ExecutionResult(success=False, error="Selected Scrape Connector was not found.")
        if conn_info and conn_info.get("connector_provider") not in ("", "searchapi"):
            return ExecutionResult(
                success=False,
                error=f"Selected connector '{conn_info.get('connector_name')}' is a {conn_info.get('connector_provider')} connector. Please select a SearchAPI connector.",
            )
        if not cid and not str(config.get("provider") or "").strip():
            return ExecutionResult(success=False, error="Please select a Scrape Connector in SearchAPI's configuration before running.")
        prov = str(conn_info.get("provider") or config.get("provider") or "Auto (API -> DuckDuckGo Fallback)").strip()
        num = max(1, min(int(config.get("num_results") or 10), 50))
        loc, lang, eng = str(config.get("location") or "").strip(), str(config.get("language") or "en").strip(), str(config.get("engine") or "Google Search")
        ek = str(conn_info.get("api_key") or config.get("api_key") or "").strip()
        k_sa = ek if prov == "SearchAPI.io" else (ek or os.getenv("SEARCHAPI_KEY", "").strip())
        k_se = ek if prov == "Serper.dev" else (ek or os.getenv("SERPER_API_KEY", "").strip())
        k_ta = ek if prov == "Tavily" else (ek or os.getenv("TAVILY_API_KEY", "").strip())
        logs: List[str] = []

        def _done(used: str, items: List[Dict[str, Any]]) -> ExecutionResult:
            urls = [r["url"] for r in items if r.get("url")]
            recs = [{"text": f"{r['title']}\n{r['snippet']}\nSource: {r['url']}".strip(), "title": r["title"], "url": r["url"], "snippet": r["snippet"], "source": r["url"]} for r in items]
            logs.append(f"Retrieved {len(items)} results via {used}")
            return ExecutionResult(success=True, data={"provider": used, "query": query, "count": len(items), "results": items, "urls": urls, "records": recs, "text": "\n\n".join(x["text"] for x in recs)}, logs=logs)

        if prov == "SearchAPI.io" or (prov.startswith("Auto") and k_sa):
            if not k_sa: return ExecutionResult(success=False, error="SearchAPI.io API key is required.")
            params: Dict[str, Any] = {"api_key": k_sa, "engine": {"Google Search": "google", "Google News": "google_news", "Bing": "bing"}.get(eng, "google"), "q": query, "num": max(num, 10), "hl": lang}
            if loc: params["location"] = loc
            try:
                async with httpx.AsyncClient(verify=bool(config.get('verify_ssl', False)), timeout=20.0, follow_redirects=True) as client:
                    r = await client.get("https://www.searchapi.io/api/v1/search", params=params)
                    if r.status_code == 200:
                        d = r.json()
                        return _done("searchapi.io", _norm(d.get("organic_results") or d.get("news_results") or [], num))
                    if prov == "SearchAPI.io": return ExecutionResult(success=False, error=f"SearchAPI.io HTTP {r.status_code}")
            except Exception as exc:
                if prov == "SearchAPI.io": return ExecutionResult(success=False, error=f"SearchAPI.io error: {exc}")

        if prov == "Serper.dev" or (prov.startswith("Auto") and k_se):
            if not k_se: return ExecutionResult(success=False, error="Serper.dev API key is required.")
            ep = "https://google.serper.dev/news" if eng == "Google News" else "https://google.serper.dev/news/search"
            pl: Dict[str, Any] = {"q": query, "num": max(num, 10), "hl": lang}
            if loc: pl["gl"] = loc.lower()[:2]
            try:
                async with httpx.AsyncClient(verify=bool(config.get('verify_ssl', False)), timeout=20.0, follow_redirects=True) as client:
                    r = await client.post(ep, headers={"X-API-KEY": k_se, "Content-Type": "application/json"}, json=pl)
                    if r.status_code == 200:
                        d = r.json()
                        return _done("serper.dev", _norm(d.get("organic") or d.get("news") or [], num))
                    if prov == "Serper.dev": return ExecutionResult(success=False, error=f"Serper.dev HTTP {r.status_code}")
            except Exception as exc:
                if prov == "Serper.dev": return ExecutionResult(success=False, error=f"Serper.dev error: {exc}")

        if prov == "Tavily" or (prov.startswith("Auto") and k_ta):
            if not k_ta: return ExecutionResult(success=False, error="Tavily API key is required.")
            try:
                async with httpx.AsyncClient(verify=bool(config.get('verify_ssl', False)), timeout=25.0, follow_redirects=True) as client:
                    r = await client.post("https://tavily.com://api.tavily.com/search", json={"api_key": k_ta, "query": query, "max_results": num, "search_depth": "basic"})
                    if r.status_code == 200:
                        return _done("tavily", _norm(r.json().get("results") or [], num))
                    if prov == "Tavily": return ExecutionResult(success=False, error=f"Tavily HTTP {r.status_code}")
            except Exception as exc:
                if prov == "Tavily": return ExecutionResult(success=False, error=f"Tavily error: {exc}")

        try:
            async with httpx.AsyncClient(verify=bool(config.get("verify_ssl", False)), timeout=20.0, follow_redirects=True) as client:
                r = await client.get("https://duckduckgo.com", params={"q": query}, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "Accept-Language": "en-US,en;q=0.9"})
                if r.status_code == 200:
                    parser = _DDGResultParser()
                    parser.feed(r.text)
                    items = _norm(parser.results, num)
                    if items:
                        return _done("duckduckgo_fallback", items)
                logs.append(f"DuckDuckGo returned HTTP {r.status_code} with 0 parsed items ? using Wikipedia API fallback")
        except Exception as exc:
            logs.append(f"DuckDuckGo error ({exc}) ? using Wikipedia API fallback")

        try:
            import re as _re
            wiki_lang = lang if lang in {"en", "he", "ar", "ru", "es", "fr", "de"} else "en"
            async with httpx.AsyncClient(verify=bool(config.get("verify_ssl", False)), timeout=20.0, follow_redirects=True) as client:
                wr = await client.get(
                    f"https://{wiki_lang}.wikipedia.org/w/api.php",
                    params={"action": "query", "list": "search", "srsearch": query, "srlimit": num, "format": "json"},
                    headers={"User-Agent": "LoadAI-Workflow/1.0 (https://localhost)"},
                )
                wr.raise_for_status()
                hits = wr.json().get("query", {}).get("search", [])
                wiki_items = []
                for h in hits:
                    title = str(h.get("title") or "").strip()
                    snip = _re.sub(r"<[^>]+>", "", str(h.get("snippet") or "")).strip()
                    slug = title.replace(" ", "_")
                    if title:
                        wiki_items.append({"title": title, "url": f"https://{wiki_lang}.wikipedia.org/wiki/{slug}", "snippet": snip})
                items = _norm(wiki_items, num)
                if not items:
                    return ExecutionResult(success=False, error="No results returned from fallback search.", logs=logs)
                return _done("wikipedia_fallback", items)
        except Exception as exc:
            return ExecutionResult(success=False, error=f"Search failed: {exc}", logs=logs)
