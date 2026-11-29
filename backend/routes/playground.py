from typing import Any, Dict, List, Optional
import json, os, urllib.request
from pathlib import Path
from fastapi import APIRouter, HTTPException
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
async def list_playground_targets():
    conn = await get_connection()
    try:
        models = await conn.fetch("SELECT id, name, model_id, provider, dimensions, notes FROM embedding_models ORDER BY created_at DESC")
        conns = await conn.fetch("SELECT id, name, category, provider, status, detected_dimensions, status_message FROM connectors ORDER BY created_at DESC")
        flows = await conn.fetch("SELECT id, name, description FROM state_flows ORDER BY updated_at DESC")
        return {
            "models": [dict(r) for r in models],
            "vector_dbs": [dict(r) for r in conns if r["category"] == "db"],
            "file_sources": [dict(r) for r in conns if r["category"] in ("file", "storage")],
            "flows": [dict(r) for r in flows],
        }
    finally:
        await conn.close()


@router.post("/chat")
async def playground_chat(req: PlaygroundChatRequest):
    query = (req.message or "").strip()
    if not query:
        raise HTTPException(status_code=400, detail="Message is required")

    conn = await get_connection()
    try:
        model_path = "sentence-transformers/all-mpnet-base-v2"
        model_label = model_path
        if req.model_id:
            mrow = await conn.fetchrow("SELECT name, model_id FROM embedding_models WHERE id = $1 OR model_id = $1", req.model_id)
            if mrow:
                model_path = mrow["model_id"]
                model_label = mrow["name"]

        from sentence_transformers import SentenceTransformer, util
        embedder = SentenceTransformer(model_path)
        q_emb = embedder.encode(query, convert_to_tensor=True)

        if req.mode == "vectordb" and req.connector_id:
            crow = await conn.fetchrow("SELECT name, config_json FROM connectors WHERE id = $1", req.connector_id)
            if not crow:
                raise HTTPException(status_code=404, detail="Vector DB connector not found")
            cfg = json.loads(crow["config_json"] or "{}")
            table = cfg.get("collection") or "documents"
            vec_col = cfg.get("vector_column") or "embedding"
            vec_str = "[" + ",".join(f"{float(x):.6f}" for x in q_emb.tolist()) + "]"
            sql = f"SELECT *, 1 - ({vec_col} <=> $1::vector) AS score FROM {table} ORDER BY {vec_col} <=> $1::vector LIMIT $2"
            hits = await conn.fetch(sql, vec_str, req.top_k)
            results = []
            for h in hits:
                d = {k: v for k, v in dict(h).items() if k != vec_col and not isinstance(v, (bytes, memoryview))}
                score = float(d.pop("score", 0.0))
                text_val = d.get("text") or d.get("content") or d.get("support_passage") or json.dumps(d, default=str)
                results.append({"score": round(score, 4), "text": str(text_val), "metadata": d})
            return {"model": model_label, "source": crow["name"], "matches": results}

        # Default: search connected training/corpus file using the selected trained model
        frow = None
        if req.file_connector_id:
            frow = await conn.fetchrow("SELECT name, config_json FROM connectors WHERE id = $1", req.file_connector_id)
        if not frow:
            frow = await conn.fetchrow("SELECT name, config_json FROM connectors WHERE category IN ('storage', 'file') ORDER BY created_at DESC LIMIT 1")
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

        c_emb = embedder.encode(corpus_texts, convert_to_tensor=True)
        scores = util.cos_sim(q_emb, c_emb)[0]
        score_list = scores.tolist()[0] if hasattr(scores, 'ndim') and scores.ndim == 2 else scores.tolist()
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
