import { API_BASE_URL } from '../config';
import { confirmDialog, promptDialog, showToast } from '../components/UiDialogProvider';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardActions,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  IconButton,
  InputLabel,
  Link,
  MenuItem,
  Paper,
  Select,
  Snackbar,
  Tab,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import Grid from '@mui/material/Grid';
import {
  Add,
  ContentCopy,
  CheckCircleOutline,
  Delete,
  Dns,
  Edit,
  Visibility,
  VisibilityOff,
  FolderOpen,
  InsertDriveFile,
  NetworkCheck,
  OpenInNew,
  HelpOutline,
  Psychology,
  Refresh,
  Storage,
} from '@mui/icons-material';
import { useLabels } from '../contexts/LabelsContext';
import {
  CONNECTOR_CATEGORIES,
  Connector,
  ConnectorCategory,
  ConnectorPayload,
  ConnectorStatus,
  PROVIDERS,
  connectorTarget,
  connectorsApi,
  providerInfo,
} from '../lib/connectors';
import PgVectorConnectionForm from '../components/connectors/PgVectorConnectionForm';
import {
  PG_DEFAULTS,
  PG_HOSTINGS,
  hydrateFromLegacyUri,
  supabaseMode,
  validatePgConnection,
} from '../lib/pgConnection';

const ACCENT = '#8b5cf6';
/** Embedding models live on their own page (/models); this page only handles data storage. */
const PAGE_CATEGORIES = CONNECTOR_CATEGORIES.filter((category) => category !== 'model');

const CATEGORY_ICON: Record<ConnectorCategory, ReactElement> = {
  db: <Storage fontSize="small" />,
  model: <Psychology fontSize="small" />,
  file: <InsertDriveFile fontSize="small" />,
  rdb: <Dns fontSize="small" />,
  storage: <FolderOpen fontSize="small" />,
  integrations: <Dns fontSize="small" />,
  llm: <Psychology fontSize="small" />,
  scrape: <Dns fontSize="small" />,
};

const STATUS_STYLE: Record<ConnectorStatus, { bg: string; fg: string; dot: string }> = {
  connected: { bg: '#dcfce7', fg: '#166534', dot: '#22c55e' },
  untested: { bg: '#f1f5f9', fg: '#475569', dot: '#94a3b8' },
  error: { bg: '#fee2e2', fg: '#991b1b', dot: '#ef4444' },
};

interface FieldDef {
  key: string;
  labelKey: string;
  placeholder?: string;
  number?: boolean;
  half?: boolean;
  required?: boolean;
  advancedOnly?: boolean;
  helpKey?: string;
  options?: Array<{ value: string; label: string }>;
  defaultValue?: string;
  visibleWhen?: (cfg: Record<string, any>) => boolean;
}

const JSON_PARSER_OPTIONS = [
  { value: 'auto', label: 'Auto (5-Stage Cascading: Strict -> Lenient -> Multi-Object)' },
  { value: 'stdlib', label: 'json (Python stdlib + raw_decode)' },
  { value: 'orjson', label: 'orjson (High-speed RFC-8259)' },
  { value: 'json5', label: 'json5 / pyjson5 (Comments & trailing commas)' },
  { value: 'ijson', label: 'ijson (Streaming large JSON files)' },
  { value: 'jsonata', label: 'JSONata (Query & projection expression)' },
];

const HEADER_OPTIONS = [
  { value: 'true', label: 'Yes (First row contains column names)' },
  { value: 'false', label: 'No (Generate col_0, col_1, ...)' },
];

const FORMAT_OPTIONS = [
  { value: 'auto', label: 'Auto-detect by file extension' },
  { value: 'json', label: 'JSON (Object / Array / Multi-object)' },
  { value: 'jsonl', label: 'JSONL / NDJSON (Line-delimited)' },
  { value: 'csv', label: 'CSV / Delimited Text' },
  { value: 'pdf', label: 'PDF Document (.pdf)' },
  { value: 'txt', label: 'Plain Text / Markdown (.txt, .md, .log)' },
];

const PDF_MODE_OPTIONS = [
  { value: 'per_page', label: 'Per Page (1 record per page)' },
  { value: 'full_document', label: 'Full Document (1 record per PDF)' },
  { value: 'paragraphs', label: 'Chunked / Paragraphs' },
];

const ENCODING_OPTIONS = [
  { value: 'utf-8-sig', label: 'UTF-8 (Auto-strip BOM)' },
  { value: 'utf-8', label: 'UTF-8 (Strict)' },
  { value: 'utf-16', label: 'UTF-16 (LE / BE)' },
  { value: 'cp1255', label: 'Windows-1255 (Hebrew)' },
  { value: 'latin-1', label: 'ISO-8859-1 / Latin-1' },
];

const DELIMITER_OPTIONS = [
  { value: ',', label: 'Comma (,)' },
  { value: ';', label: 'Semicolon (;)' },
  { value: '\t', label: 'Tab (\t)' },
  { value: '|', label: 'Pipe (|)' },
];

interface ProviderForm {
  config: FieldDef[];
  credentials: FieldDef[];
}

const DIMENSIONS: FieldDef = {
  key: 'dimensions',
  labelKey: 'connectors.field.dimensions',
  placeholder: '384',
  number: true,
  half: true,
  helpKey: 'connectors.dimensions_hint',
};
const API_KEY: FieldDef = { key: 'api_key', labelKey: 'connectors.field.api_key' };
const RECORD_FILE_FIELDS = (placeholder: string): FieldDef[] => [
  { key: 'file_path', labelKey: 'connectors.field.file_path', placeholder, required: true, helpKey: 'connectors.file_hint' },
  { key: 'encoding', labelKey: 'Encoding', options: ENCODING_OPTIONS, defaultValue: 'utf-8-sig', half: true },
  { key: 'vector_field', labelKey: 'connectors.field.vector_field', placeholder: 'vector', half: true },
  { key: 'id_field', labelKey: 'connectors.field.id_field', placeholder: 'id', half: true },
  DIMENSIONS,
];

const PASSWORD: FieldDef = { key: 'password', labelKey: 'connectors.field.password' };

const SSL_MODE_OPTIONS = [
  { value: 'prefer', label: 'Prefer (Default)' },
  { value: 'require', label: 'Require SSL' },
  { value: 'disable', label: 'Disable SSL' },
];

const PROVIDER_FORMS: Record<string, ProviderForm> = {
  postgresql: {
    config: [
      { key: 'host', labelKey: 'connectors.field.host', placeholder: 'localhost', defaultValue: 'localhost', required: true, half: true },
      { key: 'port', labelKey: 'connectors.field.port', placeholder: '5432', defaultValue: '5432', number: true, required: true, half: true },
      { key: 'username', labelKey: 'connectors.field.username', placeholder: 'postgres', required: true, half: true },
      { key: 'sslmode', labelKey: 'SSL Mode', options: SSL_MODE_OPTIONS, defaultValue: 'prefer', half: true },
      { key: 'database', labelKey: 'connectors.field.database', placeholder: 'postgres', defaultValue: 'postgres', required: true, half: true },
      { key: 'schema', labelKey: 'connectors.field.schema', placeholder: 'public', defaultValue: 'public', half: true },
    ],
    credentials: [{ ...PASSWORD, required: true }],
  },
  mysql: {
    config: [
      { key: 'host', labelKey: 'connectors.field.host', placeholder: 'localhost', defaultValue: 'localhost', required: true, half: true },
      { key: 'port', labelKey: 'connectors.field.port', placeholder: '3306', defaultValue: '3306', number: true, required: true, half: true },
      { key: 'username', labelKey: 'connectors.field.username', placeholder: 'root', required: true, half: true },
      { key: 'charset', labelKey: 'Charset', placeholder: 'utf8mb4', defaultValue: 'utf8mb4', half: true },
      { key: 'sslmode', labelKey: 'SSL Mode', options: SSL_MODE_OPTIONS, defaultValue: 'prefer', half: true },
      { key: 'database', labelKey: 'connectors.field.database', placeholder: 'app_db', required: true, half: true },
    ],
    credentials: [PASSWORD],
  },
  mariadb: {
    config: [
      { key: 'host', labelKey: 'connectors.field.host', placeholder: 'localhost', defaultValue: 'localhost', required: true, half: true },
      { key: 'port', labelKey: 'connectors.field.port', placeholder: '3306', defaultValue: '3306', number: true, required: true, half: true },
      { key: 'username', labelKey: 'connectors.field.username', placeholder: 'root', required: true, half: true },
      { key: 'charset', labelKey: 'Charset', placeholder: 'utf8mb4', defaultValue: 'utf8mb4', half: true },
      { key: 'database', labelKey: 'connectors.field.database', placeholder: 'app_db', required: true, half: true },
    ],
    credentials: [PASSWORD],
  },
  oracle: {
    config: [
      { key: 'host', labelKey: 'connectors.field.host', placeholder: 'localhost', defaultValue: 'localhost', required: true, half: true },
      { key: 'port', labelKey: 'connectors.field.port', placeholder: '1521', defaultValue: '1521', number: true, required: true, half: true },
      { key: 'username', labelKey: 'connectors.field.username', placeholder: 'system', required: true, half: true },
      { key: 'database', labelKey: 'connectors.field.service_name', placeholder: 'ORCLPDB1', required: true, half: true },
      { key: 'schema', labelKey: 'connectors.field.schema', placeholder: 'HR', half: true },
    ],
    credentials: [{ ...PASSWORD, required: true }],
  },
  mssql: {
    config: [
      { key: 'host', labelKey: 'connectors.field.host', placeholder: 'localhost', defaultValue: 'localhost', required: true, half: true },
      { key: 'port', labelKey: 'connectors.field.port', placeholder: '1433', defaultValue: '1433', number: true, required: true, half: true },
      { key: 'username', labelKey: 'connectors.field.username', placeholder: 'sa', required: true, half: true },
      { key: 'encrypt', labelKey: 'Connection Encryption', options: [{ value: 'true', label: 'Encrypt (Recommended)' }, { value: 'false', label: 'Unencrypted' }], defaultValue: 'true', half: true },
      { key: 'database', labelKey: 'connectors.field.database', placeholder: 'master', required: true, half: true },
      { key: 'schema', labelKey: 'connectors.field.schema', placeholder: 'dbo', defaultValue: 'dbo', half: true },
    ],
    credentials: [{ ...PASSWORD, required: true }],
  },
  sqlite: {
    config: [
      { key: 'file_path', labelKey: 'connectors.field.db_path', placeholder: 'C:\\data\\app.db', required: true },
      { key: 'journal_mode', labelKey: 'Journal Mode', options: [{ value: 'WAL', label: 'WAL (Write-Ahead Logging)' }, { value: 'DELETE', label: 'DELETE (Default)' }], defaultValue: 'WAL', half: true },
    ],
    credentials: [],
  },
  openai_llm: {
    config: [{ key: 'default_model', labelKey: 'Default Model', options: [{ value: 'gpt-4o-mini', label: 'gpt-4o-mini' }, { value: 'gpt-4o', label: 'gpt-4o' }, { value: 'gpt-4.1-mini', label: 'gpt-4.1-mini' }, { value: 'gpt-4.1', label: 'gpt-4.1' }, { value: 'gpt-5-mini', label: 'gpt-5-mini' }], defaultValue: 'gpt-4o-mini' }],
    credentials: [{ ...API_KEY, required: true }],
  },
  anthropic_llm: {
    config: [{ key: 'default_model', labelKey: 'Default Model', options: [{ value: 'claude-sonnet-4-5', label: 'claude-sonnet-4-5' }, { value: 'claude-haiku-4-5', label: 'claude-haiku-4-5' }, { value: 'claude-opus-4-5', label: 'claude-opus-4-5' }], defaultValue: 'claude-sonnet-4-5' }],
    credentials: [{ ...API_KEY, required: true }],
  },
  gemini_llm: {
    config: [{ key: 'default_model', labelKey: 'Default Model', options: [{ value: 'gemini-2.5-flash', label: 'gemini-2.5-flash' }, { value: 'gemini-2.5-pro', label: 'gemini-2.5-pro' }], defaultValue: 'gemini-2.5-flash' }],
    credentials: [{ ...API_KEY, required: true }],
  },
  local_files: {
    config: [
      { key: 'directory', labelKey: 'connectors.field.directory', placeholder: 'C:\\data\\incoming', required: true },
      { key: 'file_format', labelKey: 'File Format', options: FORMAT_OPTIONS, defaultValue: 'auto', half: true },
      {
        key: 'encoding',
        labelKey: 'Encoding',
        options: ENCODING_OPTIONS,
        defaultValue: 'utf-8-sig',
        half: true,
        visibleWhen: (c) => String(c.file_format || '').toLowerCase() !== 'pdf',
      },
      {
        key: 'pdf_mode',
        labelKey: 'PDF Extraction Mode',
        options: PDF_MODE_OPTIONS,
        defaultValue: 'per_page',
        half: true,
        visibleWhen: (c) => String(c.file_format || '').toLowerCase() === 'pdf',
      },
      {
        key: 'json_parser',
        labelKey: 'JSON Parser Technology',
        options: JSON_PARSER_OPTIONS,
        defaultValue: 'auto',
        half: true,
        visibleWhen: (c) => ['json', 'jsonl'].includes(String(c.file_format || '').toLowerCase()),
      },
      {
        key: 'delimiter',
        labelKey: 'CSV Delimiter',
        options: DELIMITER_OPTIONS,
        defaultValue: ',',
        half: true,
        visibleWhen: (c) => String(c.file_format || '').toLowerCase() === 'csv',
      },
      {
        key: 'has_header',
        labelKey: 'Header Row',
        options: HEADER_OPTIONS,
        defaultValue: 'true',
        half: true,
        visibleWhen: (c) => String(c.file_format || '').toLowerCase() === 'csv',
      },
    ],
    credentials: [],
  },
  // Rendered by PgVectorConnectionForm; this list defines which keys are saved / required.
  // `connection_uri` is only kept for connectors saved before the URI was split into host / port / ...
  pgvector: {
    config: [
      { key: 'hosting', labelKey: 'connectors.field.hosting' },
      { key: 'connection_mode', labelKey: 'connectors.pg.conn_https' },
      { key: 'project_url', labelKey: 'connectors.field.project_url' },
      { key: 'connection_uri', labelKey: 'connectors.field.connection_uri' },
      { key: 'host', labelKey: 'connectors.field.host', required: true },
      { key: 'port', labelKey: 'connectors.field.port', number: true },
      { key: 'database', labelKey: 'connectors.field.database' },
      { key: 'username', labelKey: 'connectors.field.username' },
      { key: 'collection', labelKey: 'connectors.field.table' },
      { key: 'vector_column', labelKey: 'connectors.field.vector_column' },
      { key: 'id_column', labelKey: 'connectors.field.id_column' },
      DIMENSIONS,
    ],
    credentials: [
      { key: 'password', labelKey: 'connectors.field.password' },
      { key: 'api_key', labelKey: 'connectors.field.service_key' },
    ],
  },
  qdrant: {
    config: [
      { key: 'connection_uri', labelKey: 'connectors.field.connection_uri', placeholder: 'http://localhost:6333', required: true },
    ],
    credentials: [API_KEY],
  },
  pinecone: {
    config: [
      {
        key: 'connection_uri',
        labelKey: 'connectors.field.index_host',
        placeholder: 'https://my-index-abc123.svc.pinecone.io',
        required: true,
      },
      { key: 'namespace', labelKey: 'connectors.field.namespace', half: true },
      DIMENSIONS,
    ],
    credentials: [API_KEY],
  },
  weaviate: {
    config: [
      { key: 'connection_uri', labelKey: 'connectors.field.connection_uri', placeholder: 'http://localhost:8080', required: true },
    ],
    credentials: [API_KEY],
  },
  sqlite_vec: {
    config: [
      { key: 'file_path', labelKey: 'connectors.field.db_path', placeholder: 'C:\\data\\vectors.db', required: true },
    ],
    credentials: [],
  },
  json_jsonl: { config: RECORD_FILE_FIELDS('C:\\data\\vectors.jsonl'), credentials: [] },
  csv: { config: RECORD_FILE_FIELDS('C:\\data\\vectors.csv'), credentials: [] },
  pdf: {
    config: [
      { key: 'file_path', labelKey: 'connectors.field.file_path', placeholder: 'C:\\data\\document.pdf', required: true },
    ],
    credentials: [],
  },
  firecrawl: {
    config: [
      {
        key: 'scrape_type',
        labelKey: 'Engine Type',
        options: [
          { value: 'api', label: 'API (Firecrawl Cloud API)' },
          { value: 'local', label: 'Local (Built-in Local Scraper)' },
          { value: 'free', label: 'Free (Zero-Cost Local / Fallback)' },
        ],
        defaultValue: 'api',
        required: true,
        half: true,
      },
      {
        key: 'base_url',
        labelKey: 'Main / Base URL',
        placeholder: 'https://yad2.co.il',
        half: true,
      },
    ],
    credentials: [
      { ...API_KEY, required: true, visibleWhen: (c) => String(c.scrape_type || 'api').toLowerCase() === 'api' },
    ],
  },
  searchapi: {
    config: [
      {
        key: 'provider',
        labelKey: 'Search Provider',
        options: [
          { value: 'SearchAPI.io', label: 'SearchAPI.io (Google)' },
          { value: 'Serper.dev', label: 'Serper.dev (Google)' },
          { value: 'Tavily', label: 'Tavily (AI Search)' },
          { value: 'DuckDuckGo (Free Fallback)', label: 'DuckDuckGo (Free)' },
        ],
        defaultValue: 'SearchAPI.io',
        required: true,
      },
    ],
    credentials: [
      {
        ...API_KEY,
        required: true,
        visibleWhen: (c) => !String(c.provider || 'SearchAPI.io').toLowerCase().includes('duckduckgo'),
      },
    ],
  },
  slack: {
    config: [
      { key: 'auth_type', labelKey: 'Connection Method', options: [{ value: 'bot_token', label: 'Bot Token (xoxb-...)' }, { value: 'webhook', label: 'Incoming Webhook URL' }], defaultValue: 'bot_token', required: true, half: true },
      { key: 'default_channel', labelKey: 'Default Channel (optional)', placeholder: '#general', half: true },
    ],
    credentials: [
      { key: 'bot_token', labelKey: 'Slack Bot Token (xoxb-...)', required: true, visibleWhen: (c) => String(c.auth_type || 'bot_token') === 'bot_token' },
      { key: 'webhook_url', labelKey: 'Slack Incoming Webhook URL', required: true, visibleWhen: (c) => String(c.auth_type || 'bot_token') === 'webhook' },
    ],
  },
  gmail: {
    config: [
      { key: 'email', labelKey: 'Gmail Address', placeholder: 'you@gmail.com', required: true },
      { key: 'smtp_port', labelKey: 'SMTP Port', defaultValue: '465', advancedOnly: true },
      { key: 'imap_port', labelKey: 'IMAP Port', defaultValue: '993', advancedOnly: true },
    ],
    credentials: [
      { key: 'app_password', labelKey: 'Google App Password (16 characters)', placeholder: 'abcd efgh ijkl mnop', required: true },
    ],
  },
  google_sheets: {
    config: [
      { key: 'spreadsheet_id', labelKey: 'Default Spreadsheet ID (optional)', placeholder: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms', half: true },
      { key: 'sheet_name', labelKey: 'Default Worksheet Tab (optional)', placeholder: 'Sheet1', half: true },
    ],
    credentials: [
      { key: 'service_account_json', labelKey: 'Service Account JSON (recommended for read & write)', placeholder: '{"type":"service_account","project_id":"...","private_key":"-----BEGIN PRIVATE KEY-----...","client_email":"...@...iam.gserviceaccount.com"}' },
      { key: 'access_token', labelKey: 'OAuth2 Access Token (optional alternative, ya29...)', half: true },
      { key: 'api_key', labelKey: 'Google API Key (read-only public sheets, AIza...)', half: true },
    ],
  },
  airtable: {
    config: [
      { key: 'base_id', labelKey: 'Default Base ID (optional)', placeholder: 'appXXXXXXXXXXXXXX', half: true },
      { key: 'table_name', labelKey: 'Default Table Name (optional)', placeholder: 'Contacts', half: true },
    ],
    credentials: [
      { key: 'api_key', labelKey: 'Personal Access Token (pat...)', required: true },
    ],
  },
  mcp_server: {
    config: [
      { key: 'transport', labelKey: 'Transport (streamable_http / sse / stdio)', placeholder: 'streamable_http', required: true },
      { key: 'server_url', labelKey: 'MCP Server URL (for HTTP / SSE)', placeholder: 'http://localhost:3001/mcp' },
      { key: 'command', labelKey: 'Stdio Command (for Stdio)', placeholder: 'npx', half: true },
      { key: 'args', labelKey: 'Command Arguments (for Stdio)', placeholder: '-y @modelcontextprotocol/server-filesystem C:\\data', half: true },
    ],
    credentials: [
      { key: 'api_key', labelKey: 'Bearer Token / API Key (optional)' },
    ],
  },
  npy: {
    config: [
      {
        key: 'file_path',
        labelKey: 'connectors.field.file_path',
        placeholder: 'C:\\data\\vectors.npy',
        required: true,
        helpKey: 'connectors.file_hint',
      },
      DIMENSIONS,
    ],
    credentials: [],
  },
  s3: {
    config: [
      { key: 'file_path', labelKey: 'connectors.field.bucket_uri', placeholder: 's3://bucket/path/vectors.jsonl', required: true },
      { key: 'vector_field', labelKey: 'connectors.field.vector_field', placeholder: 'vector', half: true },
      { key: 'id_field', labelKey: 'connectors.field.id_field', placeholder: 'id', half: true },
      { key: 'region', labelKey: 'connectors.field.region', placeholder: 'us-east-1', half: true },
      { key: 'endpoint_url', labelKey: 'connectors.field.endpoint_url', half: true },
      DIMENSIONS,
    ],
    credentials: [
      { key: 'aws_access_key_id', labelKey: 'connectors.field.aws_key' },
      { key: 'aws_secret_access_key', labelKey: 'connectors.field.aws_secret' },
    ],
  },
};

interface FormState {
  name: string;
  category: ConnectorCategory;
  provider: string;
  config: Record<string, string>;
  credentials: Record<string, string>;
}

/** Values pre-filled when a provider is chosen. */
const providerDefaults = (provider: string): Record<string, string> => {
  if (provider === 'pgvector') return { hosting: PG_DEFAULTS.hosting, port: PG_DEFAULTS.port, database: PG_DEFAULTS.database };
  const pf = PROVIDER_FORMS[provider];
  if (!pf) return {};
  return Object.fromEntries(pf.config.filter((f) => f.defaultValue !== undefined).map((f) => [f.key, f.defaultValue!]));
};

const emptyForm = (category: ConnectorCategory): FormState => {
  const provider = (PROVIDERS[category] || PROVIDERS.db)[0].id;
  return { name: '', category, provider, config: providerDefaults(provider), credentials: {} };
};

const stringify = (values: Record<string, any> | undefined): Record<string, string> =>
  Object.fromEntries(Object.entries(values || {}).map(([k, v]) => [k, v == null ? '' : String(v)]));

interface Feedback {
  message: string;
  severity: 'success' | 'error' | 'info' | 'warning';
}

export default function ConnectorsPage() {
  const { t, direction: uiDirection, language } = useLabels();
  const [connectors, setConnectors] = useState<Connector[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<ConnectorCategory>('db');
  const [testingIds, setTestingIds] = useState<Set<string>>(new Set());
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogTab, setDialogTab] = useState<'connection' | 'advanced'>('connection');
  const [editing, setEditing] = useState<Connector | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm('db'));
  const [saving, setSaving] = useState(false);
  const [showCredHelp, setShowCredHelp] = useState(false);
  const [showSecrets, setShowSecrets] = useState<Record<string, boolean>>({});
  const [rdbDatabases, setRdbDatabases] = useState<string[]>([]);
  const [rdbSchemas, setRdbSchemas] = useState<string[]>([]);
  const [rdbDiscovering, setRdbDiscovering] = useState(false);

  const fetchRdbCatalog = async (overrideDb?: string) => {
    setRdbDiscovering(true);
    setFormError(null);
    try {
      const cfg = overrideDb !== undefined ? { ...form.config, database: overrideDb } : form.config;
      const res: any = await connectorsApi.discover({
        provider: form.provider,
        connector_id: editing?.id,
        config: cfg,
        credentials: form.credentials,
      });
      const dbs: string[] = Array.isArray(res?.databases) ? res.databases : [];
      const sch: string[] = Array.isArray(res?.schemas) ? res.schemas : [];
      if (dbs.length) setRdbDatabases(dbs);
      setRdbSchemas(sch);
      if (overrideDb === undefined && dbs.length && !dbs.includes(cfg.database)) {
        patchConfig({ database: dbs[0] });
      }
      if (sch.length && cfg.schema && !sch.includes(cfg.schema)) {
        patchConfig({ schema: sch.includes('public') ? 'public' : sch[0] });
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setRdbDiscovering(false);
    }
  };
  const [portChecking, setPortChecking] = useState(false);
  const [showCustomGoogleApp, setShowCustomGoogleApp] = useState(false);
  const [portResults, setPortResults] = useState<any[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  const fetchConnectors = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setConnectors(await connectorsApi.list());
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchConnectors();
  }, [fetchConnectors]);

  const counts = useMemo(() => {
    const result: Record<ConnectorCategory, number> = { db: 0, model: 0, file: 0, rdb: 0, storage: 0, integrations: 0, llm: 0, scrape: 0 };
    connectors.forEach((c) => {
      result[c.category] = (result[c.category] || 0) + 1;
    });
    return result;
  }, [connectors]);

  const visible = connectors.filter((c) => c.category === tab);
  const providerForm = PROVIDER_FORMS[form.provider] || { config: [], credentials: [] };

  const replaceConnector = (updated: Connector) =>
    setConnectors((prev) => {
      const exists = prev.some((c) => c.id === updated.id);
      return exists ? prev.map((c) => (c.id === updated.id ? updated : c)) : [...prev, updated];
    });

  const runTest = async (connector: Connector) => {
    setTestingIds((prev) => new Set(prev).add(connector.id));
    try {
      const result = await connectorsApi.test(connector.id);
      replaceConnector(result.connector);
      setFeedback({
        message: `${connector.name}: ${result.message}`,
        severity: result.status === 'connected' ? 'success' : 'error',
      });
    } catch (err) {
      setFeedback({ message: `${t('connectors.test_error')}: ${err instanceof Error ? err.message : err}`, severity: 'error' });
    } finally {
      setTestingIds((prev) => {
        const next = new Set(prev);
        next.delete(connector.id);
        return next;
      });
    }
  };

  const openCreate = () => {
    setEditing(null);
    setForm(emptyForm(tab));
    setFormError(null);
    setPortResults([]); setShowCustomGoogleApp(false); setShowSecrets({}); setRdbDatabases([]); setRdbSchemas([]); setDialogTab('connection'); setDialogOpen(true);
  };

  const openEdit = (connector: Connector) => {
    setEditing(connector);
    let config = stringify(connector.config);
    if (connector.provider === 'pgvector') {
      config = { ...providerDefaults('pgvector'), ...hydrateFromLegacyUri(config) };
      // connectors saved before the HTTPS option existed keep working over TCP
      if (config.hosting === 'supabase' && !config.connection_mode) config.connection_mode = supabaseMode(config) ?? 'tcp';
    }
    setForm({
      name: connector.name,
      category: connector.category,
      provider: connector.provider,
      config,
      credentials: stringify(connector.credentials),
    });
    setFormError(null);
    setPortResults([]); setShowCustomGoogleApp(false); setShowSecrets({}); setRdbDatabases([]); setRdbSchemas([]); setDialogTab('connection'); setDialogOpen(true);
    if (connector.category === 'rdb' && connector.provider !== 'sqlite') {
      setTimeout(() => {
        connectorsApi.discover({
          provider: connector.provider,
          connector_id: connector.id,
          config,
          credentials: stringify(connector.credentials),
        }).then((res: any) => {
          if (Array.isArray(res?.databases)) setRdbDatabases(res.databases);
          if (Array.isArray(res?.schemas)) setRdbSchemas(res.schemas);
        }).catch(() => {});
      }, 0);
    }
  };

  const handleDuplicate = async (connector: Connector) => {
    try {
      const copy = await connectorsApi.duplicate(connector.id);
      replaceConnector(copy);
      setFeedback({ message: t('connectors.duplicated').replace('{name}', copy.name), severity: 'success' });
    } catch (err) {
      setFeedback({ message: err instanceof Error ? err.message : String(err), severity: 'error' });
    }
  };

  const handleDelete = async (connector: Connector) => {
    if (!await confirmDialog(t('connectors.confirm_delete').replace('{name}', connector.name))) return;
    try {
      await connectorsApi.remove(connector.id);
      setConnectors((prev) => prev.filter((c) => c.id !== connector.id));
      setFeedback({ message: t('connectors.deleted'), severity: 'success' });
    } catch (err) {
      setFeedback({ message: err instanceof Error ? err.message : String(err), severity: 'error' });
    }
  };

  const buildPayload = (): ConnectorPayload => {
    const advKeys = ['fetch_size', 'bulk_batch_size', 'pool_size', 'query_timeout_sec', 'commit_mode', 'read_only', 'batch_size', 'concurrency', 'max_retries', 'timeout_sec', 'max_records_cap', 'typecast'];
    const advConfig = Object.fromEntries(advKeys.filter((k) => form.config[k] !== undefined && form.config[k] !== '').map((k) => [k, form.config[k]]));
    const fromForm = { ...advConfig, ...Object.fromEntries(providerForm.config.map((f) => [f.key, form.config[f.key] ?? f.defaultValue ?? ''])) };
    const keepExtras = editing && editing.provider === form.provider;
    const config = keepExtras ? { ...stringify(editing.config), ...fromForm } : fromForm;
    const httpsMode = form.provider === 'pgvector' && supabaseMode(form.config) === 'https';
    const credentials = Object.fromEntries(
      providerForm.credentials.map((f) => [
        f.key,
        // the HTTPS API key only belongs to Supabase HTTPS connectors: never keep a stray one
        form.provider === 'pgvector' && f.key === 'api_key' && !httpsMode ? '' : form.credentials[f.key] ?? '',
      ]),
    );
    return { name: form.name.trim(), category: form.category, provider: form.provider, config, credentials };
  };

  const handleSave = async (andTest: boolean) => {
    if (!form.name.trim()) {
      setFormError(t('connectors.name_required'));
      return;
    }
    // Supabase over the HTTPS API needs a project URL (and key) instead of a PostgreSQL host
    const httpsMode = form.provider === 'pgvector' && supabaseMode(form.config) === 'https';
    const isRequired = (f: FieldDef) => (httpsMode ? f.key === 'project_url' : f.required);
    const missing = providerForm.config.find((f) => isRequired(f) && !String(form.config[f.key] ?? f.defaultValue ?? '').trim());
    if (missing) {
      setFormError(`${t(missing.labelKey)} *`);
      return;
    }
    if (httpsMode && !form.credentials.api_key) {
      setFormError(t('connectors.pg.err.api_key'));
      return;
    }
    if (form.provider === 'pgvector') {
      const { errors } = validatePgConnection(form.config);
      if (errors.length) {
        setFormError(t(errors[0]));
        return;
      }
    }
    setSaving(true);
    setFormError(null);
    try {
      const payload = buildPayload();
      const saved = editing
        ? await connectorsApi.update(editing.id, payload)
        : await connectorsApi.create(payload);
      replaceConnector(saved);
      setTab(saved.category);
      setDialogOpen(false);
      setFeedback({ message: t('connectors.saved'), severity: 'success' });
      if (andTest) await runTest(saved);
    } catch (err) {
      setFormError(`${t('connectors.save_error')}: ${err instanceof Error ? err.message : err}`);
    } finally {
      setSaving(false);
    }
  };

  const setConfigValue = (key: string, value: string) =>
    setForm((prev) => ({ ...prev, config: { ...prev.config, [key]: value } }));

  const setCredentialValue = (key: string, value: string) =>
    setForm((prev) => ({ ...prev, credentials: { ...prev.credentials, [key]: value } }));

  const patchConfig = useCallback(
    (patch: Record<string, string>) => setForm((prev) => ({ ...prev, config: { ...prev.config, ...patch } })),
    [],
  );
  const patchCredentials = useCallback(
    (patch: Record<string, string>) => setForm((prev) => ({ ...prev, credentials: { ...prev.credentials, ...patch } })),
    [],
  );
  const isPgvector = form.provider === 'pgvector';

  const formatDate = (value: string | null) =>
    value ? new Date(value).toLocaleString(language === 'he' ? 'he-IL' : 'en-US') : t('connectors.never_tested');

  const handleDetectSampleFile = async (file: File | undefined) => {
    if (!file) return;
    if (!String(form.config?.directory || '').trim()) {
      fetch(`${API_BASE_URL}/api/filesystem/locate-sample?file_name=${encodeURIComponent(file.name)}&file_size=${file.size}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          const foundDir = String(data?.directory || '').trim();
          if (foundDir) {
            setForm((prev) => ({
              ...prev,
              config: { ...prev.config, directory: prev.config?.directory || foundDir },
            }));
          }
        })
        .catch(() => {});
    }
    const lowerName = file.name.toLowerCase();
    const buf = new Uint8Array(await file.arrayBuffer());
    const isPdfHeader = buf.length >= 4 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46;
    if (lowerName.endsWith('.pdf') || isPdfHeader) {
      setForm((prev) => ({
        ...prev,
        config: {
          ...prev.config,
          file_format: 'pdf',
          pdf_mode: prev.config.pdf_mode || 'per_page',
        },
      }));
      return;
    }
    let detectedEncoding = 'utf-8-sig';
    if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
      detectedEncoding = 'utf-8-sig';
    } else if (buf.length >= 2 && ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff))) {
      detectedEncoding = 'utf-16';
    } else {
      try {
        new TextDecoder('utf-8', { fatal: true }).decode(buf);
        detectedEncoding = 'utf-8-sig';
      } catch {
        detectedEncoding = 'cp1255';
      }
    }
    const textPreview = new TextDecoder(detectedEncoding === 'utf-8-sig' ? 'utf-8' : detectedEncoding).decode(buf.slice(0, 4096)).trim();
    let detectedFormat = lowerName.endsWith('.csv') || lowerName.endsWith('.tsv') ? 'csv' : (lowerName.endsWith('.jsonl') || lowerName.endsWith('.ndjson')) ? 'jsonl' : (lowerName.endsWith('.json') || lowerName.endsWith('.json5')) ? 'json' : (lowerName.endsWith('.txt') || lowerName.endsWith('.md') || lowerName.endsWith('.log')) ? 'txt' : 'auto';
    if (detectedFormat === 'auto') {
      if (textPreview.startsWith('{') || textPreview.startsWith('[')) detectedFormat = 'json';
      else if (textPreview.includes(',') || textPreview.includes(';') || textPreview.includes('\t')) detectedFormat = 'csv';
    }
    let detectedDelimiter = form.config.delimiter || ',';
    if (detectedFormat === 'csv') {
      const firstLine = textPreview.split(/\r?\n/)[0] || '';
      const counts: Array<[string, number]> = [[',', (firstLine.match(/,/g) || []).length], [';', (firstLine.match(/;/g) || []).length], ['\t', (firstLine.match(/\t/g) || []).length], ['|', (firstLine.match(/\|/g) || []).length]];
      counts.sort((a, b) => b[1] - a[1]);
      if (counts[0][1] > 0) detectedDelimiter = counts[0][0];
    }
    setForm((prev) => ({
      ...prev,
      config: {
        ...prev.config,
        encoding: detectedEncoding,
        file_format: detectedFormat,
        delimiter: detectedDelimiter,
      },
    }));
  };

  const renderConfigField = (field: FieldDef) => {
    const value = form.config[field.key] ?? field.defaultValue ?? '';
    const label = `${t(field.labelKey)}${field.required ? ' *' : ''}`;
    const helperText = field.helpKey ? t(field.helpKey) : undefined;

    if (form.category === 'rdb' && field.key === 'database') {
      const opts = Array.from(new Set([value, ...rdbDatabases].filter(Boolean)));
      return (
        <FormControl fullWidth size="small" required={Boolean(field.required)}>
          <InputLabel>{t(field.labelKey)}</InputLabel>
          <Select
            label={t(field.labelKey)}
            value={value}
            onChange={async (e) => {
              const nextDb = String(e.target.value);
              if (nextDb === '__custom__') {
                const typed = await promptDialog('Enter Database / Service Name:', value || '');
                if (typed && typed.trim()) {
                  setConfigValue('database', typed.trim());
                  fetchRdbCatalog(typed.trim());
                }
                return;
              }
              setConfigValue('database', nextDb);
              fetchRdbCatalog(nextDb);
            }}
          >
            {opts.map((db) => (
              <MenuItem key={db} value={db}>{db}</MenuItem>
            ))}
            <MenuItem value="__custom__" sx={{ fontStyle: 'italic', color: ACCENT }}>
              + Enter database name manually...
            </MenuItem>
          </Select>
        </FormControl>
      );
    }

    if (form.category === 'rdb' && field.key === 'schema') {
      const opts = Array.from(new Set([value, ...rdbSchemas].filter(Boolean)));
      return (
        <FormControl fullWidth size="small">
          <InputLabel>{t(field.labelKey)}</InputLabel>
          <Select
            label={t(field.labelKey)}
            value={value}
            onChange={async (e) => {
              const nextSc = String(e.target.value);
              if (nextSc === '__custom__') {
                const typed = await promptDialog('Enter Schema Name:', value || 'public');
                if (typed && typed.trim()) setConfigValue('schema', typed.trim());
                return;
              }
              setConfigValue('schema', nextSc);
            }}
          >
            {opts.map((sc) => (
              <MenuItem key={sc} value={sc}>{sc}</MenuItem>
            ))}
            <MenuItem value="__custom__" sx={{ fontStyle: 'italic', color: ACCENT }}>
              + Enter schema name manually...
            </MenuItem>
          </Select>
        </FormControl>
      );
    }

    if (field.options) {
      return (
        <FormControl fullWidth size="small">
          <InputLabel>{label}</InputLabel>
          <Select
            label={label}
            value={value}
            onChange={(e) => setConfigValue(field.key, String(e.target.value))}
          >
            {field.options.map((opt) => (
              <MenuItem key={opt.value} value={opt.value}>
                {opt.label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>
      );
    }

    return (
      <TextField
        fullWidth
        size="small"
        label={label}
        type={field.number ? 'number' : 'text'}
        value={value}
        placeholder={field.placeholder}
        helperText={helperText}
        onChange={(e) => setConfigValue(field.key, e.target.value)}
        slotProps={{ htmlInput: field.number ? { min: 1 } : { dir: 'ltr' } }}
      />
    );
  };

  const activeProviderMeta = providerInfo(form.provider);
  const livePreviewUri = (() => {
    const c = form.config || {};
    if (form.category !== 'rdb') return '';
    if (form.provider === 'sqlite') return c.file_path ? `sqlite:///${c.file_path}` : 'sqlite:///path/to/app.db';
    return `${form.provider}://${c.username ? `${c.username}@` : ''}${c.host || 'localhost'}${c.port ? `:${c.port}` : ''}${c.database ? `/${c.database}` : ''}`;
  })();

  return (
    <Box sx={{ p: { xs: 2, md: 3.5 }, direction: uiDirection, maxWidth: 1600, mx: 'auto' }}>
      <Paper elevation={0} sx={{ p: { xs: 2.5, md: 3 }, mb: 3, borderRadius: 3, border: '1px solid', borderColor: 'divider', background: 'linear-gradient(135deg, rgba(139, 92, 246, 0.08) 0%, rgba(59, 130, 246, 0.04) 50%, transparent 100%)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <Box sx={{ width: 48, height: 48, borderRadius: 2.5, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(135deg, #8b5cf6 0%, #6d28d9 100%)', color: 'white', boxShadow: '0 8px 20px -4px rgba(139, 92, 246, 0.45)' }}>
            <Dns />
          </Box>
          <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
              <Typography variant="h5" fontWeight={700} letterSpacing="-0.02em">{t('connectors.title')}</Typography>
              <Chip size="small" label={`${connectors.length} total`} sx={{ height: 22, fontWeight: 600, fontSize: 11.5, bgcolor: 'rgba(139, 92, 246, 0.12)', color: ACCENT }} />
            </Box>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>{t('connectors.subtitle')}</Typography>
          </Box>
        </Box>
        <Box sx={{ display: 'flex', gap: 1.25 }}>
          <Button variant="outlined" startIcon={<Refresh />} onClick={fetchConnectors} disabled={loading} sx={{ borderRadius: 2, textTransform: 'none', fontWeight: 600 }}>{t('common.refresh')}</Button>
          <Button variant="contained" startIcon={<Add />} onClick={openCreate} sx={{ borderRadius: 2, px: 2.5, textTransform: 'none', fontWeight: 600, background: 'linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%)', boxShadow: '0 6px 16px -4px rgba(124, 58, 237, 0.5)', '&:hover': { background: 'linear-gradient(135deg, #7c3aed 0%, #6d28d9 100%)' } }}>{t('connectors.new')}</Button>
        </Box>
      </Paper>

      <Paper elevation={0} sx={{ mb: 3, borderRadius: 2.5, border: '1px solid', borderColor: 'divider' }}>
        <Tabs
          value={tab}
          onChange={(_, value) => setTab(value)}
          variant="scrollable"
          sx={{
            px: 1,
            '& .MuiTab-root': { minHeight: 56, textTransform: 'none', fontWeight: 600 },
            '& .Mui-selected': { color: `${ACCENT} !important` },
            '& .MuiTabs-indicator': { bgcolor: ACCENT, height: 3 },
          }}
        >
          {PAGE_CATEGORIES.map((category) => (
            <Tab
              key={category}
              value={category}
              icon={CATEGORY_ICON[category]}
              iconPosition="start"
              label={
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  {category === 'db' ? 'Vector DB' : category === 'rdb' ? 'Relational DB' : category === 'integrations' ? 'Integrations' : category === 'llm' ? 'AI / LLM' : category === 'scrape' ? 'Scrape' : t(`connectors.tab.${category}`)}
                  <Chip
                    label={counts[category]}
                    size="small"
                    sx={{
                      height: 20,
                      fontSize: 11,
                      bgcolor: tab === category ? ACCENT : '#e2e8f0',
                      color: tab === category ? 'white' : '#475569',
                    }}
                  />
                </Box>
              }
            />
          ))}
        </Tabs>
      </Paper>

      {loadError && (
        <Alert severity="error" sx={{ mb: 2 }} action={<Button color="inherit" size="small" onClick={fetchConnectors}>{t('common.refresh')}</Button>}>
          {t('connectors.load_error')}: {loadError}
        </Alert>
      )}

      <Grid container spacing={2}>
        {visible.map((connector) => {
          const provider = providerInfo(connector.provider);
          const status = STATUS_STYLE[connector.status] || STATUS_STYLE.untested;
          const testing = testingIds.has(connector.id);
          const target = connectorTarget(connector);
          return (
            <Grid size={{ xs: 12, sm: 6, md: 4, lg: 3 }} key={connector.id}>
              <Card elevation={0} sx={{ height: '100%', display: 'flex', flexDirection: 'column', borderRadius: 2.5, border: '1px solid', borderColor: 'divider', borderTop: `4px solid ${provider.color}`, transition: 'transform 160ms ease, box-shadow 160ms ease, border-color 160ms ease', '&:hover': { transform: 'translateY(-2px)', boxShadow: '0 12px 24px -8px rgba(15, 23, 42, 0.14)', borderColor: provider.color } }}>
                <CardContent sx={{ flex: 1 }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 1, mb: 1 }}>
                    <Typography variant="h6" component="div" sx={{ overflowWrap: 'break-word', minWidth: 0 }}>
                      {connector.name}
                    </Typography>
                    <Chip
                      size="small"
                      label={
                        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                          <Box component="span" sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: status.dot }} />
                          {t(`connectors.status.${connector.status}`)}
                        </Box>
                      }
                      sx={{ bgcolor: status.bg, color: status.fg, fontWeight: 600, flexShrink: 0 }}
                    />
                  </Box>

                  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 1.5 }}>
                    <Chip label={provider.label} size="small" sx={{ bgcolor: provider.color, color: 'white' }} />

                  </Box>

                  {target && (
                    <Tooltip title={target} arrow>
                      <Typography
                        variant="body2"
                        noWrap
                        dir="ltr"
                        sx={{ fontFamily: 'monospace', fontSize: 12, bgcolor: '#f1f5f9', borderRadius: 1, px: 1, py: 0.5, mb: 1 }}
                      >
                        {target}
                      </Typography>
                    </Tooltip>
                  )}

                  {connector.status_message && (
                    <Typography variant="body2" sx={{ fontSize: 12, color: connector.status === 'error' ? '#b91c1c' : 'text.secondary', mb: 1, wordBreak: 'break-word' }}>
                      {connector.status_message}
                    </Typography>
                  )}

                  <Typography variant="caption" color="text.secondary">
                    {t('connectors.last_tested')}: {formatDate(connector.last_tested_at)}
                  </Typography>
                </CardContent>

                <Divider />

                <CardActions sx={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                  <Button
                    size="small"
                    startIcon={testing ? <CircularProgress size={14} sx={{ color: ACCENT }} /> : <NetworkCheck />}
                    onClick={() => runTest(connector)}
                    disabled={testing}
                    sx={{ color: ACCENT, textTransform: 'none', fontWeight: 600, whiteSpace: 'nowrap' }}
                  >
                    {testing ? t('connectors.testing') : t('connectors.test')}
                  </Button>
                  <Box sx={{ display: 'flex', marginInlineStart: 'auto' }}>
                    <IconButton size="small" onClick={() => openEdit(connector)} title={t('common.edit')}>
                      <Edit fontSize="small" />
                    </IconButton>
                    <IconButton size="small" onClick={() => handleDuplicate(connector)} title={t('connectors.duplicate')}>
                      <ContentCopy fontSize="small" />
                    </IconButton>
                    <IconButton size="small" color="error" onClick={() => handleDelete(connector)} title={t('common.delete')}>
                      <Delete fontSize="small" />
                    </IconButton>
                  </Box>
                </CardActions>
              </Card>
            </Grid>
          );
        })}

        {visible.length === 0 && (
          <Grid size={{ xs: 12 }}>
            <Paper sx={{ p: 4, textAlign: 'center' }}>
              {loading ? (
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1 }}>
                  <CircularProgress size={18} sx={{ color: ACCENT }} />
                  <Typography color="text.secondary">{t('connectors.loading')}</Typography>
                </Box>
              ) : (
                <>
                  <Typography color="text.secondary" sx={{ mb: 0.5 }}>
                    {t('connectors.empty')}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                    {tab === 'integrations' ? 'Create an integration connector to use in Slack, Google Sheets, Gmail, Airtable, Pipedream, or MCP Source nodes.' : t(tab === 'rdb' || tab === 'storage' ? 'connectors.empty_hint_generic' : 'connectors.empty_hint')}
                  </Typography>
                  <Button variant="outlined" startIcon={<Add />} onClick={openCreate} sx={{ borderColor: ACCENT, color: ACCENT }}>
                    {t('connectors.new')}
                  </Button>
                </>
              )}
            </Paper>
          </Grid>
        )}
      </Grid>

      <Dialog open={dialogOpen} onClose={() => !saving && setDialogOpen(false)} maxWidth="md" fullWidth PaperProps={{ sx: { borderRadius: 3, overflow: 'hidden', border: '1px solid', borderColor: 'divider', boxShadow: '0 24px 48px -12px rgba(15, 23, 42, 0.25)' } }}>
        <Box sx={{ px: 3, pt: 2.5, pb: 0, background: `linear-gradient(135deg, ${activeProviderMeta.color}14 0%, transparent 65%)`, borderBottom: 1, borderColor: 'divider' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, mb: 1.5 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
              <Box sx={{ width: 38, height: 38, borderRadius: 2, bgcolor: activeProviderMeta.color, color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 15, boxShadow: `0 6px 14px -3px ${activeProviderMeta.color}66` }}>
                {activeProviderMeta.label.slice(0, 2).toUpperCase()}
              </Box>
              <Box>
                <Typography variant="h6" fontWeight={700} lineHeight={1.2}>
                  {editing ? `${t('connectors.dialog.edit')}: ${editing.name}` : t('connectors.dialog.new')}
                </Typography>
                <Typography variant="caption" color="text.secondary">{activeProviderMeta.label} | Encrypted credentials vault</Typography>
              </Box>
            </Box>
            <Chip size="small" icon={<CheckCircleOutline sx={{ fontSize: '15px !important' }} />} label={activeProviderMeta.label} sx={{ fontWeight: 600, bgcolor: `${activeProviderMeta.color}18`, color: activeProviderMeta.color, border: `1px solid ${activeProviderMeta.color}40` }} />
          </Box>
          <Tabs value={dialogTab} onChange={(_, v) => setDialogTab(v)} sx={{ minHeight: 40, '& .MuiTab-root': { minHeight: 40, textTransform: 'none', fontWeight: 600, fontSize: 13.5 }, '& .Mui-selected': { color: `${ACCENT} !important` }, '& .MuiTabs-indicator': { bgcolor: ACCENT, height: 2.5, borderRadius: '2px 2px 0 0' } }}>
            <Tab value="connection" label={t('connectors.connection') || 'Connection'} />
            <Tab value="advanced" label="Advanced" />
          </Tabs>
        </Box>
        <DialogContent sx={{ p: 3, direction: uiDirection }}>
          {formError && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {formError}
            </Alert>
          )}
          {dialogTab === 'connection' ? (
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, md: isPgvector ? 3 : 4 }}>
              <TextField
                fullWidth
                size="small"
                label={`${t('connectors.field.name')} *`}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                autoFocus
              />
            </Grid>
            <Grid size={{ xs: 12, md: isPgvector ? 3 : 4 }}>
              <FormControl fullWidth size="small" disabled={Boolean(editing)}>
                <InputLabel>{t('connectors.field.category')}</InputLabel>
                <Select
                  label={t('connectors.field.category')}
                  value={form.category}
                  onChange={(e) => {
                    const category = e.target.value as ConnectorCategory;
                    setForm({ ...emptyForm(category), name: form.name });
                  }}
                >
                  {PAGE_CATEGORIES.map((category) => (
                    <MenuItem key={category} value={category}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        {CATEGORY_ICON[category]}
                        {category === 'db' ? 'Vector DB' : category === 'rdb' ? 'Relational DB' : category === 'integrations' ? 'Integrations' : category === 'llm' ? 'AI / LLM' : category === 'scrape' ? 'Scrape' : t(`connectors.tab.${category}`)}
                      </Box>
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Grid>
            <Grid size={{ xs: 12, md: isPgvector ? 3 : 4 }}>
              <FormControl fullWidth size="small">
                <InputLabel>{t('connectors.field.provider')}</InputLabel>
                <Select
                  label={t('connectors.field.provider')}
                  value={form.provider}
                  onChange={(e) => {
                    const provider = String(e.target.value);
                    setForm({ ...form, provider, config: providerDefaults(provider), credentials: {} });
                  }}
                >
                  {PROVIDERS[form.category].map((p) => (
                    <MenuItem key={p.id} value={p.id}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: p.color }} />
                        {p.label}
                      </Box>
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Grid>
            {isPgvector && (
              <Grid size={{ xs: 12, md: 3 }}>
                <FormControl fullWidth size="small">
                  <InputLabel>{t('connectors.field.hosting')}</InputLabel>
                  <Select
                    label={t('connectors.field.hosting')}
                    value={form.config.hosting || PG_DEFAULTS.hosting}
                    onChange={(e) => {
                      const hosting = String(e.target.value);
                      // Supabase defaults to the firewall-safe HTTPS API; other hosts have no such mode
                      patchConfig({
                        hosting,
                        connection_mode: hosting === 'supabase' ? form.config.connection_mode || 'https' : '',
                      });
                    }}
                  >
                    {PG_HOSTINGS.map((hosting) => (
                      <MenuItem key={hosting} value={hosting}>
                        {t(`connectors.pg.hosting.${hosting}`)}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </Grid>
            )}

            <Grid size={{ xs: 12 }}>
              <Divider textAlign="left">
                <Typography variant="overline" color="text.secondary">
                  {t('connectors.connection')}
                </Typography>
              </Divider>
            </Grid>
            {isPgvector ? (
              <PgVectorConnectionForm
                config={form.config}
                credentials={form.credentials}
                editing={editing}
                patchConfig={patchConfig}
                patchCredentials={patchCredentials}
              />
            ) : (
              <>
                {(form.category === 'file' || form.category === 'storage') && (
                  <Grid size={{ xs: 12 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', p: 1.25, borderRadius: 1.5, bgcolor: 'rgba(139, 92, 246, 0.08)', border: '1px dashed rgba(139, 92, 246, 0.45)' }}>
                      <Typography variant="body2" color="text.secondary">
                        Attach a sample file to auto-detect encoding, file format, and delimiter
                      </Typography>
                      <Button component="label" size="small" variant="outlined" startIcon={<InsertDriveFile />}>
                        Detect from Sample File
                        <input type="file" hidden onChange={(e) => { handleDetectSampleFile(e.target.files?.[0]); e.target.value = ''; }} />
                      </Button>
                    </Box>
                  </Grid>
                )}
                {form.provider === 'gmail' && (
                  <Grid size={{ xs: 12 }}>
                    <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: 'rgba(234, 67, 53, 0.06)', border: '1px solid rgba(234, 67, 53, 0.25)', display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                      <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#EA4335' }}>
                        How to connect Gmail with a 16-character App Password:
                      </Typography>
                      <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.6 }}>
                        1. Enable <strong>2-Step Verification</strong> on your Google Account.<br />
                        2. Open <strong>https://myaccount.google.com/apppasswords</strong> (or click <em>Open Google App Passwords</em> below).<br />
                        3. Enter an app name (e.g., <strong>LoadAI</strong>) and click <strong>Create</strong>.<br />
                        4. Copy the <strong>16-character password</strong> and paste it into the field below.
                      </Typography>
                    </Box>
                  </Grid>
                )}
                {form.provider === 'google_sheets' && (
                  <Grid size={{ xs: 12 }}>
                    <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: 'rgba(15, 157, 88, 0.08)', border: '1px dashed rgba(15, 157, 88, 0.45)', display: 'flex', flexDirection: 'column', gap: 1 }}>
                      <Typography variant="body2" color="text.secondary">
                        <strong>Quick Setup:</strong> Paste your Google Sheet URL below to auto-fill <strong>Spreadsheet ID</strong>, and share the spreadsheet with your Service Account email (<code>...@...gserviceaccount.com</code>).
                      </Typography>
                      <TextField
                        size="small"
                        fullWidth
                        placeholder="Paste Google Sheets URL, e.g. https://google.com"
                        onChange={(e) => {
                          const val = e.target.value.trim();
                          const m = val.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
                          if (m) patchConfig({ spreadsheet_id: m[1] });
                        }}
                      />
                    </Box>
                  </Grid>
                )}
                {form.provider === 'airtable' && (
                  <Grid size={{ xs: 12 }}>
                    <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: 'rgba(24, 191, 255, 0.08)', border: '1px dashed rgba(24, 191, 255, 0.45)', display: 'flex', flexDirection: 'column', gap: 1 }}>
                      <Typography variant="body2" color="text.secondary">
                        <strong>Quick Setup:</strong> Open your Airtable table in a browser and paste its full URL below to auto-fill <strong>Base ID</strong> (<code>app...</code>) and <strong>Table ID</strong> (<code>tbl...</code>).
                      </Typography>
                      <TextField
                        size="small"
                        fullWidth
                        placeholder="Paste Airtable URL, e.g. https://airtable.com..."
                        onChange={(e) => {
                          const val = e.target.value.trim();
                          const m = val.match(/(app[a-zA-Z0-9]+)(?:\/(tbl[a-zA-Z0-9]+))?/);
                          if (m) {
                            patchConfig({
                              base_id: m[1],
                              ...(m[2] ? { table_name: m[2] } : {}),
                            });
                          }
                        }}
                      />
                    </Box>
                  </Grid>
                )}
                {form.category === 'rdb' && livePreviewUri && (
                  <Grid size={{ xs: 12 }}>
                    <Box sx={{ px: 1.75, py: 1.1, borderRadius: 2, bgcolor: 'action.hover', border: '1px solid', borderColor: 'divider', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                      <Typography variant="caption" color="text.secondary" fontWeight={600}>TARGET ENDPOINT</Typography>
                      <Typography variant="body2" dir="ltr" sx={{ fontFamily: 'monospace', fontSize: 12.5, color: 'text.primary', overflow: 'hidden', textOverflow: 'ellipsis' }}>{livePreviewUri}</Typography>
                    </Box>
                  </Grid>
                )}
                {providerForm.config
                  .filter((field) => !field.advancedOnly && !(form.category === 'rdb' && (field.key === 'database' || field.key === 'schema')) && (!field.visibleWhen || field.visibleWhen(form.config)))
                  .map((field) => (
                    <Grid key={field.key} size={{ xs: 12, md: field.half ? 6 : 12 }}>
                      {renderConfigField(field)}
                    </Grid>
                  ))}
              </>
            )}

            {!isPgvector && providerForm.credentials.filter((f) => !f.visibleWhen || f.visibleWhen(form.config)).length > 0 && (() => {
              const apiKeyHelp = (() => {
                if (form.provider === 'searchapi') {
                  const sp = String(form.config.provider || 'SearchAPI.io');
                  if (sp === 'Serper.dev') return { label: 'Get Serper.dev API key', url: 'https://serper.dev' };
                  if (sp === 'Tavily') return { label: 'Get Tavily API key', url: 'https://tavily.com' };
                  return { label: 'Get SearchAPI.io API key', url: 'https://searchapi.io' };
                }
                if (form.provider === 'firecrawl') return { label: 'Get Firecrawl API key', url: 'https://firecrawl.dev' };
                if (form.provider === 'openai_llm') return { label: 'Get OpenAI API key', url: 'https://openai.com' };
                if (form.provider === 'anthropic_llm') return { label: 'Get Anthropic API key', url: 'https://anthropic.com' };
                if (form.provider === 'gemini_llm') return { label: 'Get Gemini API key', url: 'https://google.com' };
                if (form.provider === 'gmail') return {
                  label: 'Open Google App Passwords',
                  url: 'https://myaccount.google.com/apppasswords',
                };
                if (form.provider === 'airtable') return {
                  label: 'Create Airtable Personal Access Token',
                  url: 'https://airtable.com',
                  stepsTitle: 'How to generate your Airtable Personal Access Token:',
                  steps: [
                    '1. Click "Create Airtable Personal Access Token" above (or open Airtable ? Account ? Developer hub ? Personal access tokens).',
                    '2. Click "+ Create new token" and enter a name (e.g., "LoadAI").',
                    '3. Under Scopes, click "+ Add a scope" and add all three scopes: data.records:read, data.records:write, and schema.bases:read.',
                    '4. Under Access, click "+ Add a base" and select your base (or choose "All current and future bases in all current and future workspaces").',
                    '5. Click "Create token", copy the generated token (starts with pat...), and paste it below.',
                  ],
                };
                return null;
              })();
              return (
              <>
                <Grid size={{ xs: 12 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                    <Divider textAlign="left" sx={{ flex: 1 }}>
                      <Typography variant="overline" color="text.secondary">
                        {providerForm.credentials.some((f) => f.required && (!f.visibleWhen || f.visibleWhen(form.config)))
                          ? t('connectors.credentials')
                          : `${t('connectors.credentials')} (${t('common.optional')})`}
                      </Typography>
                    </Divider>
                    {apiKeyHelp && (
                      <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                        <Link
                          href={apiKeyHelp.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          underline="hover"
                          sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, fontSize: 12.5, fontWeight: 500, color: ACCENT, whiteSpace: 'nowrap' }}
                        >
                          {apiKeyHelp.label}
                          <OpenInNew sx={{ fontSize: 13 }} />
                        </Link>
                        {'steps' in apiKeyHelp && Array.isArray(apiKeyHelp.steps) && apiKeyHelp.steps.length > 0 && (
                          <Tooltip title={showCredHelp ? 'Hide instructions' : 'How to get credentials'}>
                            <IconButton
                              size="small"
                              aria-label={showCredHelp ? 'Hide instructions' : 'How to get credentials'}
                              onClick={() => setShowCredHelp((v) => !v)}
                              sx={{
                                p: 0.35,
                                flexShrink: 0,
                                color: showCredHelp ? ACCENT : 'text.secondary',
                                border: '1px solid',
                                borderColor: showCredHelp ? ACCENT : 'divider',
                                borderRadius: '50%',
                              }}
                            >
                              <HelpOutline sx={{ fontSize: 15 }} />
                            </IconButton>
                          </Tooltip>
                        )}
                      </Box>
                    )}
                  </Box>
                  {apiKeyHelp && 'steps' in apiKeyHelp && Array.isArray(apiKeyHelp.steps) && apiKeyHelp.steps.length > 0 && showCredHelp && (
                    <Box
                      sx={{
                        mt: 1,
                        p: 1.5,
                        borderRadius: 1.5,
                        bgcolor: 'action.hover',
                        border: '1px solid',
                        borderColor: 'divider',
                      }}
                    >
                      <Typography variant="caption" sx={{ fontWeight: 600, display: 'block', mb: 0.5, color: 'text.primary' }}>
                        {('stepsTitle' in apiKeyHelp && apiKeyHelp.stepsTitle) || 'Setup Instructions:'}
                      </Typography>
                      {apiKeyHelp.steps.map((step: string, idx: number) => (
                        <Typography key={idx} variant="caption" sx={{ display: 'block', color: 'text.secondary', lineHeight: 1.6 }}>
                          {step}
                        </Typography>
                      ))}
                    </Box>
                  )}
                  {editing?.has_credentials && (
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                      {t('connectors.credentials_hint')}
                    </Typography>
                  )}
                </Grid>
                {providerForm.credentials.filter((f) => !f.visibleWhen || f.visibleWhen(form.config)).map((field) => {
                  const revealed = Boolean(showSecrets[field.key]);
                  return (
                    <Grid key={field.key} size={{ xs: 12, md: providerForm.credentials.length > 1 ? 6 : 12 }}>
                      <TextField
                        fullWidth
                        size="small"
                        type={revealed ? 'text' : 'password'}
                        autoComplete="new-password"
                        required={Boolean(field.required)}
                        label={t(field.labelKey)}
                        value={form.credentials[field.key] ?? ''}
                        onChange={(e) => setCredentialValue(field.key, e.target.value)}
                        slotProps={{
                          htmlInput: { dir: 'ltr' },
                          input: {
                            endAdornment: (
                              <IconButton size="small" edge="end" onClick={() => setShowSecrets((prev) => ({ ...prev, [field.key]: !revealed }))}>
                                {revealed ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}
                              </IconButton>
                            ),
                          },
                        }}
                      />
                    </Grid>
                  );
                })}
              </>
              );
            })()}
            {!isPgvector && form.category === 'rdb' && form.provider !== 'sqlite' && (
              <>
                <Grid size={{ xs: 12 }}>
                  <Divider textAlign="left">
                    <Typography variant="overline" color="text.secondary">
                      Database &amp; Schema Selection
                    </Typography>
                  </Divider>
                </Grid>
                <Grid size={{ xs: 12 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1, p: 1.25, borderRadius: 2, bgcolor: 'action.hover', border: '1px solid', borderColor: 'divider' }}>
                    <Typography variant="caption" color="text.secondary">
                      {rdbDatabases.length > 0
                        ? `Loaded ${rdbDatabases.length} database(s)${rdbSchemas.length ? ` and ${rdbSchemas.length} schema(s)` : ''}`
                        : 'Enter Host, Username, and Password above, then fetch available databases & schemas'}
                    </Typography>
                    <Button
                      size="small"
                      variant="outlined"
                      disabled={rdbDiscovering}
                      startIcon={rdbDiscovering ? <CircularProgress size={14} /> : <Refresh />}
                      onClick={() => fetchRdbCatalog()}
                      sx={{ textTransform: 'none', fontWeight: 600, borderColor: ACCENT, color: ACCENT }}
                    >
                      {rdbDiscovering ? 'Fetching...' : 'Fetch Databases & Schemas'}
                    </Button>
                  </Box>
                </Grid>
                {providerForm.config
                  .filter((field) => field.key === 'database' || field.key === 'schema')
                  .map((field) => (
                    <Grid key={field.key} size={{ xs: 12, md: 6 }}>
                      {renderConfigField(field)}
                    </Grid>
                  ))}
              </>
            )}
          </Grid>
          ) : (
          <Grid container spacing={2}>
            {form.provider === 'gmail' && (
              <Grid size={{ xs: 12 }}>
                <Box sx={{ p: 1.5, borderRadius: 1.5, border: '1px solid', borderColor: 'divider', bgcolor: 'action.hover', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                    <Box>
                      <Typography variant='subtitle2' fontWeight={600}>Gmail Network & Port Configuration</Typography>
                      <Typography variant='caption' color='text.secondary'>Test which Gmail ports are open on your network and select the active ports.</Typography>
                    </Box>
                    <Button size='small' variant='outlined' disabled={portChecking} startIcon={portChecking ? <CircularProgress size={14} /> : <NetworkCheck />} onClick={async () => { setPortChecking(true); try { const r = await connectorsApi.checkPorts('gmail'); setPortResults(r.results || []); } catch (e) { setFeedback({ message: String(e), severity: 'error' }); } finally { setPortChecking(false); } }}>{portChecking ? 'Checking...' : 'Check Ports (465 / 587 / 993)'}</Button>
                  </Box>
                  {portResults.length > 0 && (
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
                      {portResults.map((pr) => (
                        <Tooltip key={pr.key} title={pr.message || ''} arrow>
                          <Chip size='small' color={pr.open ? 'success' : 'error'} variant={pr.open ? 'filled' : 'outlined'} label={`${pr.protocol} (${pr.port}): ${pr.open ? 'OPEN (' + pr.latency_ms + ' ms)' : 'BLOCKED'}`} onClick={pr.open ? () => { if (pr.key.startsWith('smtp')) patchConfig({ smtp_port: String(pr.port) }); else patchConfig({ imap_port: String(pr.port) }); } : undefined} />
                        </Tooltip>
                      ))}
                    </Box>
                  )}
                  <Grid container spacing={2}>
                    <Grid size={{ xs: 12, md: 6 }}>
                      <FormControl fullWidth size='small'><InputLabel>SMTP Port</InputLabel><Select label='SMTP Port' value={String(form.config.smtp_port || '465')} onChange={(e) => patchConfig({ smtp_port: String(e.target.value) })}><MenuItem value='465'>465 ? SMTP SSL (Recommended)</MenuItem><MenuItem value='587'>587 ? SMTP STARTTLS</MenuItem></Select></FormControl>
                    </Grid>
                    <Grid size={{ xs: 12, md: 6 }}>
                      <FormControl fullWidth size='small'><InputLabel>IMAP Port</InputLabel><Select label='IMAP Port' value={String(form.config.imap_port || '993')} onChange={(e) => patchConfig({ imap_port: String(e.target.value) })}><MenuItem value='993'>993 ? IMAPS SSL</MenuItem><MenuItem value='143'>143 ? IMAP STARTTLS</MenuItem></Select></FormControl>
                    </Grid>
                  </Grid>
                </Box>
              </Grid>
            )}
            {form.category === 'rdb' ? (
              <>
                <Grid size={{ xs: 12 }}>
                  <Typography variant="body2" color="text.secondary">
                    Configure bulk read/write chunk sizes, connection pooling, query timeouts, and transaction commit behavior.
                  </Typography>
                </Grid>
                <Grid size={{ xs: 12, md: 4 }}>
                  <TextField fullWidth size="small" type="number" label="Bulk Read Fetch Size (rows / chunk)"
                    value={form.config.fetch_size ?? 5000}
                    onChange={(e) => patchConfig({ fetch_size: String(Math.max(100, Math.min(100000, Number(e.target.value) || 5000))) })}
                    helperText="Rows streamed per cursor fetchmany() batch" slotProps={{ htmlInput: { min: 100, max: 100000, step: 500 } }} />
                </Grid>
                <Grid size={{ xs: 12, md: 4 }}>
                  <TextField fullWidth size="small" type="number" label="Bulk Write Batch Size (rows / commit)"
                    value={form.config.bulk_batch_size ?? 1000}
                    onChange={(e) => patchConfig({ bulk_batch_size: String(Math.max(50, Math.min(50000, Number(e.target.value) || 1000))) })}
                    helperText="Rows inserted/upserted per bulk execute batch" slotProps={{ htmlInput: { min: 50, max: 50000, step: 100 } }} />
                </Grid>
                <Grid size={{ xs: 12, md: 4 }}>
                  <TextField fullWidth size="small" type="number" label="Connection Pool Size"
                    value={form.config.pool_size ?? 5}
                    onChange={(e) => patchConfig({ pool_size: String(Math.max(1, Math.min(50, Number(e.target.value) || 5))) })}
                    helperText="Max concurrent pooled DB connections" slotProps={{ htmlInput: { min: 1, max: 50 } }} />
                </Grid>
                <Grid size={{ xs: 12, md: 4 }}>
                  <TextField fullWidth size="small" type="number" label="Query Timeout (seconds)"
                    value={form.config.query_timeout_sec ?? 60}
                    onChange={(e) => patchConfig({ query_timeout_sec: String(Math.max(5, Math.min(3600, Number(e.target.value) || 60))) })}
                    helperText="Statement execution timeout" slotProps={{ htmlInput: { min: 5, max: 3600 } }} />
                </Grid>
                <Grid size={{ xs: 12, md: 4 }}>
                  <FormControl fullWidth size="small">
                    <InputLabel>Bulk Commit Mode</InputLabel>
                    <Select label="Bulk Commit Mode" value={String(form.config.commit_mode || 'per_batch')}
                      onChange={(e) => patchConfig({ commit_mode: e.target.value })}>
                      <MenuItem value="per_batch">Commit Per Bulk Batch (Recommended)</MenuItem>
                      <MenuItem value="single_tx">Single Transaction (All-or-Nothing)</MenuItem>
                    </Select>
                  </FormControl>
                </Grid>
                <Grid size={{ xs: 12, md: 4 }}>
                  <FormControl fullWidth size="small">
                    <InputLabel>Session Access Mode</InputLabel>
                    <Select label="Session Access Mode" value={String(form.config.read_only) === 'true' ? 'true' : 'false'}
                      onChange={(e) => patchConfig({ read_only: e.target.value })}>
                      <MenuItem value="false">Read & Write</MenuItem>
                      <MenuItem value="true">Read-Only (Source Safe)</MenuItem>
                    </Select>
                  </FormControl>
                </Grid>
              </>
            ) : (
              <>
                <Grid size={{ xs: 12 }}>
              <Typography variant="body2" color="text.secondary">
                Configure batching, parallel concurrency, retry behavior, and timeouts for this connector.
              </Typography>
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <TextField fullWidth size="small" type="number" label="Batch Size (records / request)"
                value={form.config.batch_size ?? 10}
                onChange={(e) => patchConfig({ batch_size: String(Math.max(1, Math.min(100, Number(e.target.value) || 10))) })}
                helperText="Airtable API max is 10 per request" slotProps={{ htmlInput: { min: 1, max: 100 } }} />
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <TextField fullWidth size="small" type="number" label="Parallel Concurrency (workers)"
                value={form.config.concurrency ?? 5}
                onChange={(e) => patchConfig({ concurrency: String(Math.max(1, Math.min(20, Number(e.target.value) || 5))) })}
                helperText="Airtable limit is ~5 req/sec per base" slotProps={{ htmlInput: { min: 1, max: 20 } }} />
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <TextField fullWidth size="small" type="number" label="Max Retries (on 429 rate limit)"
                value={form.config.max_retries ?? 5}
                onChange={(e) => patchConfig({ max_retries: String(Math.max(0, Math.min(15, Number(e.target.value) || 5))) })}
                slotProps={{ htmlInput: { min: 0, max: 15 } }} />
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <TextField fullWidth size="small" type="number" label="Request Timeout (seconds)"
                value={form.config.timeout_sec ?? 60}
                onChange={(e) => patchConfig({ timeout_sec: String(Math.max(5, Math.min(600, Number(e.target.value) || 60))) })}
                slotProps={{ htmlInput: { min: 5, max: 600 } }} />
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <TextField fullWidth size="small" type="number" label="Max Records Limit"
                value={form.config.max_records_cap ?? 50000}
                onChange={(e) => patchConfig({ max_records_cap: String(Math.max(100, Number(e.target.value) || 50000)) })}
                slotProps={{ htmlInput: { min: 100, max: 500000 } }} />
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <FormControl fullWidth size="small">
                <InputLabel>Auto Typecast Values</InputLabel>
                <Select label="Auto Typecast Values"
                  value={String(form.config.typecast) === 'false' ? 'false' : 'true'}
                  onChange={(e) => patchConfig({ typecast: e.target.value })}>
                  <MenuItem value="true">Enabled (Recommended)</MenuItem>
                  <MenuItem value="false">Strict Types</MenuItem>
                </Select>
              </FormControl>
            </Grid>
          
              </>
            )}</Grid>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2, borderTop: 1, borderColor: 'divider', bgcolor: 'action.hover', gap: 1 }}>
          <Button onClick={() => setDialogOpen(false)} disabled={saving} sx={{ textTransform: 'none', fontWeight: 600, color: 'text.secondary' }}>
            {t('common.cancel')}
          </Button>
          <Box sx={{ flex: 1 }} />
          <Button variant="outlined" onClick={() => handleSave(true)} disabled={saving} startIcon={<NetworkCheck />} sx={{ borderRadius: 2, textTransform: 'none', fontWeight: 600, borderColor: ACCENT, color: ACCENT }}>
            {t('connectors.save_and_test')}
          </Button>
          <Button variant="contained" onClick={() => handleSave(false)} disabled={saving} startIcon={saving ? <CircularProgress size={14} color="inherit" /> : undefined} sx={{ borderRadius: 2, px: 2.5, textTransform: 'none', fontWeight: 600, background: 'linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%)', boxShadow: '0 4px 12px -2px rgba(124, 58, 237, 0.45)', '&:hover': { background: 'linear-gradient(135deg, #7c3aed 0%, #6d28d9 100%)' } }}>
            {t('common.save')}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={Boolean(feedback)}
        autoHideDuration={5000}
        onClose={() => setFeedback(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity={feedback?.severity || 'info'} onClose={() => setFeedback(null)} variant="filled" sx={{ maxWidth: 600 }}>
          {feedback?.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}
