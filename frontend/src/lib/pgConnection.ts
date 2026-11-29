/**
 * PostgreSQL / pgvector connection helpers for the connector form
 * (mirrors backend/vector_pipeline/pgconn.py).
 */

export type PgHosting = 'supabase' | 'neon' | 'aws_rds' | 'custom';

export const PG_HOSTINGS: PgHosting[] = ['supabase', 'neon', 'aws_rds', 'custom'];

export const PG_DEFAULTS = { port: '5432', database: 'postgres', hosting: 'custom' as PgHosting };

export interface ParsedPgUri {
  host: string;
  port: string;
  database: string;
  username: string;
  /** undefined = the URI carries no password */
  password?: string;
  /** The URI contained a "[YOUR-PASSWORD]"-style placeholder instead of a real password */
  passwordPlaceholder: boolean;
}

export class PgUriError extends Error {}

const URI_SCHEMES = ['postgresql', 'postgres'];
const MASKED_PREFIX = '****';
const HOST_PATTERN = /^([A-Za-z0-9]([A-Za-z0-9._-]*[A-Za-z0-9])?|\[[0-9A-Fa-f:.]+\])$/;
const STRUCTURED = /:\/\/|@|\/|\?|#/;

function splitHostPort(text: string): { host: string; port: string } {
  const value = text.trim();
  let host: string;
  let portText = '';
  if (value.startsWith('[')) {
    const end = value.indexOf(']');
    if (end < 0) throw new PgUriError("Invalid host: missing ']' in IPv6 address");
    host = value.slice(1, end);
    const tail = value.slice(end + 1);
    if (tail && !tail.startsWith(':')) throw new PgUriError('Invalid host: unexpected text after the IPv6 address');
    portText = tail.slice(1);
  } else {
    const colons = (value.match(/:/g) || []).length;
    if (colons > 1) throw new PgUriError('Invalid host: IPv6 addresses must be written in [brackets]');
    const index = value.indexOf(':');
    host = index >= 0 ? value.slice(0, index) : value;
    portText = index >= 0 ? value.slice(index + 1) : '';
  }
  host = host.trim();
  if (!host) throw new PgUriError('Host is missing');
  portText = portText.trim();
  if (portText && (!/^\d+$/.test(portText) || Number(portText) < 1 || Number(portText) > 65535)) {
    throw new PgUriError(`Port must be a number between 1 and 65535 (got '${portText}')`);
  }
  return { host, port: portText };
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text; // a literal '%' that is not an escape sequence
  }
}

/**
 * Parse postgresql://user:password@host:5432/db. Everything before the LAST '@' is the user info,
 * so unencoded '@', '#', '/', '?' and ':' in the password do not break parsing.
 */
export function parsePgUri(input: string): ParsedPgUri {
  const text = (input || '').trim();
  if (!text) throw new PgUriError('Connection URI is empty');
  let rest = text;
  const schemeEnd = text.indexOf('://');
  if (schemeEnd >= 0) {
    const scheme = text.slice(0, schemeEnd).toLowerCase();
    if (scheme && !URI_SCHEMES.includes(scheme)) throw new PgUriError(`Unsupported scheme '${scheme}://' - use postgresql://`);
    rest = text.slice(schemeEnd + 3);
  }

  const at = rest.lastIndexOf('@');
  const userInfo = at >= 0 ? rest.slice(0, at) : '';
  let location = rest.slice(at + 1).split('#')[0];
  location = location.split('?')[0];
  const slash = location.indexOf('/');
  const hostPort = slash >= 0 ? location.slice(0, slash) : location;
  const path = slash >= 0 ? location.slice(slash + 1) : '';
  const { host, port } = splitHostPort(hostPort);

  let username = '';
  let password: string | undefined;
  if (userInfo) {
    const colon = userInfo.indexOf(':');
    username = safeDecode(colon >= 0 ? userInfo.slice(0, colon) : userInfo);
    if (colon >= 0) password = safeDecode(userInfo.slice(colon + 1));
  }
  const passwordPlaceholder = password !== undefined && /^\[.*\]$/.test(password);
  if (passwordPlaceholder) password = undefined;

  return { host, port, database: safeDecode(path.replace(/^\/+|\/+$/g, '')), username, password, passwordPlaceholder };
}

/** Host typed by a user: strip "postgresql://", "://", paths, and a trailing slash. */
export function cleanHost(raw: string): string {
  const text = (raw || '').trim();
  if (STRUCTURED.test(text) || (text.match(/:/g) || []).length === 1) {
    try {
      return parsePgUri(text).host;
    } catch {
      /* fall through */
    }
  }
  return text.replace(/^[A-Za-z][A-Za-z0-9+.-]*:\/\//, '').replace(/^:\/\//, '').trim().replace(/\/+$/, '');
}

/** Best guess of the hosting provider from a host name (used to pre-select the Hosting dropdown). */
export function detectHosting(host: string): PgHosting | null {
  const lower = (host || '').toLowerCase();
  if (lower.endsWith('.supabase.com') || lower.endsWith('.supabase.co')) return 'supabase';
  if (lower.endsWith('.neon.tech')) return 'neon';
  if (lower.endsWith('.rds.amazonaws.com')) return 'aws_rds';
  return null;
}

/** Password-free URI for display (the password is kept in the credentials, never shown in the URI). */
export function buildPgUri(config: Record<string, string>): string {
  const host = (config.host || '').trim();
  if (!host) return '';
  const user = config.username ? `${encodeURIComponent(config.username)}@` : '';
  const hostPart = host.includes(':') ? `[${host}]` : host;
  const port = config.port ? `:${config.port}` : '';
  return `postgresql://${user}${hostPart}${port}/${config.database || ''}`;
}

/** Values to copy into the form after a successful parse (password only when the URI carries one). */
export function parsedToForm(
  parsed: ParsedPgUri,
  partial = false,
): { config: Record<string, string>; password?: string } {
  const config: Record<string, string> = { host: parsed.host };
  if (partial) {
    // pasted into the Host box: only touch the parts that were actually included
    if (parsed.port) config.port = parsed.port;
    if (parsed.database) config.database = parsed.database;
    if (parsed.username) config.username = parsed.username;
  } else {
    config.port = parsed.port || PG_DEFAULTS.port;
    config.database = parsed.database || PG_DEFAULTS.database;
    config.username = parsed.username;
  }
  return { config, password: parsed.password };
}

/** For connectors saved with the old single "connection URI" field. A masked password is ignored. */
export function hydrateFromLegacyUri(config: Record<string, string>): Record<string, string> {
  const uri = config.connection_uri;
  if (!uri) return config;
  try {
    const parsed = parsePgUri(uri);
    return {
      ...config,
      host: config.host || parsed.host,
      port: config.port || parsed.port || PG_DEFAULTS.port,
      database: config.database || parsed.database || PG_DEFAULTS.database,
      username: config.username || parsed.username,
    };
  } catch {
    return config;
  }
}

export type SupabaseMode = 'https' | 'tcp';

/**
 * How a Supabase connector reaches the database (null for other hosting):
 *  - https: Supabase REST API on port 443 (works through firewalls that block PostgreSQL ports)
 *  - tcp: direct PostgreSQL connection (5432 / 6543)
 */
export function supabaseMode(config: Record<string, string>): SupabaseMode | null {
  if ((config.hosting || 'custom') !== 'supabase') return null;
  if (config.connection_mode === 'https' || config.connection_mode === 'tcp') return config.connection_mode;
  // saved before the mode existed: HTTPS only when it has a project URL and no TCP host
  return config.project_url && !config.host && !config.connection_uri ? 'https' : 'tcp';
}

const DASHBOARD_PROJECT = /\/project\/([a-z0-9]{10,})/i;

/** https://<ref>.supabase.co from what the user pasted (dashboard URLs and a trailing /rest/v1 are accepted). */
export function normalizeProjectUrl(raw: string): string {
  const text = (raw || '').trim();
  if (!text) throw new PgUriError('Project URL is required');
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    throw new PgUriError('Project URL is malformed');
  }
  const host = url.hostname.toLowerCase();
  if (['supabase.com', 'www.supabase.com', 'app.supabase.com'].includes(host)) {
    const match = DASHBOARD_PROJECT.exec(url.pathname);
    if (!match) throw new PgUriError('That is the Supabase website, not your project');
    return `https://${match[1].toLowerCase()}.supabase.co`;
  }
  const local = host === 'localhost' || host === '127.0.0.1';
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw new PgUriError('Project URL must start with https://');
  if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(host)) throw new PgUriError('Project URL is malformed');
  return url.origin;
}

export interface PgValidation {
  /** Block saving / fetching */
  errors: string[];
  /** Advice only; message keys are translated by the caller */
  warnings: string[];
}

/** Returns translation keys, not text. */
export function validatePgConnection(config: Record<string, string>): PgValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const host = (config.host || '').trim();
  const hosting = (config.hosting || 'custom') as PgHosting;

  if (supabaseMode(config) === 'https') {
    const projectUrl = (config.project_url || '').trim();
    if (projectUrl) {
      try {
        const normalized = normalizeProjectUrl(projectUrl);
        const hostname = new URL(normalized).hostname;
        if (!hostname.endsWith('.supabase.co') && !hostname.endsWith('.supabase.com') && hostname !== 'localhost' && hostname !== '127.0.0.1') {
          warnings.push('connectors.pg.warn.project_url');
        }
      } catch {
        errors.push('connectors.pg.err.project_url');
      }
    }
    return { errors, warnings };
  }

  if (host && !HOST_PATTERN.test(host)) errors.push('connectors.pg.err.host_malformed');
  const port = (config.port || '').trim();
  if (port && (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535)) errors.push('connectors.pg.err.port');

  if (hosting === 'supabase' && host && !errors.length) {
    const lower = host.toLowerCase();
    const supabaseHost = lower.endsWith('.supabase.com') || lower.endsWith('.supabase.co');
    if (!supabaseHost) warnings.push('connectors.pg.warn.supabase_host');
    else if (/^db\.[^.]+\.supabase\.co$/.test(lower)) warnings.push('connectors.pg.warn.supabase_direct');
    else if (lower.includes('.pooler.supabase.com') && !/^postgres\.[^.]+$/.test(config.username || '')) {
      warnings.push('connectors.pg.warn.supabase_user');
    }
  }
  return { errors, warnings };
}

export interface PgColumn {
  name: string;
  type: string;
  is_vector: boolean;
  dimensions: number | null;
}

export interface PgTable {
  schema: string;
  table: string;
  /** Value for the connector's Table field (schema-qualified unless the schema is "public") */
  name: string;
  kind: 'table' | 'view';
  columns: PgColumn[];
  vector_columns: string[];
  primary_key: string[];
}

export interface PgDiscoverResult {
  /** "rest" when the tables were read through the Supabase HTTPS API */
  source?: 'rest';
  server_version: string;
  pgvector_installed: boolean;
  pgvector_available: boolean;
  tables: PgTable[];
  truncated: boolean;
}

export const isMasked = (value: string | undefined): boolean => Boolean(value && value.startsWith(MASKED_PREFIX));
