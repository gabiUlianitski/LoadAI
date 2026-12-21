import numpy as np
import asyncio
from typing import Any, Dict, List, Optional
import json, os, urllib.request
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException
from auth import ProjectContext, require_permission
from pydantic import BaseModel
from database import get_connection

router = APIRouter()

def _synth(q, matches, llm_model):
    if not matches:
        return "No relevant passages found.", "fallback"
    ctx = "\n".join(f"[#{m['rank']}]: {m['text']}" for m in matches)
    key = os.getenv("OPENAI_API_KEY", "").strip()
    base = os.getenv("OPENAI_BASE_URL", "https://openai.com" if key else "http://localhost:11434/v1").rstrip("/")
    mdl = llm_model if key else os.getenv("OLLAMA_MODEL", "llama3.2")
    body = {"model": mdl, "temperature": 0.1, "messages": [{"role": "system", "content": "Answer concisely using ONLY the retrieved passages. Cite [#1], [#2], [#3]."}, {"role": "user", "content": f"Question: {q}\n\nContext:\n{ctx}"}]}
    hdrs = {"Content-Type": "application/json"}
    if key: hdrs["Authorization"] = f"Bearer {key}"
    try:
        req = urllib.request.Request(f"{base}/chat/completions", data=json.dumps(body).encode(), headers=hdrs)
        with urllib.request.urlopen(req, timeout=12) as r:
            d = json.loads(r.read().decode())
            return d["choices"][0]["message"]["content"].strip(), f"LLM ({mdl})"
    except Exception:
        top = matches[0]
        ans = f"Based on the top retrieved passage ([#1], {round(top['score']*100,1)}% match): {top['text']}"
        return ans, "Grounded Extractive"



class PlaygroundChatRequest(BaseModel):
    message: str
    mode: str = "model"  # "model" or "vectordb"
    model_id: Optional[str] = None
    connector_id: Optional[str] = None
    file_connector_id: Optional[str] = None
    top_k: int = 3
    synthesize: bool = False
    llm_model: str = 'gpt-4o-mini'


def _load_rows(file_path: Path, limit: int = 2500) -> List[Dict[str, Any]]:
    suffix = file_path.suffix.lower()
    rows: List[Dict[str, Any]] = []
    if suffix == ".jsonl":
        for line in file_path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                rows.append(json.loads(line))
            if len(rows) >= limit:
                break
    elif suffix == ".json":
        raw = file_path.read_text(encoding="utf-8").strip()
        try:
            payload = json.loads(raw)
            if isinstance(payload, dict):
                payload = payload.get("data") or payload.get("rows") or payload.get("items") or []
            rows = list(payload)[:limit]
        except json.JSONDecodeError:
            for line in raw.splitlines():
                if line.strip():
                    rows.append(json.loads(line))
                if len(rows) >= limit:
                    break
    elif suffix == ".csv":
        import csv
        with open(file_path, "r", encoding="utf-8-sig", newline="") as f:
            for row in csv.DictReader(f):
                rows.append(dict(row))
                if len(rows) >= limit:
                    break
    elif suffix == ".pdf":
        from pypdf import PdfReader
        reader = PdfReader(str(file_path))
        for pno, page in enumerate(reader.pages, 1):
            txt = " ".join((page.extract_text() or "").split())
            for s in range(0, len(txt), 450):
                ch = txt[s:s + 520].strip()
                if len(ch) > 25:
                    rows.append({"text": f"[Page {pno}] {ch}"})
                if len(rows) >= limit:
                    break
            if len(rows) >= limit:
                break
    return rows


def _resolve_connector_file(cfg: Dict[str, Any]) -> Optional[Path]:
    raw = (
        cfg.get("file_path")
        or cfg.get("path")
        or (str(Path(cfg["directory"]) / cfg["file_pattern"]) if cfg.get("directory") and cfg.get("file_pattern") else "")
        or (str(Path(cfg["directory"]) / cfg["filename"]) if cfg.get("directory") and cfg.get("filename") else "")
    )
    if not raw:
        return None
    p = Path(raw)
    if p.exists():
        return p
    base = Path(__file__).resolve().parents[2]
    return next((m for m in base.rglob(p.name) if ".venv" not in m.parts and "node_modules" not in m.parts), None)


@router.get("/targets")
async def list_playground_targets(ctx: ProjectContext = Depends(require_permission("flows:read"))):
    conn = await get_connection()
    try:
        models = await conn.fetch(
            "SELECT id, name, model_id, provider, dimensions, notes FROM embedding_models WHERE org_id = $1 AND project_id = $2 ORDER BY created_at DESC",
            ctx.org_id, ctx.project_id,
        )
        conns = await conn.fetch(
            "SELECT id, name, category, provider, status, status_message FROM connectors WHERE org_id = $1 AND project_id = $2 ORDER BY created_at DESC",
            ctx.org_id, ctx.project_id,
        )
        flows = await conn.fetch(
            "SELECT id, name, description FROM state_flows WHERE org_id = $1 AND project_id = $2 ORDER BY updated_at DESC",
            ctx.org_id, ctx.project_id,
        )
        return {
            "models": [dict(r) for r in models],
            "vector_dbs": [dict(r) for r in conns if r["category"] == "db"],
            "file_sources": [dict(r) for r in conns if r["category"] in ("file", "storage")],
            "flows": [dict(r) for r in flows],
        }
    finally:
        await conn.close()


@router.post("/chat")
async def playground_chat(req: PlaygroundChatRequest, ctx: ProjectContext = Depends(require_permission("flows:run"))):
    query = (req.message or "").strip()
    if not query:
        raise HTTPException(status_code=400, detail="Message is required")

    conn = await get_connection()
    try:
        model_path = "sentence-transformers/all-mpnet-base-v2"
        model_label = model_path
        if req.model_id:
            mrow = await conn.fetchrow("SELECT name, model_id FROM embedding_models WHERE (id = $1 OR model_id = $1) AND org_id = $2 AND project_id = $3", req.model_id, ctx.org_id, ctx.project_id)
            if mrow:
                model_path = mrow["model_id"]
                model_label = mrow["name"]
            else:
                mrow = await conn.fetchrow("SELECT name, model_id FROM embedding_models WHERE (id = $1 OR model_id = $1) AND org_id IS NULL", req.model_id)
                if mrow:
                    model_path = mrow["model_id"]
                    model_label = mrow["name"]
                elif "/" in req.model_id:
                    model_path = req.model_id
                    model_label = req.model_id

        from vector_pipeline.embeddings import embed_texts_sync, cosine_sim_scores
        from vector_pipeline.embedding_models import load_model
        _mrec = await load_model(req.model_id)
        _mkey = (_mrec or {}).get("api_key")
        _murl = (_mrec or {}).get("base_url")
        _mprov = (_mrec or {}).get("provider")
        _mdims = (_mrec or {}).get("dimensions")
        q_emb = await asyncio.to_thread(embed_texts_sync, model_path, [query], _mdims, 64, _mkey, _murl, _mprov)
        q_emb = q_emb[0]

        if req.mode == "vectordb" and req.connector_id:
            from vector_pipeline.connectors import load_connector
            from vector_pipeline.io import cfg as vcfg, http_base, quote_ident
            from vector_pipeline.pgconn import close_connection, connect as pg_connect

            vconn = await load_connector(req.connector_id, org_id=ctx.org_id, project_id=ctx.project_id)
            if not vconn:
                raise HTTPException(status_code=404, detail="Vector DB connector not found")

            q_vec = [float(x) for x in q_emb.tolist()]
            matches = []
            if vconn["provider"] == "pgvector":
                from vector_pipeline.supabase_rest import uses_https, _table_url, rest_headers, _client, _request, DATA_TIMEOUT, raise_for_rest
                from vector_pipeline.io import parse_vector
                if uses_https(vconn):
                    url, schema, tbl_name = _table_url(vconn)
                    raw_vec_col = vcfg(vconn, "vector_column", "embedding")
                    async with _client(DATA_TIMEOUT) as client:
                        resp = await _request(client, "GET", url, params={"select": "*", "limit": "500"}, headers=rest_headers(vconn, schema))
                        raise_for_rest(resp, "Supabase REST search", tbl_name)
                        rows = resp.json()
                    q_arr = np.asarray(q_vec, dtype=np.float32)
                    q_norm = float(np.linalg.norm(q_arr)) or 1.0
                    scored = []
                    for r in rows:
                        if r.get(raw_vec_col) is None:
                            continue
                        v_arr = np.asarray(parse_vector(r[raw_vec_col]), dtype=np.float32)
                        score = float(np.dot(q_arr, v_arr) / (q_norm * (float(np.linalg.norm(v_arr)) or 1.0)))
                        d = {k: v for k, v in r.items() if k != raw_vec_col}
                        meta = d.get("metadata") if isinstance(d.get("metadata"), dict) else {}
                        text_val = d.get("text") or meta.get("text") or d.get("content") or meta.get("content") or json.dumps(d, default=str)
                        scored.append((score, str(text_val), d))
                    scored.sort(key=lambda x: x[0], reverse=True)
                    for idx, (sc, txt, meta_d) in enumerate(scored[:req.top_k], 1):
                        matches.append({"rank": idx, "score": round(sc, 4), "text": txt, "metadata": meta_d})
                    ans, eng = _synth(query, matches, req.llm_model) if req.synthesize else (None, None)
                    return {"model": model_label, "source": vconn["name"], "matches": matches, "synthesized_answer": ans, "synthesis_engine": eng}

                table = quote_ident(vcfg(vconn, "collection", "documents"))
                vec_col = quote_ident(vcfg(vconn, "vector_column", "embedding"))
                raw_vec_col = vcfg(vconn, "vector_column", "embedding")
                vec_str = "[" + ",".join(f"{x:.6f}" for x in q_vec) + "]"
                sql = f"SELECT *, 1 - ({vec_col} <=> ($1::text)::vector) AS score FROM {table} ORDER BY {vec_col} <=> ($1::text)::vector LIMIT $2"
                target_pg = await pg_connect(vconn)
                try:
                    hits = await target_pg.fetch(sql, vec_str, req.top_k)
                finally:
                    await close_connection(target_pg)
                for h in hits:
                    d = {k: v for k, v in dict(h).items() if k != raw_vec_col and not isinstance(v, (bytes, memoryview))}
                    score = float(d.pop("score", 0.0))
                    meta_obj = d.get("metadata")
                    if isinstance(meta_obj, str):
                        try:
                            meta_obj = json.loads(meta_obj)
                        except Exception:
                            meta_obj = {}
                    if not isinstance(meta_obj, dict):
                        meta_obj = {}
                    text_val = d.get("text") or d.get("content") or meta_obj.get("text") or meta_obj.get("content") or d.get("support_passage") or json.dumps(d, default=str)
                    matches.append({"rank": len(matches) + 1, "score": round(score, 4), "text": str(text_val), "metadata": d})
            elif vconn["provider"] == "qdrant":
                import httpx
                from urllib.parse import quote
                base = http_base(vconn, 6333)
                coll = quote(str(vcfg(vconn, "collection", "documents")), safe="")
                api_key = vconn["credentials"].get("api_key") or vconn["credentials"].get("token")
                headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
                async with httpx.AsyncClient(timeout=30.0, headers=headers) as client:
                    resp = await client.post(
                        f"{base}/collections/{coll}/points/search",
                        json={"vector": q_vec, "limit": req.top_k, "with_payload": True},
                    )
                    resp.raise_for_status()
                    for pt in resp.json().get("result", []):
                        pl = pt.get("payload") or {}
                        text_val = pl.get("text") or pl.get("content") or json.dumps(pl, default=str)
                        matches.append({"rank": len(matches) + 1, "score": round(float(pt.get("score", 0.0)), 4), "text": str(text_val), "metadata": pl})
            elif vconn["provider"] == "sqlite_vec":
                import numpy as np
                from vector_pipeline.io import open_sqlite, sqlite_path

                db_path = sqlite_path(vconn)
                table = quote_ident(vcfg(vconn, "collection", "documents"))
                id_col = quote_ident(vcfg(vconn, "id_column", "id"))
                vec_col = quote_ident(vcfg(vconn, "vector_column", "embedding"))

                def _search_sqlite():
                    con = open_sqlite(db_path)
                    try:
                        cols = {r[1] for r in con.execute(f"PRAGMA table_info({table})").fetchall()}
                        sel_meta = ", metadata" if "metadata" in cols else ""
                        return con.execute(f"SELECT {id_col}, {vec_col}{sel_meta} FROM {table}").fetchall()
                    finally:
                        con.close()

                raw_rows = await asyncio.to_thread(_search_sqlite)
                qv = np.asarray(q_vec, dtype=np.float32)
                qn = float(np.linalg.norm(qv)) or 1.0
                scored = []
                for row in raw_rows:
                    rid, raw_vec = row[0], row[1]
                    raw_meta = row[2] if len(row) > 2 else None
                    if isinstance(raw_vec, (bytes, memoryview)):
                        dv = np.frombuffer(raw_vec, dtype=np.float32)
                    elif isinstance(raw_vec, str):
                        dv = np.asarray(json.loads(raw_vec), dtype=np.float32)
                    else:
                        dv = np.asarray(raw_vec, dtype=np.float32)
                    if dv.shape != qv.shape:
                        continue
                    score = float(np.dot(qv, dv) / (qn * (float(np.linalg.norm(dv)) or 1.0)))
                    meta = json.loads(raw_meta) if isinstance(raw_meta, str) and raw_meta else (raw_meta if isinstance(raw_meta, dict) else {})
                    meta = {"id": rid, **meta}
                    text_val = meta.get("text") or meta.get("content") or meta.get("support_passage") or json.dumps(meta, default=str)
                    scored.append((score, str(text_val), meta))
                scored.sort(key=lambda x: x[0], reverse=True)
                for score, text_val, meta in scored[: req.top_k]:
                    matches.append({"rank": len(matches) + 1, "score": round(score, 4), "text": text_val, "metadata": meta})
            else:
                raise HTTPException(status_code=400, detail=f"Vector DB provider '{vconn['provider']}' search is not supported in Playground yet")

            ans, eng = _synth(query, matches, req.llm_model) if req.synthesize else (None, None)
            return {"model": model_label, "source": vconn["name"], "matches": matches, "synthesized_answer": ans, "synthesis_engine": eng}

        # Default: search connected training/corpus file using the selected trained model
        frow = None
        if req.file_connector_id:
            frow = await conn.fetchrow(
                "SELECT name, config_json FROM connectors WHERE id = $1 AND org_id = $2 AND project_id = $3",
                req.file_connector_id, ctx.org_id, ctx.project_id,
            )
            if not frow:
                raise HTTPException(status_code=404, detail="File connector not found in current project")
        else:
            frow = await conn.fetchrow(
                "SELECT name, config_json FROM connectors WHERE category IN ('storage', 'file') AND org_id = $1 AND project_id = $2 ORDER BY created_at DESC LIMIT 1",
                ctx.org_id, ctx.project_id,
            )
        if not frow:
            raise HTTPException(status_code=400, detail="No data file connector found to search against")

        fcfg = json.loads(frow["config_json"] or "{}")
        fpath = _resolve_connector_file(fcfg)
        if not fpath or not fpath.exists():
            raise HTTPException(status_code=404, detail="Data file not found on disk")

        rows = _load_rows(fpath)
        corpus_texts = []
        for r in rows:
            txt = r.get("support_passage") or r.get("text") or r.get("passage") or r.get("answer") or r.get("user_query") or json.dumps(r)
            corpus_texts.append(str(txt))

        if not corpus_texts:
            return {"model": model_label, "source": frow["name"], "matches": []}

        c_emb = await asyncio.to_thread(embed_texts_sync, model_path, corpus_texts, _mdims, 64, _mkey, _murl, _mprov)
        score_list = cosine_sim_scores(q_emb, c_emb)
        ranked_all = sorted(enumerate(score_list), key=lambda x: x[1], reverse=True)
        matches = []
        seen_texts = set()
        for idx, sc in ranked_all:
            txt = corpus_texts[idx].strip()
            if txt in seen_texts:
                continue
            seen_texts.add(txt)
            matches.append({"rank": len(matches) + 1, "text": txt, "score": round(float(sc), 4)})
            if len(matches) >= req.top_k:
                break
        ans, eng = _synth(query, matches, req.llm_model) if req.synthesize else (None, None)
        return {"model": model_label, "source": frow["name"], "matches": matches, "synthesized_answer": ans, "synthesis_engine": eng}
    finally:
        await conn.close()



