"""
In-memory registry of lazy vector streams passed between workflow nodes.

A Vector Source node registers a stream (connector + batch size); a projector
node registers a derived stream with an extra projection step; a Vector Target
node consumes it batch by batch. Vectors only exist in RAM while a batch is in
flight - nothing is persisted. Streams live in this process only (they do not
survive a backend restart) and expire after STREAM_TTL_SECONDS.
"""
import time
import uuid
from contextlib import aclosing
from dataclasses import dataclass, field, replace
from typing import Any, AsyncIterator, Dict, List, Optional, Tuple

from .engine import VectorProjectionEngine
from .io import VectorBatch, iter_batches

STREAM_TTL_SECONDS = 2 * 60 * 60
MAX_STREAMS = 100


@dataclass
class VectorStream:
    source: Dict[str, Any]
    batch_size: int
    dimensions: int
    limit: Optional[int] = None
    projections: List[Tuple[VectorProjectionEngine, bool]] = field(default_factory=list)
    lineage: List[str] = field(default_factory=list)
    id: str = field(default_factory=lambda: f"vs_{uuid.uuid4().hex[:12]}")
    created_at: float = field(default_factory=time.time)

    async def batches(self) -> AsyncIterator[VectorBatch]:
        async with aclosing(iter_batches(self.source, self.batch_size, self.limit)) as raw:
            async for batch in raw:
                vectors = batch.vectors
                for engine, normalize in self.projections:
                    vectors = engine.project(vectors, normalize=normalize)
                yield VectorBatch(batch.ids, vectors, batch.payloads)

    async def peek(self, n: int) -> Optional[VectorBatch]:
        sample = replace(self, batch_size=n, limit=n)
        async with aclosing(sample.batches()) as batches:
            async for batch in batches:
                return batch
        return None

    def with_projection(self, engine: VectorProjectionEngine, normalize: bool, label: str) -> "VectorStream":
        return VectorStream(
            source=self.source,
            batch_size=self.batch_size,
            dimensions=engine.target_dim,
            limit=self.limit,
            projections=[*self.projections, (engine, normalize)],
            lineage=[*self.lineage, label],
        )


_streams: Dict[str, VectorStream] = {}


def _evict() -> None:
    now = time.time()
    for stream_id in [k for k, s in _streams.items() if now - s.created_at > STREAM_TTL_SECONDS]:
        del _streams[stream_id]
    while len(_streams) >= MAX_STREAMS:
        del _streams[min(_streams, key=lambda k: _streams[k].created_at)]


def register_stream(stream: VectorStream) -> VectorStream:
    _evict()
    _streams[stream.id] = stream
    return stream


def get_stream(stream_id: Optional[str]) -> Optional[VectorStream]:
    return _streams.get(stream_id) if stream_id else None


def resolve_stream_id(inputs: Dict[str, Any]) -> Optional[str]:
    """Find `stream_id` in the previous node's output (top level or under `data`)."""
    if not isinstance(inputs, dict):
        return None
    if isinstance(inputs.get("stream_id"), str):
        return inputs["stream_id"]
    for value in inputs.values():
        if isinstance(value, dict) and isinstance(value.get("stream_id"), str):
            return value["stream_id"]
    return None
