"""Which project the running code works for, and what every project may read.

Workflow steps do not receive a ProjectContext, so the code that runs them opens a `tenant_scope`.
Loading a connector or model without a scope is an error, never a search through all customers.
"""
from __future__ import annotations

import uuid
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any, Iterator, Optional, Tuple

# The workspace that owns everything shipped with LoadAI.
DEFAULT_ID = uuid.UUID("00000000-0000-0000-0000-000000000001")

_current: ContextVar[Optional[Tuple[uuid.UUID, uuid.UUID]]] = ContextVar("loadai_tenant", default=None)


@contextmanager
def tenant_scope(org_id: Any, project_id: Any) -> Iterator[None]:
    token = _current.set((uuid.UUID(str(org_id)), uuid.UUID(str(project_id))))
    try:
        yield
    finally:
        _current.reset(token)


def resolve_tenant(org_id: Any = None, project_id: Any = None) -> Tuple[uuid.UUID, uuid.UUID]:
    """The given project, or the one of the current scope."""
    if org_id and project_id:
        return uuid.UUID(str(org_id)), uuid.UUID(str(project_id))
    current = _current.get()
    if current is None:
        raise RuntimeError("No project is selected for this operation")
    return current


# SQL conditions with $1 = org_id and $2 = project_id. Shipped rows are readable by all, editable only by their owner.
OWN = "(org_id = $1 AND project_id = $2)"
STANDARD_MODEL_IDS = (
    "em_all_minilm_l6_v2", "em_all_mpnet_base_v2", "em_bge_small_en_v1_5",
    "em_bge_large_en_v1_5", "em_text_embedding_3_small", "em_text_embedding_3_large",
)
VISIBLE_MODELS = f"({OWN} OR (org_id = '{DEFAULT_ID}' AND id IN ({', '.join(repr(i) for i in STANDARD_MODEL_IDS)})))"
VISIBLE_APIS = f"({OWN} OR (org_id = '{DEFAULT_ID}' AND file_path NOT IN ('custom', 'webhook')))"
# Templates created by users always get a state_type that starts with "user_".
VISIBLE_TEMPLATES = f"({OWN} OR (org_id = '{DEFAULT_ID}' AND state_type NOT LIKE 'user\\_%'))"
# Prefer the project's own row when a shipped one has the same key.
OWN_FIRST = "(org_id = $1 AND project_id = $2) DESC"
