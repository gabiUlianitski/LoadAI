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
  Delete,
  Dns,
  Edit,
  FolderOpen,
  InsertDriveFile,
  NetworkCheck,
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
const PAGE_CATEGORIES = CONNECTOR_CATEGORIES.filter((category) => category !== 'model' && category !== 'rdb');

const CATEGORY_ICON: Record<ConnectorCategory, ReactElement> = {
  db: <Storage fontSize="small" />,
  model: <Psychology fontSize="small" />,
  file: <InsertDriveFile fontSize="small" />,
  rdb: <Dns fontSize="small" />,
  storage: <FolderOpen fontSize="small" />,
  mcp: <Storage fontSize="small" />,
  llm: <Psychology fontSize="small" />,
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

/** Host / port / database / user form shared by the relational providers. */
const rdbForm = (port: number, oracle = false): ProviderForm => ({
  config: [
    { key: 'host', labelKey: 'connectors.field.host', placeholder: 'localhost', required: true, half: true },
    { key: 'port', labelKey: 'connectors.field.port', placeholder: String(port), number: true, half: true },
    {
      key: 'database',
      labelKey: oracle ? 'connectors.field.service_name' : 'connectors.field.database',
      placeholder: oracle ? 'ORCLPDB1' : undefined,
      required: oracle,
      half: true,
    },
    { key: 'schema', labelKey: 'connectors.field.schema', half: true },
    { key: 'username', labelKey: 'connectors.field.username', half: true },
  ],
  credentials: [PASSWORD],
});

const PROVIDER_FORMS: Record<string, ProviderForm> = {
  postgresql: rdbForm(5432),
  mssql: rdbForm(1433),
  oracle: rdbForm(1521, true),
  mysql: rdbForm(3306),
  mariadb: rdbForm(3306),
  sqlite: {
    config: [{ key: 'file_path', labelKey: 'connectors.field.db_path', placeholder: 'C:\\data\\app.db', required: true }],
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
const providerDefaults = (provider: string): Record<string, string> =>
  provider === 'pgvector' ? { hosting: PG_DEFAULTS.hosting, port: PG_DEFAULTS.port, database: PG_DEFAULTS.database } : {};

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
  const [editing, setEditing] = useState<Connector | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm('db'));
  const [saving, setSaving] = useState(false);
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
    const result: Record<ConnectorCategory, number> = { db: 0, model: 0, file: 0, rdb: 0, storage: 0, mcp: 0, llm: 0 };
    connectors.forEach((c) => {
      result[c.category] = (result[c.category] || 0) + 1;
    });
    return result;
  }, [connectors]);

  const visible = connectors.filter((c) => (tab === 'db' ? c.category === 'db' || c.category === 'rdb' : c.category === tab));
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
    setDialogOpen(true);
  };

  const openEdit = (connector: Connector) => {
    setEditing(connector);
    let config = stringify(connector.config);
    if ((connector.provider === 'pgvector' || connector.provider === 'postgresql')) {
      config = { ...providerDefaults('pgvector'), ...hydrateFromLegacyUri(config) };
      // connectors saved before the HTTPS option existed keep working over TCP
      if (config.hosting === 'supabase' && !config.connection_mode) config.connection_mode = supabaseMode(config) ?? 'tcp';
    }
    setForm({
      name: connector.name,
      category: connector.category === 'rdb' ? 'db' : connector.category,
      provider: connector.provider,
      config,
      credentials: stringify(connector.credentials),
    });
    setFormError(null);
    setDialogOpen(true);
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
    const fieldKeys = providerForm.config.map((f) => f.key);
    const fromForm = Object.fromEntries(fieldKeys.map((k) => [k, form.config[k] ?? '']));
    const keepExtras = editing && editing.provider === form.provider;
    const config = keepExtras ? { ...stringify(editing.config), ...fromForm } : fromForm;
    const httpsMode = (form.provider === 'pgvector' || form.provider === 'postgresql') && supabaseMode(form.config) === 'https';
    const credentials = Object.fromEntries(
      providerForm.credentials.map((f) => [
        f.key,
        // the HTTPS API key only belongs to Supabase HTTPS connectors: never keep a stray one
        (form.provider === 'pgvector' || form.provider === 'postgresql') && f.key === 'api_key' && !httpsMode ? '' : form.credentials[f.key] ?? '',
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
    const httpsMode = (form.provider === 'pgvector' || form.provider === 'postgresql') && supabaseMode(form.config) === 'https';
    const isRequired = (f: FieldDef) => (httpsMode ? f.key === 'project_url' : f.required);
    const missing = providerForm.config.find((f) => isRequired(f) && !String(form.config[f.key] ?? '').trim());
    if (missing) {
      setFormError(`${t(missing.labelKey)} *`);
      return;
    }
    if (httpsMode && !form.credentials.api_key) {
      setFormError(t('connectors.pg.err.api_key'));
      return;
    }
    if ((form.provider === 'pgvector' || form.provider === 'postgresql')) {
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
      setTab(saved.category === 'rdb' ? 'db' : saved.category);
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
  const isPgvector = (form.provider === 'pgvector' || form.provider === 'postgresql');

  const formatDate = (value: string | null) =>
    value ? new Date(value).toLocaleString(language === 'he' ? 'he-IL' : 'en-US') : t('connectors.never_tested');

  const handleDetectSampleFile = async (file: File | undefined) => {
    if (!file) return;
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
    let detectedFormat = lowerName.endsWith('.csv') ? 'csv' : lowerName.endsWith('.jsonl') ? 'jsonl' : lowerName.endsWith('.json') ? 'json' : 'auto';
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

  return (
    <Box sx={{ p: 3, direction: uiDirection }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3, gap: 2, flexWrap: 'wrap' }}>
        <Box>
          <Typography variant="h4">{t('connectors.title')}</Typography>
          <Typography variant="body2" color="text.secondary">
            {t('connectors.subtitle')}
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button startIcon={<Refresh />} onClick={fetchConnectors} disabled={loading}>
            {t('common.refresh')}
          </Button>
          <Button variant="contained" startIcon={<Add />} onClick={openCreate} sx={{ bgcolor: ACCENT, '&:hover': { bgcolor: '#7c3aed' } }}>
            {t('connectors.new')}
          </Button>
        </Box>
      </Box>

      <Paper sx={{ mb: 3 }}>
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
                  {category === 'db' ? 'DB' : category === 'llm' ? 'AI / LLM' : t(`connectors.tab.${category}`)}
                  <Chip
                    label={(category === 'db' ? (counts.db || 0) + (counts.rdb || 0) : counts[category])}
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
              <Card sx={{ height: '100%', display: 'flex', flexDirection: 'column', borderTop: `4px solid ${provider.color}` }}>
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
                    {t(tab === 'rdb' || tab === 'storage' ? 'connectors.empty_hint_generic' : 'connectors.empty_hint')}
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

      <Dialog open={dialogOpen} onClose={() => !saving && setDialogOpen(false)} maxWidth="md" fullWidth>
        <DialogTitle>
          {editing ? `${t('connectors.dialog.edit')}: ${editing.name}` : t('connectors.dialog.new')}
        </DialogTitle>
        <DialogContent dividers sx={{ direction: uiDirection }}>
          {formError && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {formError}
            </Alert>
          )}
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
                        {category === 'llm' ? 'AI / LLM' : t(`connectors.tab.${category}`)}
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
                    setForm({ ...form, provider, config: { ...providerDefaults(provider), ...form.config } });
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
                {providerForm.config
                  .filter((field) => !field.visibleWhen || field.visibleWhen(form.config))
                  .map((field) => (
                    <Grid key={field.key} size={{ xs: 12, md: field.half ? 6 : 12 }}>
                      {renderConfigField(field)}
                    </Grid>
                  ))}
              </>
            )}

            {!isPgvector && providerForm.credentials.length > 0 && (
              <>
                <Grid size={{ xs: 12 }}>
                  <Divider textAlign="left">
                    <Typography variant="overline" color="text.secondary">
                      {t('connectors.credentials')} ({t('common.optional')})
                    </Typography>
                  </Divider>
                  {editing?.has_credentials && (
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                      {t('connectors.credentials_hint')}
                    </Typography>
                  )}
                </Grid>
                {providerForm.credentials.map((field) => (
                  <Grid key={field.key} size={{ xs: 12, md: providerForm.credentials.length > 1 ? 6 : 12 }}>
                    <TextField
                      fullWidth
                      size="small"
                      type="password"
                      autoComplete="new-password"
                      label={t(field.labelKey)}
                      value={form.credentials[field.key] ?? ''}
                      onChange={(e) => setCredentialValue(field.key, e.target.value)}
                      slotProps={{ htmlInput: { dir: 'ltr' } }}
                    />
                  </Grid>
                ))}
              </>
            )}
          </Grid>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={() => setDialogOpen(false)} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button variant="outlined" onClick={() => handleSave(true)} disabled={saving} startIcon={<NetworkCheck />} sx={{ borderColor: ACCENT, color: ACCENT }}>
            {t('connectors.save_and_test')}
          </Button>
          <Button
            variant="contained"
            onClick={() => handleSave(false)}
            disabled={saving}
            startIcon={saving ? <CircularProgress size={14} color="inherit" /> : undefined}
            sx={{ bgcolor: ACCENT, '&:hover': { bgcolor: '#7c3aed' } }}
          >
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
