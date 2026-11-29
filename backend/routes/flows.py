"""
State Flow Management Routes
"""
from typing import Optional, List, Any
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from database import get_connection
import json

router = APIRouter()


class FlowCreate(BaseModel):
    flow_name: str
    description: Optional[str] = None
    is_main: bool = False
    states: Optional[Any] = []
    edges: Optional[Any] = []
    variables: Optional[Any] = []


class FlowUpdate(BaseModel):
    flow_name: Optional[str] = None
    description: Optional[str] = None
    is_main: Optional[bool] = None
    states: Optional[Any] = None
    edges: Optional[Any] = None
    variables: Optional[Any] = None


@router.get("")
async def get_flows():
    """Get all flows"""
    conn = await get_connection()
    try:
        rows = await conn.fetch("""
            SELECT id, flow_name, description, is_main, states, edges, variables, created_at, updated_at
            FROM flw_state_machine
            ORDER BY is_main DESC, flow_name
        """)
        
        flows = []
        for row in rows:
            flow = dict(row)
            # Parse JSON fields
            for field in ['states', 'edges', 'variables']:
                if flow[field] and isinstance(flow[field], str):
                    try:
                        flow[field] = json.loads(flow[field])
                    except:
                        flow[field] = []
            flows.append(flow)
        
        return {"flows": flows}
    except Exception as e:
        print(f"Error fetching flows: {e}")
        return {"flows": []}
    finally:
        await conn.close()


@router.get("/{flow_id}")
async def get_flow(flow_id: int):
    """Get a single flow by ID"""
    conn = await get_connection()
    try:
        row = await conn.fetchrow("""
            SELECT id, flow_name, description, is_main, states, edges, variables, created_at, updated_at
            FROM flw_state_machine
            WHERE id = $1
        """, flow_id)
        
        if not row:
            raise HTTPException(status_code=404, detail="Flow not found")
        
        flow = dict(row)
        # Parse JSON fields
        for field in ['states', 'edges', 'variables']:
            if flow[field] and isinstance(flow[field], str):
                try:
                    flow[field] = json.loads(flow[field])
                except:
                    flow[field] = []
        
        return flow
    finally:
        await conn.close()


@router.post("")
async def create_flow(flow: FlowCreate):
    """Create a new flow"""
    conn = await get_connection()
    try:
        result = await conn.fetchrow("""
            INSERT INTO flw_state_machine (flow_name, description, is_main, states, edges, variables)
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING id
        """,
            flow.flow_name,
            flow.description,
            flow.is_main,
            json.dumps(flow.states) if flow.states else '[]',
            json.dumps(flow.edges) if flow.edges else '[]',
            json.dumps(flow.variables) if flow.variables else '[]'
        )
        return {"id": result["id"], "flow_name": flow.flow_name}
    finally:
        await conn.close()


@router.put("/{flow_id}")
async def update_flow(flow_id: int, flow: FlowUpdate):
    """Update a flow"""
    conn = await get_connection()
    try:
        updates = []
        params = []
        param_idx = 1
        
        if flow.flow_name is not None:
            updates.append(f"flow_name = ${param_idx}")
            params.append(flow.flow_name)
            param_idx += 1
        
        if flow.description is not None:
            updates.append(f"description = ${param_idx}")
            params.append(flow.description)
            param_idx += 1
        
        if flow.is_main is not None:
            updates.append(f"is_main = ${param_idx}")
            params.append(flow.is_main)
            param_idx += 1
        
        if flow.states is not None:
            updates.append(f"states = ${param_idx}")
            params.append(json.dumps(flow.states))
            param_idx += 1
        
        if flow.edges is not None:
            updates.append(f"edges = ${param_idx}")
            params.append(json.dumps(flow.edges))
            param_idx += 1
        
        if flow.variables is not None:
            updates.append(f"variables = ${param_idx}")
            params.append(json.dumps(flow.variables))
            param_idx += 1
        
        if not updates:
            return {"updated": False}
        
        updates.append("updated_at = CURRENT_TIMESTAMP")
        params.append(flow_id)
        
        query = f"""
            UPDATE flw_state_machine
            SET {', '.join(updates)}
            WHERE id = ${param_idx}
            RETURNING id
        """
        
        result = await conn.fetchrow(query, *params)
        if not result:
            raise HTTPException(status_code=404, detail="Flow not found")
        
        return {"updated": True, "id": result["id"]}
    finally:
        await conn.close()


@router.delete("/{flow_id}")
async def delete_flow(flow_id: int):
    """Delete a flow"""
    conn = await get_connection()
    try:
        result = await conn.fetchrow(
            "DELETE FROM flw_state_machine WHERE id = $1 RETURNING id",
            flow_id
        )
        if not result:
            raise HTTPException(status_code=404, detail="Flow not found")
        return {"deleted": True}
    finally:
        await conn.close()
