"""
Streaming readers / writers for vector connectors.

Readers yield `VectorBatch` objects of at most `batch_size` rows, so a whole
index is never loaded at once. Writers upsert batch by batch.

Supported:
  db    pgvector, qdrant, pinecone, weaviate, sqlite_vec
  file  .json / .jsonl / .csv / .npy  (local path or s3://bucket/key; S3 needs boto3)
"""
import asyncio
import csv
import io
import json
import re
import sqlite3
import uuid
from contextlib import aclosing
from dataclasses import dataclass
from pathlib import Path
from typing import Any, AsyncIterator, Dict, Iterator, List, Optional, Tuple
from urllib.parse import quote, urlparse

import httpx
import numpy as np

FILE_EXTENSIONS = (".json", ".jsonl", ".csv", ".npy", ".pdf")
S3_URI = re.compile(r"^s3://([a-z0-9][a-z0-9.\-]{1,61}[a-z0-9])/(.+)$")
_IDENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
HTTP_TIMEOUT = 60.0


class ConnectorIOError(Exception):
    pass


@dataclass
class VectorBatch:
    ids: List[str]
    vectors: np.ndarray
    payloads: Optional[List[Dict[str, Any]]] = None

    def head(self, n: int) -> "VectorBatch":
        return VectorBatch(self.ids[:n], self.vectors[:n], self.payloads[:n] if self.payloads else None)


# ---------------------------------------------------------------- helpers

def cfg(connector: Dict[str, Any], key: str, default: Any = None) -> Any:
    value = connector["config"].get(key)
    return default if value in (None, "") else value


def require(connector: Dict[str, Any], key: str, label: str) -> Any:
    value = cfg(connector, key)
    if value is None:
        raise ConnectorIOError(f"{label} is not configured on connector '{connector['name']}'")
    return value


def secret(connector: Dict[str, Any], *keys: str) -> Optional[str]:
    for key in keys:
        if connector["credentials"].get(key):
            return connector["credentials"][key]
    return None


def quote_ident(name: str) -> str:
    parts = str(name).split(".")
    if not all(_IDENT.match(p) for p in parts):
        raise ConnectorIOError(f"Invalid SQL identifier: {name!r}")
    return ".".join(f'"{p}"' for p in parts)


def to_matrix(rows: List[Any]) -> np.ndarray:
    matrix = np.asarray(rows, dtype=np.float32)
    if matrix.ndim != 2:
        raise ConnectorIOError("Vectors have inconsistent dimensions")
    return matrix


def parse_vector(value: Any) -> List[float]:
    if isinstance(value, (list, tuple)):
        return list(value)
    if isinstance(value, np.ndarray):
        return value.tolist()
    if isinstance(value, (bytes, bytearray, memoryview)):
        return np.frombuffer(bytes(value), dtype=np.float32).tolist()
    if isinstance(value, str):
        text = value.strip()
        if text.startswith("["):
            return json.loads(text)
        return [float(x) for x in re.split(r"[\s;,|]+", text) if x]
    raise ConnectorIOError(f"Unsupported vector value of type {type(value).__name__}")


def vector_literal(vector: np.ndarray) -> str:
    return "[" + ",".join(map(str, vector.tolist())) + "]"


def http_base(connector: Dict[str, Any], default_port: int) -> str:
    uri = cfg(connector, "connection_uri") or f"{cfg(connector, 'host', 'localhost')}:{cfg(connector, 'port', default_port)}"
    if "://" not in uri:
        uri = f"http://{uri}"
    return uri.rstrip("/")


def raise_for_status(response: httpx.Response, what: str) -> None:
    if response.status_code >= 400:
        raise ConnectorIOError(f"{what} failed: HTTP {response.status_code} {response.text[:300]}")


def point_uuid(source_id: str) -> str:
    clean_id = str(source_id or "").strip()
    try:
        return str(uuid.UUID(clean_id))
    except ValueError:
        return str(uuid.uuid5(uuid.NAMESPACE_URL, f"loadai:{clean_id}"))


def file_location(connector: Dict[str, Any]) -> str:
    c = connector.get("config") or {}
    if c.get("file_path"):
        return str(c["file_path"])
    if c.get("directory") and (c.get("filename") or c.get("file_pattern")):
        return str(Path(c["directory"]) / (c.get("filename") or c.get("file_pattern")))
    return str(require(connector, "file_path", "File path / bucket URI"))


def file_extension(location: str) -> str:
    path = urlparse(location).path if location.startswith("s3://") else location
    return Path(path).suffix.lower()


def parse_s3_uri(uri: str) -> Tuple[str, str]:
    match = S3_URI.match(uri)
    if not match:
        raise ConnectorIOError(f"Invalid S3 URI {uri!r} (expected s3://bucket/path/file.ext)")
    return match.group(1), match.group(2)


def s3_client(connector: Dict[str, Any]):
    try:
        import boto3  # optional dependency
    except ImportError as exc:
        raise ConnectorIOError("S3 connectors need boto3 (pip install boto3)") from exc
    return boto3.client(
        "s3",
        aws_access_key_id=secret(connector, "aws_access_key_id"),
        aws_secret_access_key=secret(connector, "aws_secret_access_key"),
        region_name=cfg(connector, "region"),
        endpoint_url=cfg(connector, "endpoint_url"),
    )


def sqlite_path(connector: Dict[str, Any]) -> str:
    path = str(cfg(connector, "connection_uri") or require(connector, "file_path", "SQLite database path"))
    return re.sub(r"^sqlite:/{2,3}", "", path)


def open_sqlite(path: str) -> sqlite3.Connection:
    conn = sqlite3.connect(path, check_same_thread=False)
    try:  # sqlite-vec is optional; plain JSON / float32 BLOB columns work without it
        import sqlite_vec  # type: ignore

        conn.enable_load_extension(True)
        sqlite_vec.load(conn)
        conn.enable_load_extension(False)
    except Exception:
        pass
    return conn


async def pg_connect(connector: Dict[str, Any], timeout: float = 10.0):
    """Keyword-based PostgreSQL connection (see pgconn) - never builds a DSN string."""
    from . import pgconn  # lazy: pgconn imports this module

    return await pgconn.connect(connector, timeout=timeout)


def pinecone_headers(connector: Dict[str, Any]) -> Dict[str, str]:
    key = secret(connector, "api_key")
    if not key:
        raise ConnectorIOError("Pinecone needs an API key")
    return {"Api-Key": key, "X-Pinecone-API-Version": "2025-01"}


def bearer_headers(connector: Dict[str, Any], header: str = "Authorization") -> Dict[str, str]:
    key = secret(connector, "api_key")
    if not key:
        return {}
    return {header: key} if header != "Authorization" else {"Authorization": f"Bearer {key}"}


# ---------------------------------------------------------------- readers

async def _read_pgvector(c: Dict[str, Any], batch_size: int) -> AsyncIterator[VectorBatch]:
    from . import supabase_rest

    if supabase_rest.uses_https(c):  # Supabase over HTTPS (port 443) instead of PostgreSQL TCP
        async with aclosing(supabase_rest.read(c, batch_size)) as batches:
            async for batch in batches:
                yield batch
        return
    table = quote_ident(require(c, "collection", "Table name"))
    column = quote_ident(cfg(c, "vector_column", "embedding"))
    id_column = quote_ident(cfg(c, "id_column", "id"))
    conn = await pg_connect(c)
    try:
        async with conn.transaction():
            cursor = await conn.cursor(f"SELECT {id_column}::text AS id, {column}::text AS v FROM {table}")
            while True:
                rows = await cursor.fetch(batch_size)
                if not rows:
                    break
                yield VectorBatch([r["id"] for r in rows], to_matrix([json.loads(r["v"]) for r in rows]))
    finally:
        from .pgconn import close_connection

        await close_connection(conn)


async def _read_qdrant(c: Dict[str, Any], batch_size: int) -> AsyncIterator[VectorBatch]:
    base = http_base(c, 6333)
    collection = quote(str(require(c, "collection", "Collection name")), safe="")
    vector_name = cfg(c, "vector_column")
    async with httpx.AsyncClient(timeout=HTTP_TIMEOUT, headers=bearer_headers(c, "api-key")) as client:
        offset = None
        while True:
            body: Dict[str, Any] = {
                "limit": batch_size,
                "with_payload": True,
                "with_vector": [vector_name] if vector_name else True,
            }
            if offset is not None:
                body["offset"] = offset
            response = await client.post(f"{base}/collections/{collection}/points/scroll", json=body)
            raise_for_status(response, "Qdrant scroll")
            result = response.json()["result"]
            ids, rows, payloads = [], [], []
            for point in result.get("points", []):
                vector = point.get("vector")
                if isinstance(vector, dict):
                    vector = vector.get(vector_name) if vector_name else next(iter(vector.values()), None)
                if vector is None:
                    continue
                ids.append(str(point["id"]))
                rows.append(vector)
                payloads.append(point.get("payload") or {})
            if ids:
                yield VectorBatch(ids, to_matrix(rows), payloads)
            offset = result.get("next_page_offset")
            if offset is None:
                break


async def _read_pinecone(c: Dict[str, Any], batch_size: int) -> AsyncIterator[VectorBatch]:
    base = http_base(c, 443)
    namespace = cfg(c, "namespace", "")
    async with httpx.AsyncClient(timeout=HTTP_TIMEOUT, headers=pinecone_headers(c)) as client:
        token = None
        ids: List[str] = []
        rows: List[Any] = []
        payloads: List[Dict[str, Any]] = []
        while True:
            params: Dict[str, Any] = {"limit": 100, "namespace": namespace}
            if token:
                params["paginationToken"] = token
            listed = await client.get(f"{base}/vectors/list", params=params)
            raise_for_status(listed, "Pinecone list")
            listing = listed.json()
            page_ids = [v["id"] for v in listing.get("vectors", [])]
            if page_ids:
                fetched = await client.get(
                    f"{base}/vectors/fetch",
                    params=[("ids", i) for i in page_ids] + [("namespace", namespace)],
                )
                raise_for_status(fetched, "Pinecone fetch")
                for vid, item in fetched.json().get("vectors", {}).items():
                    ids.append(vid)
                    rows.append(item["values"])
                    payloads.append(item.get("metadata") or {})
                while len(ids) >= batch_size:
                    yield VectorBatch(ids[:batch_size], to_matrix(rows[:batch_size]), payloads[:batch_size])
                    ids, rows, payloads = ids[batch_size:], rows[batch_size:], payloads[batch_size:]
            token = (listing.get("pagination") or {}).get("next")
            if not token or not page_ids:
                break
        if ids:
            yield VectorBatch(ids, to_matrix(rows), payloads)


async def _read_weaviate(c: Dict[str, Any], batch_size: int) -> AsyncIterator[VectorBatch]:
    base = http_base(c, 8080)
    class_name = str(require(c, "collection", "Class / collection name"))
    page = min(batch_size, 1000)
    async with httpx.AsyncClient(timeout=HTTP_TIMEOUT, headers=bearer_headers(c)) as client:
        after = None
        while True:
            params: Dict[str, Any] = {"class": class_name, "limit": page, "include": "vector"}
            if after:
                params["after"] = after
            response = await client.get(f"{base}/v1/objects", params=params)
            raise_for_status(response, "Weaviate objects")
            objects = response.json().get("objects") or []
            usable = [o for o in objects if o.get("vector")]
            if usable:
                yield VectorBatch(
                    [o["id"] for o in usable],
                    to_matrix([o["vector"] for o in usable]),
                    [o.get("properties") or {} for o in usable],
                )
            if len(objects) < page:
                break
            after = objects[-1]["id"]


async def _read_sqlite(c: Dict[str, Any], batch_size: int) -> AsyncIterator[VectorBatch]:
    path = sqlite_path(c)
    if not Path(path).is_file():
        raise ConnectorIOError(f"SQLite database not found: {path}")
    table = quote_ident(require(c, "collection", "Table name"))
    column = quote_ident(cfg(c, "vector_column", "embedding"))
    id_column = quote_ident(cfg(c, "id_column", "id"))
    conn = open_sqlite(path)
    try:
        cursor = conn.execute(f"SELECT {id_column}, {column} FROM {table}")
        while True:
            rows = await asyncio.to_thread(cursor.fetchmany, batch_size)
            if not rows:
                break
            yield VectorBatch([str(r[0]) for r in rows], to_matrix([parse_vector(r[1]) for r in rows]))
    finally:
        conn.close()


def _split_record(record: Dict[str, Any], index: int, id_field: str, vector_field: str) -> Tuple[str, List[float], Dict[str, Any]]:
    vector = record.get(vector_field)
    if vector is None:
        vector = next((record[k] for k in ("vector", "embedding", "values") if k in record), None)
    if vector is None:
        raise ConnectorIOError(f"Record {index} has no '{vector_field}' field")
    payload = {k: v for k, v in record.items() if k not in (vector_field, id_field, "vector", "embedding", "values")}
    return str(record.get(id_field, index)), parse_vector(vector), payload


def _batched_records(records: Iterator[Dict[str, Any]], batch_size: int, id_field: str, vector_field: str) -> Iterator[VectorBatch]:
    ids, rows, payloads = [], [], []
    for index, record in enumerate(records):
        rid, vector, payload = _split_record(record, index, id_field, vector_field)
        ids.append(rid)
        rows.append(vector)
        payloads.append(payload)
        if len(ids) >= batch_size:
            yield VectorBatch(ids, to_matrix(rows), payloads)
            ids, rows, payloads = [], [], []
    if ids:
        yield VectorBatch(ids, to_matrix(rows), payloads)


def _json_records(handle: io.TextIOBase) -> Iterator[Dict[str, Any]]:
    data = json.load(handle)
    if isinstance(data, dict):
        data = next((v for v in data.values() if isinstance(v, list)), [])
    for item in data:
        yield item if isinstance(item, dict) else {"vector": item}


def _jsonl_records(handle: io.TextIOBase) -> Iterator[Dict[str, Any]]:
    for line in handle:
        if line.strip():
            yield json.loads(line)


async def _read_file(c: Dict[str, Any], batch_size: int) -> AsyncIterator[VectorBatch]:
    location = file_location(c)
    ext = file_extension(location)
    if ext not in FILE_EXTENSIONS:
        raise ConnectorIOError(f"Unsupported file type '{ext}' (use {', '.join(FILE_EXTENSIONS)})")
    id_field = cfg(c, "id_field", "id")
    vector_field = cfg(c, "vector_field", "vector")

    if location.startswith("s3://"):
        bucket, key = parse_s3_uri(location)
        response = await asyncio.to_thread(s3_client(c).get_object, Bucket=bucket, Key=key)
        raw = await asyncio.to_thread(response["Body"].read)
        source: Any = io.BytesIO(raw)
    else:
        if not Path(location).is_file():
            raise ConnectorIOError(f"File not found: {location}")
        source = location

    if ext == ".npy":
        matrix = np.load(source, mmap_mode="r") if isinstance(source, str) else np.load(source)
        if matrix.ndim != 2:
            raise ConnectorIOError(f"Expected a 2-D array, got shape {matrix.shape}")
        for start in range(0, matrix.shape[0], batch_size):
            end = min(start + batch_size, matrix.shape[0])
            yield VectorBatch([str(i) for i in range(start, end)], np.asarray(matrix[start:end], dtype=np.float32))
        return

    handle = (
        open(source, "r", encoding="utf-8-sig", newline="")
        if isinstance(source, str)
        else io.TextIOWrapper(source, encoding="utf-8-sig", newline="")
    )
    with handle:
        if ext == ".csv":
            records: Iterator[Dict[str, Any]] = csv.DictReader(handle)
        elif ext == ".jsonl":
            records = _jsonl_records(handle)
        else:
            records = _json_records(handle)
        for batch in _batched_records(records, batch_size, id_field, vector_field):
            yield batch


_READERS = {
    "pgvector": _read_pgvector,
    "qdrant": _read_qdrant,
    "pinecone": _read_pinecone,
    "weaviate": _read_weaviate,
    "sqlite_vec": _read_sqlite,
}


async def iter_batches(connector: Dict[str, Any], batch_size: int, limit: Optional[int] = None) -> AsyncIterator[VectorBatch]:
    """Stream a DB / file connector in batches of at most `batch_size` vectors."""
    if connector["category"] == "file":
        reader = _read_file
    elif connector["provider"] in _READERS:
        reader = _READERS[connector["provider"]]
    else:
        raise ConnectorIOError(f"Connector '{connector['name']}' ({connector['provider']}) cannot be read as a vector source")

    produced = 0
    async with aclosing(reader(connector, max(1, int(batch_size)))) as batches:
        async for batch in batches:
            if limit:
                remaining = limit - produced
                if remaining <= 0:
                    break
                if len(batch.ids) > remaining:
                    batch = batch.head(remaining)
            produced += len(batch.ids)
            yield batch
            if limit and produced >= limit:
                break


async def peek(connector: Dict[str, Any], n: int) -> Optional[VectorBatch]:
    async with aclosing(iter_batches(connector, n, limit=n)) as batches:
        async for batch in batches:
            return batch
    return None


# ---------------------------------------------------------------- writers

class VectorWriter:
    def __init__(self, connector: Dict[str, Any], create_if_missing: bool = True):
        self.c = connector
        self.create_if_missing = create_if_missing

    async def open(self, dimensions: int) -> None: ...

    async def write(self, batch: VectorBatch) -> None:
        raise NotImplementedError

    async def close(self) -> None: ...


class PgvectorWriter(VectorWriter):
    async def open(self, dimensions: int) -> None:
        self.table_name = str(require(self.c, "collection", "Table name"))
        self.table = quote_ident(self.table_name)
        self.column = quote_ident(cfg(self.c, "vector_column", "embedding"))
        self.id_column = quote_ident(cfg(self.c, "id_column", "id"))
        self.text_col_name = str(cfg(self.c, "text_column", "text") or "text").strip()
        self.metadata_col_name = str(cfg(self.c, "metadata_column", "metadata") or "metadata").strip()
        self.text_column = quote_ident(self.text_col_name)
        self.metadata_column = quote_ident(self.metadata_col_name)
        self.conn = await pg_connect(self.c)
        try:
            await self._prepare(dimensions)
        except BaseException:
            await self.close()  # never leave a pooler session open when setup fails
            raise

    async def _prepare(self, dimensions: int) -> None:
        if self.create_if_missing:
            await self.conn.execute("CREATE EXTENSION IF NOT EXISTS vector")
            await self.conn.execute(
                f"CREATE TABLE IF NOT EXISTS {self.table} ({self.id_column} TEXT PRIMARY KEY, {self.column} vector({int(dimensions)}), {self.text_column} TEXT, {self.metadata_column} JSONB)"
            )
            await self.conn.execute(f"ALTER TABLE {self.table} ADD COLUMN IF NOT EXISTS {self.text_column} TEXT")
            await self.conn.execute(f"ALTER TABLE {self.table} ADD COLUMN IF NOT EXISTS {self.metadata_column} JSONB")
        id_type = await self.conn.fetchval(
            "SELECT format_type(atttypid, atttypmod) FROM pg_attribute "
            "WHERE attrelid = to_regclass($1) AND attname = $2 AND NOT attisdropped",
            self.table_name,
            cfg(self.c, "id_column", "id"),
        )
        if not id_type:
            raise ConnectorIOError(f"Table {self.table_name} (or its id column) does not exist")
        if str(cfg(self.c, "write_mode", "append") or "append").strip().lower() == "overwrite":
            await self.conn.execute(f"TRUNCATE TABLE {self.table}")
        has_text = await self.conn.fetchval(
            "SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass($1) AND attname = $2 AND NOT attisdropped",
            self.table_name,
            self.text_col_name,
        )
        has_meta = await self.conn.fetchval(
            "SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass($1) AND attname = $2 AND NOT attisdropped",
            self.table_name,
            self.metadata_col_name,
        )
        self._store_payload = bool(has_text and has_meta)
        if self._store_payload:
            self.sql = (
                f"INSERT INTO {self.table} ({self.id_column}, {self.column}, {self.text_column}, {self.metadata_column}) "
                f"VALUES (($1::text)::{id_type}, ($2::text)::vector, $3, ($4::text)::jsonb) "
                f"ON CONFLICT ({self.id_column}) DO UPDATE SET {self.column} = EXCLUDED.{self.column}, {self.text_column} = EXCLUDED.{self.text_column}, {self.metadata_column} = EXCLUDED.{self.metadata_column}"
            )
        else:
            self.sql = (
                f"INSERT INTO {self.table} ({self.id_column}, {self.column}) "
                f"VALUES (($1::text)::{id_type}, ($2::text)::vector) "
                f"ON CONFLICT ({self.id_column}) DO UPDATE SET {self.column} = EXCLUDED.{self.column}"
            )

    async def write(self, batch: VectorBatch) -> None:
        if getattr(self, "_store_payload", False):
            payloads = batch.payloads or [{} for _ in batch.ids]
            rows = []
            for i, v, p in zip(batch.ids, batch.vectors, payloads):
                p_dict = p if isinstance(p, dict) else {}
                txt = str(p_dict.get("text") or p_dict.get("content") or "")
                rows.append((i, vector_literal(v), txt, json.dumps(p_dict, default=str)))
            await self.conn.executemany(self.sql, rows)
        else:
            await self.conn.executemany(self.sql, [(i, vector_literal(v)) for i, v in zip(batch.ids, batch.vectors)])

    async def close(self) -> None:
        if getattr(self, "conn", None) is not None:
            from .pgconn import close_connection

            await close_connection(self.conn)
            self.conn = None


class QdrantWriter(VectorWriter):
    async def open(self, dimensions: int) -> None:
        self.base = http_base(self.c, 6333)
        self.collection = quote(str(require(self.c, "collection", "Collection name")), safe="")
        self.vector_name = cfg(self.c, "vector_column")
        self.client = httpx.AsyncClient(timeout=HTTP_TIMEOUT, headers=bearer_headers(self.c, "api-key"))
        existing = await self.client.get(f"{self.base}/collections/{self.collection}")
        if existing.status_code == 404:
            if not self.create_if_missing:
                raise ConnectorIOError(f"Qdrant collection '{self.collection}' does not exist")
            params = {"size": int(dimensions), "distance": "Cosine"}
            created = await self.client.put(
                f"{self.base}/collections/{self.collection}",
                json={"vectors": {self.vector_name: params} if self.vector_name else params},
            )
            raise_for_status(created, "Qdrant create collection")
        else:
            raise_for_status(existing, "Qdrant get collection")

    async def write(self, batch: VectorBatch) -> None:
        payloads = batch.payloads or [{} for _ in batch.ids]
        points = []
        for rid, vector, payload in zip(batch.ids, batch.vectors, payloads):
            values = vector.tolist()
            points.append({
                "id": int(rid) if rid.isdigit() else point_uuid(rid),
                "vector": {self.vector_name: values} if self.vector_name else values,
                "payload": {**payload, "source_id": rid},
            })
        for start in range(0, len(points), 256):
            response = await self.client.put(
                f"{self.base}/collections/{self.collection}/points",
                params={"wait": "true"},
                json={"points": points[start:start + 256]},
            )
            raise_for_status(response, "Qdrant upsert")

    async def close(self) -> None:
        if getattr(self, "client", None) is not None:
            await self.client.aclose()


class PineconeWriter(VectorWriter):
    async def open(self, dimensions: int) -> None:
        self.base = http_base(self.c, 443)
        self.namespace = cfg(self.c, "namespace", "")
        self.chunk = max(1, min(100, 200_000 // max(1, int(dimensions))))
        self.client = httpx.AsyncClient(timeout=HTTP_TIMEOUT, headers=pinecone_headers(self.c))

    async def write(self, batch: VectorBatch) -> None:
        payloads = batch.payloads or [{} for _ in batch.ids]
        items = [
            {
                "id": rid,
                "values": vector.tolist(),
                "metadata": {k: v for k, v in payload.items() if isinstance(v, (str, int, float, bool))},
            }
            for rid, vector, payload in zip(batch.ids, batch.vectors, payloads)
        ]
        for start in range(0, len(items), self.chunk):
            response = await self.client.post(
                f"{self.base}/vectors/upsert",
                json={"vectors": items[start:start + self.chunk], "namespace": self.namespace},
            )
            raise_for_status(response, "Pinecone upsert")

    async def close(self) -> None:
        if getattr(self, "client", None) is not None:
            await self.client.aclose()


class WeaviateWriter(VectorWriter):
    async def open(self, dimensions: int) -> None:
        self.base = http_base(self.c, 8080)
        self.class_name = str(require(self.c, "collection", "Class / collection name"))
        self.client = httpx.AsyncClient(timeout=HTTP_TIMEOUT, headers=bearer_headers(self.c))

    async def write(self, batch: VectorBatch) -> None:
        objects = [
            {"class": self.class_name, "id": point_uuid(rid), "vector": vector.tolist(), "properties": {"source_id": rid}}
            for rid, vector in zip(batch.ids, batch.vectors)
        ]
        for start in range(0, len(objects), 100):
            response = await self.client.post(f"{self.base}/v1/batch/objects", json={"objects": objects[start:start + 100]})
            raise_for_status(response, "Weaviate batch")
            failed = [r for r in response.json() if (r.get("result") or {}).get("errors")]
            if failed:
                raise ConnectorIOError(f"Weaviate rejected {len(failed)} objects: {failed[0]['result']['errors']}")

    async def close(self) -> None:
        if getattr(self, "client", None) is not None:
            await self.client.aclose()


class SqliteWriter(VectorWriter):
    async def open(self, dimensions: int) -> None:
        path = sqlite_path(self.c)
        self.table = quote_ident(require(self.c, "collection", "Table name"))
        self.column = quote_ident(cfg(self.c, "vector_column", "embedding"))
        self.id_column = quote_ident(cfg(self.c, "id_column", "id"))
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.conn = open_sqlite(path)
        if self.create_if_missing:
            self.conn.execute(f"CREATE TABLE IF NOT EXISTS {self.table} ({self.id_column} TEXT PRIMARY KEY, {self.column} TEXT, metadata TEXT)")
        cols = {r[1] for r in self.conn.execute(f"PRAGMA table_info({self.table})").fetchall()}
        if "metadata" not in cols:
            self.conn.execute(f"ALTER TABLE {self.table} ADD COLUMN metadata TEXT")
        self.sql = f"INSERT OR REPLACE INTO {self.table} ({self.id_column}, {self.column}, metadata) VALUES (?, ?, ?)"

    async def write(self, batch: VectorBatch) -> None:
        metas = batch.payloads or [{} for _ in batch.ids]
        rows = [(rid, json.dumps(vector.tolist()), json.dumps(meta or {}, default=str)) for rid, vector, meta in zip(batch.ids, batch.vectors, metas)]

        def _insert() -> None:
            self.conn.executemany(self.sql, rows)
            self.conn.commit()

        await asyncio.to_thread(_insert)

    async def close(self) -> None:
        if getattr(self, "conn", None) is not None:
            self.conn.close()


class FileWriter(VectorWriter):
    """Overwrites the target file. JSON/JSONL/CSV stream to disk; .npy is assembled in memory."""

    async def open(self, dimensions: int) -> None:
        self.location = file_location(self.c)
        self.ext = file_extension(self.location)
        if self.ext not in FILE_EXTENSIONS:
            raise ConnectorIOError(f"Unsupported file type '{self.ext}' (use {', '.join(FILE_EXTENSIONS)})")
        self.vector_field = cfg(self.c, "vector_field", "vector")
        self.id_field = cfg(self.c, "id_field", "id")
        self.is_s3 = self.location.startswith("s3://")
        if self.is_s3:
            self.bucket, self.key = parse_s3_uri(self.location)
            self.s3 = s3_client(self.c)
        self.chunks: List[np.ndarray] = []
        self.first = True
        if self.ext == ".npy":
            self.handle = None
            return
        if self.is_s3:
            self.buffer = io.StringIO()
            self.handle = self.buffer
        else:
            Path(self.location).parent.mkdir(parents=True, exist_ok=True)
            self.handle = open(self.location, "w", encoding="utf-8", newline="")
        if self.ext == ".csv":
            self.csv = csv.writer(self.handle)
            self.csv.writerow([self.id_field, self.vector_field])
        elif self.ext == ".json":
            self.handle.write("[\n")

    async def write(self, batch: VectorBatch) -> None:
        if self.ext == ".npy":
            self.chunks.append(np.asarray(batch.vectors, dtype=np.float32))
            return
        payloads = batch.payloads or [{} for _ in batch.ids]
        for rid, vector, payload in zip(batch.ids, batch.vectors, payloads):
            values = vector.tolist()
            if self.ext == ".csv":
                self.csv.writerow([rid, json.dumps(values)])
                continue
            record = json.dumps({**payload, self.id_field: rid, self.vector_field: values})
            if self.ext == ".jsonl":
                self.handle.write(record + "\n")
            else:
                self.handle.write(("" if self.first else ",\n") + record)
                self.first = False

    async def close(self) -> None:
        if not hasattr(self, "handle"):
            return
        if self.ext == ".npy":
            matrix = np.concatenate(self.chunks) if self.chunks else np.zeros((0, 0), dtype=np.float32)
            if self.is_s3:
                buffer = io.BytesIO()
                np.save(buffer, matrix)
                await asyncio.to_thread(self.s3.put_object, Bucket=self.bucket, Key=self.key, Body=buffer.getvalue())
            else:
                Path(self.location).parent.mkdir(parents=True, exist_ok=True)
                np.save(self.location, matrix)
            return
        if self.handle is None:
            return
        if self.ext == ".json":
            self.handle.write("\n]\n")
        if self.is_s3:
            body = self.buffer.getvalue().encode("utf-8")
            await asyncio.to_thread(self.s3.put_object, Bucket=self.bucket, Key=self.key, Body=body)
        else:
            self.handle.close()


_WRITERS = {
    "pgvector": PgvectorWriter,
    "qdrant": QdrantWriter,
    "pinecone": PineconeWriter,
    "weaviate": WeaviateWriter,
    "sqlite_vec": SqliteWriter,
}


def make_writer(connector: Dict[str, Any], create_if_missing: bool = True) -> VectorWriter:
    if connector["category"] == "file":
        return FileWriter(connector, create_if_missing)
    from . import supabase_rest

    if supabase_rest.uses_https(connector):
        return supabase_rest.SupabaseRestWriter(connector, create_if_missing)
    writer_class = _WRITERS.get(connector["provider"])
    if writer_class is None:
        raise ConnectorIOError(f"Connector '{connector['name']}' ({connector['provider']}) cannot be used as a vector target")
    return writer_class(connector, create_if_missing)
