import os, shutil, sqlite3, sys, tempfile, uuid
from pathlib import Path
import httpx, pytest, pytest_asyncio

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from dotenv import load_dotenv
load_dotenv(Path(__file__).resolve().parents[1] / ".env")
STORE = Path(tempfile.mkdtemp(prefix="loadai_e2e_"))
os.environ.update({
    "DEPLOYMENT_MODE": "saas",
    "SELF_HOSTED_AUTO_LOGIN": "false",
    "STORAGE_ROOT": str(STORE),
    "EMBEDDING_ALLOW_HASH_FALLBACK": "true",
})
os.environ.setdefault("JWT_SECRET_KEY", "e2e-jwt-secret-key-min-32-chars-01")
os.environ.setdefault("APP_SECRET_KEY", "e2e-app-secret-key-min-32-chars-01")
os.environ.setdefault("ENCRYPTION_KEY", "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=")

def make_pdf(text: str) -> bytes:
    esc = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    s = f"BT /F1 12 Tf 72 720 Td ({esc}) Tj ET\n".encode("latin-1")
    objs = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        b"3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n",
        b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
        f"5 0 obj\n<< /Length {len(s)} >>\nstream\n".encode() + s + b"endstream\nendobj\n",
    ]
    buf, offs = bytearray(b"%PDF-1.4\n"), [0]
    for o in objs:
        offs.append(len(buf)); buf.extend(o)
    xref = len(buf)
    buf.extend(f"xref\n0 {len(offs)}\n0000000000 65535 f \n".encode())
    buf.extend("".join(f"{o:010d} 00000 n \n" for o in offs[1:]).encode())
    return bytes(buf + f"trailer\n<< /Size {len(offs)} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode())

def rows(data, *keys):
    if isinstance(data, list): return data
    for k in keys:
        if isinstance(data, dict) and isinstance(data.get(k), list): return data[k]
    return []

def count_vecs(db: Path) -> int:
    if not db.exists(): return 0
    with sqlite3.connect(db) as con:
        tbls = [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")]
        return sum(int(con.execute(f'SELECT COUNT(*) FROM "{t}"').fetchone()[0]) for t in tbls)

async def pick_nodes(client):
    r = await client.get("/workflow-components/list")
    ids = [str(c.get("type") or c.get("id") or "") for c in rows(r.json(), "components", "items")] if r.status_code == 200 else []
    pick = lambda opts: next((x for x in ids if any(o in x.lower() for o in opts)), opts[0])
    return pick(["file_source", "source"]), pick(["embed", "document_embedder"]), next((x for x in ids if x == "vector-target"), pick(["sqlite_vec", "pgvector"]))

@pytest_asyncio.fixture
async def ctx(database):
    import core.config as config, core.database as database, main
    config.APP_CONFIG.update({"deployment_mode": "saas", "self_hosted_auto_login": False, "storage_root": str(STORE)})
    orgs, emails = [], []
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=main.app), base_url="http://test", timeout=60) as client:
        yield client, orgs, emails
    conn = await database.get_connection()
    try:
        for o in orgs: await conn.execute("DELETE FROM organizations WHERE id = $1::uuid", o)
        for e in emails: await conn.execute("DELETE FROM users WHERE LOWER(email) = LOWER($1)", e)
    finally:
        await conn.close()
    shutil.rmtree(STORE, ignore_errors=True)

async def signup(client, email, pw, name, org, orgs, emails):
    emails.append(email)
    assert (await client.post("/auth/register", json={"email": email, "password": pw, "full_name": name, "org_name": org, "project_name": "Default Project"})).status_code in (200, 201)
    tok = (await client.post("/auth/login", json={"email": email, "password": pw})).json()["access_token"]
    oid = (await client.get("/auth/me", headers={"Authorization": f"Bearer {tok}"})).json()["orgs"][0]["id"]
    orgs.append(oid)
    return tok, oid

@pytest.mark.slow
@pytest.mark.asyncio
async def test_e2e_saas(ctx):
    client, orgs, emails = ctx
    tag = uuid.uuid4().hex[:8]
    tok_a, org_a = await signup(client, f"alice+{tag}@acme.com", "AcmePass!2026", "Alice", "Acme Corp", orgs, emails)
    pr = await client.post(f"/orgs/{org_a}/projects", headers={"Authorization": f"Bearer {tok_a}"}, json={"name": "Production RAG"})
    assert pr.status_code in (200, 201), pr.text
    proj_a = (pr.json().get("project") or pr.json())["id"]
    ha = {"Authorization": f"Bearer {tok_a}", "X-Org-ID": str(org_a), "X-Project-ID": str(proj_a)}

    up = await client.post("/api/filesystem/upload", headers=ha, data={"folder": "docs"}, files={"file": ("m.pdf", make_pdf(f"Threshold 942 kPa ({tag})"), "application/pdf")})
    assert up.status_code in (200, 201), up.text
    rel = up.json()["path"]
    src_resp = await client.post("/api/connectors", headers=ha, json={"name": "Src", "category": "storage", "provider": "local_files", "config": {"directory": "docs", "file_path": rel}}, follow_redirects=True)
    assert src_resp.status_code in (200, 201), f"{src_resp.status_code}: {src_resp.text}"
    src_id = (src_resp.json().get("connector") or src_resp.json())["id"]
    secret, db_file, col = f"sk-secret-{tag}", STORE / f"vec_{tag}.db", f"rag_{tag}"
    vec_resp = await client.post("/api/connectors", headers=ha, json={"name": "Vec", "category": "db", "provider": "sqlite_vec", "config": {"file_path": str(db_file), "connection_uri": f"sqlite:///{db_file}", "collection": col}, "credentials": {"api_key": secret}})
    assert vec_resp.status_code in (200, 201), vec_resp.text
    vec_id = (vec_resp.json().get("connector") or vec_resp.json())["id"]

    conns = rows((await client.get("/api/connectors", headers=ha)).json(), "connectors", "items")
    vec_row = next(c for c in conns if c["id"] == vec_id)
    assert secret not in str(vec_row) and "****" in str(vec_row)

    s_t, e_t, v_t = await pick_nodes(client)
    flow = {"flow_name": f"Ingest {tag}", "folder_name": "E2E", "nodes": [{"id": "s", "type": s_t, "data": {"connector_id": src_id, "file_path": rel}}, {"id": "e", "type": e_t, "data": {"text_column": "text"}}, {"id": "v", "type": v_t, "data": {"connector_id": vec_id, "collection": col, "id_strategy": "deterministic", "upsert": True}}], "edges": [{"id": "e1", "source": "s", "target": "e"}, {"id": "e2", "source": "e", "target": "v"}]}
    flow_resp = await client.post("/state-flows", headers=ha, json=flow, follow_redirects=True)
    assert flow_resp.status_code in (200, 201), f"{flow_resp.status_code}: {flow_resp.text}"
    fid = (flow_resp.json().get("flow") or flow_resp.json())["id"]
    used_model_id = {"id": ""}
    async def ingest_once():
        docs = [{"id": f"doc-{tag}-0", "text": f"Threshold 942 kPa ({tag})", "source": rel, "chunk_index": 0}]
        m_id = "BAAI/bge-small-en-v1.5"
        for mp in ("/api/models", "/models"):
            ml = await client.get(mp, headers=ha, follow_redirects=True)
            if ml.status_code != 200:
                continue
            existing = rows(ml.json(), "models", "items")
            mpnet = next((m for m in existing if "mpnet" in str(m).lower() or m.get("dimensions") == 768), None)
            if mpnet:
                m_id = str(mpnet["id"])
                break
            mc = await client.post(
                mp,
                headers=ha,
                json={
                    "name": f"E2E Embed {tag}",
                    "provider": "fastembed",
                    "model_name": "BAAI/bge-small-en-v1.5",
                    "model_id": "BAAI/bge-small-en-v1.5",
                    "dimensions": 384,
                },
                follow_redirects=True,
            )
            if mc.status_code in (200, 201):
                m_id = str((mc.json().get("model") or mc.json())["id"])
                break

        def fill_schema(schema, defaults, overrides):
            cfg = dict(defaults or {})
            fields = schema if isinstance(schema, list) else (schema.get("fields") or schema.get("config") or [])
            for f in fields:
                if not isinstance(f, dict) or not f.get("name"):
                    continue
                k, lbl = f["name"], f"{f['name']} {f.get('label', '')}".lower()
                if "connector" in lbl and overrides.get("connector_id"):
                    cfg[k] = overrides["connector_id"]
                elif ("collection" in lbl or "table" in lbl) and overrides.get("collection"):
                    cfg[k] = overrides["collection"]
                elif "model" in lbl and not cfg.get(k):
                    cfg[k] = m_id
                elif f.get("required") and not cfg.get(k):
                    cfg[k] = f.get("default") or "text"
            return {**cfg, **overrides}

        e_sch = (await client.get(f"/workflow-components/{e_t}/schema")).json()
        e_def = (await client.get(f"/workflow-components/{e_t}/defaults")).json()
        v_sch = (await client.get(f"/workflow-components/{v_t}/schema")).json()
        v_def = (await client.get(f"/workflow-components/{v_t}/defaults")).json()
        e_cfg = fill_schema(e_sch, e_def, {"text_column": "text", "text_field": "text"})
        emb = await client.post(f"/workflow-components/{e_t}/execute", headers=ha, json={"component_type": e_t, "inputs": {"records": docs, "data": docs}, "config": e_cfg})
        assert emb.status_code == 200 and emb.json().get("success"), f"{e_t}: {emb.status_code} {emb.text} | cfg={e_cfg}"
        used_model_id["id"] = m_id
        emb_data = emb.json().get("data")
        v_cfg = fill_schema(v_sch, v_def, {"connector_id": vec_id, "collection": col, "table_name": col, "id_strategy": "deterministic", "upsert": True, "create_if_missing": True})
        tgt = await client.post(f"/workflow-components/{v_t}/execute", headers=ha, json={"component_type": v_t, "inputs": {"records": emb_data, "data": emb_data}, "config": v_cfg})
        assert tgt.status_code == 200 and tgt.json().get("success"), f"{v_t}: {tgt.status_code} {tgt.text}"

    await ingest_once()
    n1 = count_vecs(db_file)
    assert n1 > 0
    chat = await client.post("/api/playground/chat", headers=ha, json={"message": "threshold?", "mode": "vectordb", "connector_id": vec_id, "model_id": "BAAI/bge-small-en-v1.5", "synthesize": False})
    assert chat.status_code == 200 and "942 kPa" in str(chat.json()), f"{chat.status_code}: {chat.text}"

    await ingest_once()
    assert count_vecs(db_file) == n1

    tok_b, org_b = await signup(client, f"bob+{tag}@evilcorp.com", "EvilPass!2026", "Bob", "EvilCorp", orgs, emails)
    proj_b = rows((await client.get(f"/orgs/{org_b}/projects", headers={"Authorization": f"Bearer {tok_b}"})).json(), "projects", "items")[0]["id"]
    hb = {"Authorization": f"Bearer {tok_b}", "X-Org-ID": str(org_b), "X-Project-ID": str(proj_b)}
    assert (await client.get(f"/api/filesystem/connector-preview/{src_id}", headers=hb)).status_code in (403, 404)
    assert (await client.delete(f"/state-flows/{fid}", headers=hb)).status_code in (403, 404)
    assert (await client.post("/api/playground/chat", headers=hb, json={"message": "threshold?", "mode": "vectordb", "connector_id": vec_id, "synthesize": False})).status_code in (403, 404)

    v_email = f"viewer+{tag}@acme.com"; emails.append(v_email)
    assert (await client.post(f"/orgs/{org_a}/members", headers=ha, json={"email": v_email, "full_name": "Vera", "password": "ViewerPass!2026", "role": "viewer", "allowed_project_ids": [proj_a]})).status_code in (200, 201)
    tv = (await client.post("/auth/login", json={"email": v_email, "password": "ViewerPass!2026"})).json()["access_token"]
    hv = {"Authorization": f"Bearer {tv}", "X-Org-ID": str(org_a), "X-Project-ID": str(proj_a)}
    assert (await client.post("/api/connectors", headers=hv, json={"name": "No", "category": "storage", "provider": "local_files", "config": {}})).status_code == 403
    assert (await client.delete(f"/api/connectors/{src_id}", headers=hv)).status_code == 403
    assert (await client.post(f"/workflow-components/{e_t}/execute", headers=hv, json={"component_type": e_t, "inputs": {}, "config": {}})).status_code == 403
