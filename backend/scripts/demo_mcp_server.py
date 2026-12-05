from mcp.server.mcpserver import MCPServer

mcp = MCPServer("LoadAI Demo MCP Server")

@mcp.tool()
def search_articles(topic: str = "vector search") -> list[dict]:
    """Search knowledge-base articles by topic."""
    return [
        {"id": "art-1", "title": f"Intro to {topic}", "text": f"{topic} enables fast semantic retrieval over dense embeddings."},
        {"id": "art-2", "title": f"Scaling {topic}", "text": f"Use HNSW or IVFFlat indexes in pgvector for low-latency {topic}."},
    ]

@mcp.resource("docs://release-notes")
def release_notes() -> str:
    return "LoadAI v1.0 supports MCP Connectors, MCP Source ingestion, and local SentenceTransformer embeddings."

if __name__ == "__main__":
    mcp.run()