import { useMemo, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Chip,
  CircularProgress,
  Divider,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import Grid from '@mui/material/Grid';
import { InfoOutlined, TableChart } from '@mui/icons-material';
import { useLabels } from '../../contexts/LabelsContext';
import { Connector, connectorsApi } from '../../lib/connectors';
import {
  PG_DEFAULTS,
  PgDiscoverResult,
  PgHosting,
  PgTable,
  buildPgUri,
  detectHosting,
  SupabaseMode,
  isMasked,
  normalizeProjectUrl,
  parsePgUri,
  parsedToForm,
  supabaseMode,
  validatePgConnection,
} from '../../lib/pgConnection';

const ACCENT = '#8b5cf6';
const LTR_INPUT = { htmlInput: { dir: 'ltr' as const } };
const REQUEST_KEYS = ['hosting', 'connection_mode', 'project_url', 'host', 'port', 'database', 'username', 'connection_uri'];

type Mode = 'uri' | 'host';

interface Props {
  config: Record<string, string>;
  credentials: Record<string, string>;
  editing: Connector | null;
  patchConfig: (patch: Record<string, string>) => void;
  patchCredentials: (patch: Record<string, string>) => void;
}

/**
 * Connection + table fields of a PostgreSQL / pgvector connector:
 * URI or host/credentials input, Supabase/Neon aware hints, and "Fetch Tables" discovery.
 */
export default function PgVectorConnectionForm({ config, credentials, editing, patchConfig, patchCredentials }: Props) {
  const { t } = useLabels();
  const [mode, setMode] = useState<Mode>(editing ? 'host' : 'uri');
  const [uri, setUri] = useState(() => (editing ? buildPgUri(config) : ''));
  const [uriError, setUriError] = useState<string | null>(null);
  const [uriPlaceholderPassword, setUriPlaceholderPassword] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [discovered, setDiscovered] = useState<PgDiscoverResult | null>(null);
  const [discoverError, setDiscoverError] = useState<string | null>(null);

  const hosting = (config.hosting || PG_DEFAULTS.hosting) as PgHosting;
  const connection = supabaseMode(config); // null unless Hosting = Supabase
  const isHttps = connection === 'https';
  const validation = useMemo(() => validatePgConnection(config), [config]);
  const hasPassword = Boolean(credentials.password);
  const passwordSaved = Boolean(editing && isMasked(credentials.password));
  const apiKeySaved = Boolean(editing && isMasked(credentials.api_key));

  const tables = discovered?.tables ?? [];
  const selectedTable: PgTable | undefined = tables.find((table) => table.name === config.collection);

  /** Copy parsed URI parts into the form; also pre-selects Hosting when the host name gives it away. */
  const applyParsed = (text: string, silent = false) => {
    const parsed = parsePgUri(text);
    const { config: patch, password } = parsedToForm(parsed, silent);
    const detected = detectHosting(parsed.host);
    if (detected && (config.hosting || 'custom') === 'custom') {
      patch.hosting = detected;
      if (detected === 'supabase') patch.connection_mode = 'tcp'; // a PostgreSQL host was pasted
    }
    patchConfig(patch);
    if (password !== undefined) patchCredentials({ password });
    if (!silent) setUriPlaceholderPassword(parsed.passwordPlaceholder);
  };

  const handleConnectionChange = (_: unknown, next: SupabaseMode | null) => {
    if (!next) return;
    setDiscoverError(null);
    setDiscovered(null);
    patchConfig({ connection_mode: next });
  };

  /** Keep what the user typed while editing; tidy it (dashboard URL, /rest/v1 suffix) on blur. */
  const handleProjectUrlBlur = () => {
    const value = (config.project_url || '').trim();
    if (!value) return;
    try {
      patchConfig({ project_url: normalizeProjectUrl(value) });
    } catch {
      /* the validation message already explains it */
    }
  };

  const handleUriChange = (value: string) => {
    setUri(value);
    if (!value.trim()) {
      setUriError(null);
      setUriPlaceholderPassword(false);
      return;
    }
    try {
      applyParsed(value);
      setUriError(null);
    } catch (err) {
      setUriError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleModeChange = (_: unknown, next: Mode | null) => {
    if (!next) return;
    if (next === 'uri') setUri(buildPgUri(config)); // show what the fields currently describe (password stays out of the URI)
    setUriError(null);
    setMode(next);
  };

  /** Host box: a pasted URI fills every field; otherwise remove any scheme / path. */
  const handleHostChange = (value: string) => {
    if (/:\/\/|@/.test(value)) {
      try {
        applyParsed(value, true);
        return;
      } catch {
        /* not a complete URI yet: strip the prefix below */
      }
    }
    patchConfig({ host: value.replace(/^\s*([A-Za-z][A-Za-z0-9+.-]*)?:\/\//, '') });
  };

  const handleHostBlur = () => {
    const value = (config.host || '').trim();
    if (!value) return;
    try {
      const parsed = parsePgUri(value);
      const patch: Record<string, string> = { host: parsed.host };
      if (parsed.port) patch.port = parsed.port;
      const detected = detectHosting(parsed.host);
      if (detected && (config.hosting || 'custom') === 'custom') patch.hosting = detected;
      patchConfig(patch);
    } catch {
      patchConfig({ host: value.replace(/\/+$/, '') });
    }
  };

  const fetchTables = async () => {
    setDiscoverError(null);
    if (isHttps) {
      if (!(config.project_url || '').trim()) {
        setDiscoverError(`${t('connectors.field.project_url')} *`);
        return;
      }
      if (!credentials.api_key) {
        setDiscoverError(t('connectors.pg.err.api_key'));
        return;
      }
    } else if (!(config.host || '').trim()) {
      setDiscoverError(t('connectors.pg.fetch_needs_host'));
      return;
    }
    if (validation.errors.length) {
      setDiscoverError(t(validation.errors[0]));
      return;
    }
    setDiscovering(true);
    try {
      const result = await connectorsApi.discover({
        provider: 'pgvector',
        connector_id: editing?.id,
        config: Object.fromEntries(REQUEST_KEYS.map((key) => [key, config[key] ?? ''])),
        credentials: isHttps ? { api_key: credentials.api_key ?? '' } : { password: credentials.password ?? '' },
      });
      setDiscovered(result);
    } catch (err) {
      setDiscovered(null);
      setDiscoverError(`${t('connectors.pg.fetch_error')}: ${err instanceof Error ? err.message : err}`);
    } finally {
      setDiscovering(false);
    }
  };

  const selectTable = (name: string) => {
    const table = tables.find((candidate) => candidate.name === name);
    const patch: Record<string, string> = { collection: name };
    if (table) {
      const vector = table.vector_columns[0];
      if (vector) {
        patch.vector_column = vector;
        const dims = table.columns.find((column) => column.name === vector)?.dimensions;
        if (dims) patch.dimensions = String(dims);
      }
      const id = table.primary_key[0] ?? (table.columns.some((column) => column.name === 'id') ? 'id' : undefined);
      if (id) patch.id_column = id;
    }
    patchConfig(patch);
  };

  const selectVectorColumn = (name: string) => {
    const dims = selectedTable?.columns.find((column) => column.name === name)?.dimensions;
    patchConfig(dims ? { vector_column: name, dimensions: String(dims) } : { vector_column: name });
  };

  const vectorColumnOptions = selectedTable
    ? (selectedTable.vector_columns.length ? selectedTable.columns.filter((c) => c.is_vector) : selectedTable.columns)
    : [];
  const idColumnOptions = selectedTable
    ? [...selectedTable.columns].sort(
        (a, b) => Number(selectedTable.primary_key.includes(b.name)) - Number(selectedTable.primary_key.includes(a.name)),
      )
    : [];

  const vectorTableCount = tables.filter((table) => table.vector_columns.length > 0).length;
  const tipKey = hosting === 'custom' ? null : `connectors.pg.tip.${hosting}`;

  const renderColumnInput = (
    field: 'vector_column' | 'id_column',
    options: PgTable['columns'],
    onSelect: (name: string) => void,
    primaryKey: string[] = [],
  ) => (
    <Autocomplete
      freeSolo
      size="small"
      options={options.map((column) => column.name)}
      inputValue={config[field] ?? ''}
      onInputChange={(_, value, reason) => {
        if (reason === 'reset' && !value) return;
        patchConfig({ [field]: value });
      }}
      onChange={(_, value, reason) => {
        if (reason === 'selectOption' && value) onSelect(value);
      }}
      renderOption={(props, option) => {
        const column = options.find((candidate) => candidate.name === option);
        return (
          <li {...props} key={option}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 2 }}>
              <span>{option}</span>
              <Box sx={{ display: 'flex', gap: 0.5 }}>
                {primaryKey.includes(option) && <Chip label="PK" size="small" color="primary" variant="outlined" />}
                {column && <Chip label={column.type} size="small" variant="outlined" />}
              </Box>
            </Box>
          </li>
        );
      }}
      renderInput={(params) => (
        <TextField
          {...params}
          label={t(`connectors.field.${field}`)}
          placeholder={field === 'vector_column' ? 'embedding' : 'id'}
          helperText={options.length ? undefined : t('connectors.pg.pick_or_type')}
        />
      )}
    />
  );

  return (
    <>
      {connection && (
        <Grid size={{ xs: 12 }}>
          <ToggleButtonGroup exclusive size="small" fullWidth color="primary" value={connection} onChange={handleConnectionChange}>
            <ToggleButton value="https">{t('connectors.pg.conn_https')}</ToggleButton>
            <ToggleButton value="tcp">{t('connectors.pg.conn_tcp')}</ToggleButton>
          </ToggleButtonGroup>
        </Grid>
      )}

      {isHttps && (
        <>
          <Grid size={{ xs: 12 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.75, color: 'text.secondary' }}>
              <InfoOutlined sx={{ fontSize: 16, mt: '2px' }} />
              <Typography variant="caption">{t('connectors.pg.https_hint')}</Typography>
            </Box>
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField
              fullWidth
              size="small"
              label={`${t('connectors.field.project_url')} *`}
              value={config.project_url ?? ''}
              onChange={(e) => patchConfig({ project_url: e.target.value })}
              onBlur={handleProjectUrlBlur}
              placeholder="https://<project-ref>.supabase.co"
              error={validation.errors.includes('connectors.pg.err.project_url')}
              slotProps={LTR_INPUT}
              autoComplete="off"
            />
          </Grid>
          <Grid size={{ xs: 12, md: 6 }}>
            <TextField
              fullWidth
              size="small"
              type="password"
              autoComplete="new-password"
              label={`${t('connectors.field.service_key')} *`}
              value={credentials.api_key ?? ''}
              onChange={(e) => patchCredentials({ api_key: e.target.value })}
              helperText={apiKeySaved ? t('connectors.credentials_hint') : t('connectors.pg.key_hint')}
              slotProps={LTR_INPUT}
            />
          </Grid>
        </>
      )}

      {!isHttps && (
      <Grid size={{ xs: 12 }}>
        <ToggleButtonGroup exclusive size="small" fullWidth value={mode} onChange={handleModeChange}>
          <ToggleButton value="uri">{t('connectors.pg.mode_uri')}</ToggleButton>
          <ToggleButton value="host">{t('connectors.pg.mode_host')}</ToggleButton>
        </ToggleButtonGroup>
      </Grid>
      )}

      {!isHttps && tipKey && (
        <Grid size={{ xs: 12 }}>
          <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.75, color: 'text.secondary' }}>
            <InfoOutlined sx={{ fontSize: 16, mt: '2px' }} />
            <Typography variant="caption">{t(tipKey)}</Typography>
          </Box>
        </Grid>
      )}

      {isHttps ? null : mode === 'uri' ? (
        <>
          <Grid size={{ xs: 12 }}>
            <TextField
              fullWidth
              size="small"
              label={t('connectors.pg.uri_label')}
              value={uri}
              onChange={(e) => handleUriChange(e.target.value)}
              placeholder="postgresql://user:password@host:5432/postgres"
              error={Boolean(uriError)}
              helperText={uriError ? `${t('connectors.pg.uri_invalid')}: ${uriError}` : t('connectors.pg.uri_help')}
              slotProps={LTR_INPUT}
              autoComplete="off"
            />
          </Grid>
          {uriPlaceholderPassword && (
            <Grid size={{ xs: 12 }}>
              <Alert severity="warning" sx={{ py: 0 }}>
                {t('connectors.pg.uri_placeholder_password')}
              </Alert>
            </Grid>
          )}
          {config.host && !uriError && (
            <Grid size={{ xs: 12 }}>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 0.75 }}>
                <Typography variant="caption" color="text.secondary">
                  {t('connectors.pg.parsed')}:
                </Typography>
                <Chip size="small" variant="outlined" label={`${t('connectors.field.host')}: ${config.host}`} />
                <Chip size="small" variant="outlined" label={`${t('connectors.field.port')}: ${config.port || PG_DEFAULTS.port}`} />
                <Chip size="small" variant="outlined" label={`${t('connectors.field.database')}: ${config.database || PG_DEFAULTS.database}`} />
                {config.username && <Chip size="small" variant="outlined" label={`${t('connectors.field.username')}: ${config.username}`} />}
                <Chip
                  size="small"
                  variant="outlined"
                  color={hasPassword ? 'success' : 'warning'}
                  label={t(passwordSaved ? 'connectors.pg.password_saved' : hasPassword ? 'connectors.pg.password_set' : 'connectors.pg.password_missing')}
                />
              </Box>
            </Grid>
          )}
        </>
      ) : (
        <>
          <Grid size={{ xs: 12, md: 8 }}>
            <TextField
              fullWidth
              size="small"
              label={`${t('connectors.field.host')} *`}
              value={config.host ?? ''}
              onChange={(e) => handleHostChange(e.target.value)}
              onBlur={handleHostBlur}
              placeholder="db.example.com"
              error={validation.errors.includes('connectors.pg.err.host_malformed')}
              helperText={t('connectors.pg.host_hint')}
              slotProps={LTR_INPUT}
            />
          </Grid>
          <Grid size={{ xs: 12, md: 4 }}>
            <TextField
              fullWidth
              size="small"
              label={t('connectors.field.port')}
              value={config.port ?? ''}
              onChange={(e) => patchConfig({ port: e.target.value })}
              placeholder={PG_DEFAULTS.port}
              error={validation.errors.includes('connectors.pg.err.port')}
              slotProps={LTR_INPUT}
            />
          </Grid>
          <Grid size={{ xs: 12, md: 4 }}>
            <TextField
              fullWidth
              size="small"
              label={t('connectors.field.database')}
              value={config.database ?? ''}
              onChange={(e) => patchConfig({ database: e.target.value })}
              placeholder={PG_DEFAULTS.database}
              slotProps={LTR_INPUT}
            />
          </Grid>
          <Grid size={{ xs: 12, md: 4 }}>
            <TextField
              fullWidth
              size="small"
              label={t('connectors.field.username')}
              value={config.username ?? ''}
              onChange={(e) => patchConfig({ username: e.target.value })}
              slotProps={LTR_INPUT}
              autoComplete="off"
            />
          </Grid>
          <Grid size={{ xs: 12, md: 4 }}>
            <TextField
              fullWidth
              size="small"
              type="password"
              autoComplete="new-password"
              label={t('connectors.field.password')}
              value={credentials.password ?? ''}
              onChange={(e) => patchCredentials({ password: e.target.value })}
              helperText={passwordSaved ? t('connectors.credentials_hint') : undefined}
              slotProps={LTR_INPUT}
            />
          </Grid>
        </>
      )}

      {validation.errors.map((key) => (
        <Grid key={key} size={{ xs: 12 }}>
          <Alert severity="error" sx={{ py: 0 }}>
            {t(key)}
          </Alert>
        </Grid>
      ))}
      {validation.warnings.map((key) => (
        <Grid key={key} size={{ xs: 12 }}>
          <Alert severity="warning" sx={{ py: 0 }}>
            {t(key)}
          </Alert>
        </Grid>
      ))}

      <Grid size={{ xs: 12 }}>
        <Divider textAlign="left">
          <Typography variant="overline" color="text.secondary">
            {t('connectors.pg.table_section')}
          </Typography>
        </Divider>
      </Grid>

      <Grid size={{ xs: 12 }}>
        <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
          <Autocomplete
            freeSolo
            fullWidth
            size="small"
            options={tables.map((table) => table.name)}
            inputValue={config.collection ?? ''}
            onInputChange={(_, value, reason) => {
              if (reason === 'reset' && !value) return;
              patchConfig({ collection: value });
            }}
            onChange={(_, value, reason) => {
              if (reason === 'selectOption' && value) selectTable(value);
            }}
            renderOption={(props, option) => {
              const table = tables.find((candidate) => candidate.name === option);
              return (
                <li {...props} key={option}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 2 }}>
                    <span>{option}</span>
                    <Box sx={{ display: 'flex', gap: 0.5 }}>
                      {table?.kind === 'view' && <Chip label="view" size="small" variant="outlined" />}
                      {table && table.vector_columns.length > 0 && (
                        <Chip
                          label={`vector${table.columns.find((c) => c.is_vector)?.dimensions ? `(${table.columns.find((c) => c.is_vector)?.dimensions})` : ''}`}
                          size="small"
                          sx={{ bgcolor: ACCENT, color: '#fff' }}
                        />
                      )}
                    </Box>
                  </Box>
                </li>
              );
            }}
            renderInput={(params) => (
              <TextField
                {...params}
                label={`${t('connectors.field.table')} *`}
                placeholder="documents_v1"
                helperText={tables.length ? t('connectors.pg.pick_or_type') : undefined}
              />
            )}
          />
          <Button
            variant="outlined"
            onClick={fetchTables}
            disabled={discovering}
            startIcon={discovering ? <CircularProgress size={14} color="inherit" /> : <TableChart />}
            sx={{ borderColor: ACCENT, color: ACCENT, whiteSpace: 'nowrap', flexShrink: 0, height: 40 }}
          >
            {t('connectors.pg.fetch_tables')}
          </Button>
        </Box>
      </Grid>

      {discoverError && (
        <Grid size={{ xs: 12 }}>
          <Alert severity="error" onClose={() => setDiscoverError(null)} sx={{ py: 0 }}>
            {discoverError}
          </Alert>
        </Grid>
      )}
      {discovered && (
        <Grid size={{ xs: 12 }}>
          <Alert severity={tables.length ? 'success' : 'warning'} sx={{ py: 0 }}>
            {tables.length
              ? t('connectors.pg.fetch_result').replace('{tables}', String(tables.length)).replace('{vector}', String(vectorTableCount))
              : t('connectors.pg.fetch_none')}
            {discovered.source === 'rest'
              ? ` (${t('connectors.pg.source_rest')}, PostgREST ${String(discovered.server_version).split(' ')[0]})`
              : ` (PostgreSQL ${String(discovered.server_version).split(' ')[0]})`}
            {!discovered.pgvector_available && ` ${t('connectors.pg.no_pgvector')}`}
            {discovered.pgvector_available && !discovered.pgvector_installed && ` ${t('connectors.pg.pgvector_not_installed')}`}
            {discovered.truncated && ` ${t('connectors.pg.truncated')}`}
          </Alert>
        </Grid>
      )}

      <Grid size={{ xs: 12, md: 4 }}>
        {renderColumnInput('vector_column', vectorColumnOptions, selectVectorColumn)}
      </Grid>
      <Grid size={{ xs: 12, md: 4 }}>
        {renderColumnInput(
          'id_column',
          idColumnOptions,
          (name) => patchConfig({ id_column: name }),
          selectedTable?.primary_key,
        )}
      </Grid>
      <Grid size={{ xs: 12, md: 4 }}>
        <TextField
          fullWidth
          size="small"
          type="number"
          label={t('connectors.field.dimensions')}
          value={config.dimensions ?? ''}
          onChange={(e) => patchConfig({ dimensions: e.target.value })}
          placeholder="384"
          helperText={t('connectors.dimensions_hint')}
        />
      </Grid>
    </>
  );
}
