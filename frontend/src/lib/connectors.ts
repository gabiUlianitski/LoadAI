/**
 * Connectors hub: shared types, provider catalog and API helpers
 * (backend: /api/connectors, see backend/routes/connectors.py).
 */
import { API_BASE_URL } from '../config';
import type { PgDiscoverResult } from './pgConnection';

/**
 * db = vector DB, file = vector file storage, rdb = relational DB, storage = local file storage.
 * model = legacy AI model connectors (embedding models now live in the registry, see lib/models.ts).
 */
export type ConnectorCategory = 'db' | 'model' | 'file' | 'rdb' | 'storage' | 'integrations' | 'llm' | 'scrape';
export type ConnectorStatus = 'connected' | 'untested' | 'error';

export interface Connector {
  id: string;
  name: string;
  category: ConnectorCategory;
  provider: string;
  provider_label: string;
  config: Record<string, any>;
  /** Masked values ("****abcd"); send them back unchanged to keep the stored secret */
  credentials: Record<string, string>;
  has_credentials: boolean;
  detected_dimensions: number | null;
  dimensions: number | null;
  status: ConnectorStatus;
  status_message: string | null;
  last_tested_at: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface ConnectorTestResult {
  status: ConnectorStatus;
  message: string;
  dimensions: number | null;
  details: Record<string, any>;
  connector: Connector;
}

export interface ProviderInfo {
  id: string;
  label: string;
  color: string;
}

export const CONNECTOR_CATEGORIES: ConnectorCategory[] = ['db', 'model', 'file', 'rdb', 'storage', 'integrations', 'llm', 'scrape'];

export const PROVIDERS: Record<ConnectorCategory, ProviderInfo[]> = {
  db: [
    { id: 'pgvector', label: 'PostgreSQL / Supabase (TCP & HTTPS)', color: '#336791' },
    { id: 'oracle', label: 'Oracle', color: '#f80000' },
    { id: 'mssql', label: 'Microsoft SQL Server', color: '#cc2927' },
    { id: 'mysql', label: 'MySQL', color: '#00758f' },
    { id: 'mariadb', label: 'MariaDB', color: '#003545' },
    { id: 'sqlite', label: 'SQLite', color: '#0f80cc' },
    { id: 'qdrant', label: 'Qdrant', color: '#dc244c' },
    { id: 'pinecone', label: 'Pinecone', color: '#1c1c3a' },
    { id: 'weaviate', label: 'Weaviate', color: '#00a142' },
    { id: 'sqlite_vec', label: 'SQLite-vec', color: '#0f80cc' },
  ],
  model: [
    { id: 'huggingface', label: 'Hugging Face', color: '#e8a400' },
    { id: 'openai', label: 'OpenAI', color: '#10a37f' },
    { id: 'cohere', label: 'Cohere', color: '#39594d' },
    { id: 'voyage', label: 'Voyage AI', color: '#6d28d9' },
    { id: 'custom_model', label: 'Custom / Legacy Model', color: '#64748b' },
  ],
  file: [
    { id: 'json_jsonl', label: 'JSON / JSONL', color: '#d97706' },
    { id: 'csv', label: 'CSV', color: '#16a34a' },
    { id: 'npy', label: 'NumPy (.npy)', color: '#4d77cf' },
    { id: 's3', label: 'AWS S3 Bucket', color: '#ff9900' },
  ],
  rdb: [
    { id: 'postgresql', label: 'PostgreSQL', color: '#336791' },
    { id: 'mssql', label: 'Microsoft SQL Server', color: '#cc2927' },
    { id: 'oracle', label: 'Oracle', color: '#f80000' },
    { id: 'mysql', label: 'MySQL', color: '#00758f' },
    { id: 'mariadb', label: 'MariaDB', color: '#003545' },
    { id: 'sqlite', label: 'SQLite', color: '#0f80cc' },
  ],
  storage: [{ id: 'local_files', label: 'Local files', color: '#0d9488' }],
  integrations: [
    { id: 'slack', label: 'Slack', color: '#4A154B' },
    { id: 'airtable', label: 'Airtable', color: '#18BFFF' },
    { id: 'google_sheets', label: 'Google Sheets', color: '#0F9D58' },
    { id: 'gmail', label: 'Gmail', color: '#EA4335' },
    { id: 'mcp_server', label: 'MCP Server (HTTP / SSE / Stdio)', color: '#6366f1' },
  ],
  llm: [
    { id: 'openai_llm', label: 'OpenAI (GPT)', color: '#10a37f' },
    { id: 'anthropic_llm', label: 'Anthropic (Claude)', color: '#d97706' },
    { id: 'gemini_llm', label: 'Google (Gemini)', color: '#2563eb' },
  ],
  scrape: [
    { id: 'firecrawl', label: 'Firecrawl', color: '#ea580c' },
    { id: 'searchapi', label: 'SearchAPI', color: '#0284c7' },
  ],
};

export function providerInfo(provider: string): ProviderInfo {
  for (const list of Object.values(PROVIDERS)) {
    const found = list.find((p) => p.id === provider);
    if (found) return found;
  }
  return { id: provider, label: provider, color: '#64748b' };
}

/** One-line description of where a connector points (URI, model, file). */
export function connectorTarget(connector: Connector): string {
  const c = connector.config || {};
  if (connector.category === 'model') return c.model_id || '';
  if (connector.category === 'file') return c.file_path || '';
  if (connector.category === 'storage') {
    const sep = /[\\/]$/.test(c.directory || '') ? '' : String(c.directory || '').includes('/') ? '/' : '\\';
    return `${c.directory || ''}${sep}${c.file_pattern || '*'}`;
  }
  if (connector.category === 'integrations') {
    if (connector.provider === 'slack') return c.default_channel || (c.auth_type === 'webhook' ? 'Incoming Webhook' : 'Slack Bot Token');
    if (connector.provider === 'airtable') return [c.base_id, c.table_name].filter(Boolean).join(' / ') || 'Airtable PAT';
    if (connector.provider === 'google_sheets') return [c.spreadsheet_id, c.sheet_name].filter(Boolean).join(' / ') || 'Google Sheets';
    if (connector.provider === 'gmail') return c.email || c.default_query || 'Gmail';
    return c.server_url || c.command || '';
  }
  if (connector.category === 'rdb') {
    if (c.file_path) return c.file_path;
    const server = [c.host, c.port].filter(Boolean).join(':');
    return [server, c.database].filter(Boolean).join(' / ');
  }
  const where = c.project_url || c.connection_uri || [c.host, c.port].filter(Boolean).join(':');
  return c.database && !c.project_url && !c.connection_uri ? [where, c.database].filter(Boolean).join(' / ') : where;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}/api/connectors${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...init,
  });
  if (!response.ok) {
    let detail = `${response.status} ${response.statusText}`;
    try {
      const body = await response.json();
      if (body?.detail) detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail);
    } catch {
      /* non-JSON error body */
    }
    throw new Error(detail);
  }
  return response.json();
}

export interface ConnectorPayload {
  name: string;
  category?: ConnectorCategory;
  provider: string;
  config: Record<string, any>;
  credentials: Record<string, string>;
}

export const connectorsApi = {
  list: (categories?: ConnectorCategory[]) =>
    request<Connector[]>(categories?.length ? `?category=${categories.join(',')}` : ''),
  create: (payload: ConnectorPayload) => request<Connector>('', { method: 'POST', body: JSON.stringify(payload) }),
  update: (id: string, payload: ConnectorPayload) =>
    request<Connector>(`/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) }),
  duplicate: (id: string) => request<Connector>(`/${encodeURIComponent(id)}/duplicate`, { method: 'POST' }),
  remove: (id: string) => request<{ message: string }>(`/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  test: (id: string) => request<ConnectorTestResult>(`/${encodeURIComponent(id)}/test`, { method: 'POST' }),
  /** List tables / vector columns of a PostgreSQL database from the (unsaved) form values */
  discover: (payload: DiscoverPayload) =>
    request<PgDiscoverResult>('/discover', { method: 'POST', body: JSON.stringify(payload) }),
  listAirtableTables: (id: string) =>
    request<{ base_id: string; default_table: string; tables: { id: string; name: string; fields: string[] }[] }>(
      `/${encodeURIComponent(id)}/airtable/tables`
    ),
  startGoogleOAuth: (provider: string, connectorId?: string, name?: string, clientId?: string, clientSecret?: string) =>
    request<{ auth_url: string }>('/google/oauth/start', {
      method: 'POST',
      body: JSON.stringify({ provider, connector_id: connectorId || '', name: name || '', client_id: clientId || '', client_secret: clientSecret || '' }),
    }),
  listGoogleSheetsTabs: (id: string, spreadsheetId?: string) =>
    request<{ spreadsheet_id: string; title: string; default_sheet: string; sheets: { id: string; name: string; fields: string[] }[] }>(
      `/${encodeURIComponent(id)}/google-sheets/sheets${spreadsheetId ? `?spreadsheet_id=${encodeURIComponent(spreadsheetId)}` : ''}`
    ),
  checkPorts: (provider: string) =>
    request<{ provider: string; results: Array<{ key: string; protocol: string; host: string; port: number; open: boolean; latency_ms: number | null; message: string }> }>('/port-check', { method: 'POST', body: JSON.stringify({ provider }) }),
};

export interface DiscoverPayload {
  provider: string;
  /** Existing connector: masked / omitted secrets fall back to the stored ones */
  connector_id?: string;
  config: Record<string, any>;
  credentials?: Record<string, string>;
}
