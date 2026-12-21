import { ComponentConfig } from '../types';

export const MCPSourceConfig: ComponentConfig = {
  type: 'mcp-source',
  category: 'integrations',
  name: 'MCP Source',
  description: 'Pull structured records or documents from an external Model Context Protocol (MCP) server',
  icon: '🔌',
  tabs: [
    { id: 'basic', label: 'Connection' },
    { id: 'query', label: 'Tool / Resource' },
  ],
  fields: [
    { name: 'connector_id', label: 'Saved MCP Connector (optional)', type: 'connector', connectorCategories: ['integrations'], required: false, tab: 'basic' },
    {
      name: 'transport',
      label: 'Transport (if not using saved connector)',
      type: 'select',
      default: 'streamable_http',
      options: ['streamable_http', 'sse', 'stdio'],
      tab: 'basic',
    },
    { name: 'server_url', label: 'MCP Server URL', type: 'text', placeholder: 'http://localhost:3001/mcp', tab: 'basic' },
    { name: 'headers_json', label: 'HTTP Headers (JSON)', type: 'json', placeholder: '{"Authorization": "Bearer ..."}', tab: 'basic' },
    { name: 'command', label: 'Stdio Command', type: 'text', placeholder: 'npx', tab: 'basic' },
    { name: 'args', label: 'Command Arguments', type: 'text', placeholder: '-y @modelcontextprotocol/server-filesystem C:\\data', tab: 'basic' },
    { name: 'env_json', label: 'Environment Variables (JSON)', type: 'json', placeholder: '{"API_KEY": "..."}', tab: 'basic' },
    {
      name: 'operation',
      label: 'Operation',
      type: 'select',
      default: 'tool',
      options: ['tool', 'resource'],
      tab: 'query',
    },
    { name: 'tool_name', label: 'MCP Tool Name', type: 'text', placeholder: 'search_issues', tab: 'query' },
    { name: 'tool_args_json', label: 'Tool Arguments (JSON)', type: 'json', placeholder: '{"query": "status:open", "limit": 50}', tab: 'query' },
    { name: 'resource_uri', label: 'MCP Resource URI', type: 'text', placeholder: 'file:///docs/guide.md', tab: 'query' },
    { name: 'records_path', label: 'JSON Records Path (optional)', type: 'text', placeholder: 'data.items', tab: 'query' },
    { name: 'max_records', label: 'Max Records (0 = all)', type: 'number', default: 0, placeholder: '0', tab: 'query' },
  ],
};
