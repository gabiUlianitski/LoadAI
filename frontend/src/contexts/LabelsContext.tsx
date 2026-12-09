/**
 * Language context: English / Hebrew switch with a small built-in dictionary.
 *
 * Usage:
 *   const { t, language, direction, setLanguage } = useLabels();
 *   <Button>{t('common.save', 'Save')}</Button>
 *
 * Add new strings to DICTIONARY (both languages). Text that is still hard-coded in
 * a page is not affected by the switch.
 */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { UI_DIRECTION } from '../config';
import { disableEnglishTranslation, enableEnglishTranslation } from '../i18n/domTranslator';

export type Language = 'en' | 'he';
export type Direction = 'ltr' | 'rtl';

type Dictionary = Record<string, string>;

const DICTIONARY: Partial<Record<Language, Dictionary>> = {
  en: {
    'app.name': 'LoadAI',
    'app.language_switch': 'English',
    'nav.workflow_builder': 'Workflow Builder',
    'nav.state_flows': 'State Flows',
    'nav.templates': 'Templates',
    'nav.api_registry': 'API Registry',
    'common.save': 'Save',
    'common.cancel': 'Cancel',
    'common.delete': 'Delete',
    'common.refresh': 'Refresh',
    'common.edit': 'Edit',
    'common.duplicate': 'Duplicate',
    'common.add': 'Add',
    'common.close': 'Close',
    'common.run': 'Run',
    'common.search': 'Search',
    'common.optional': 'optional',
    'nav.connectors': 'Connectors',
    'connectors.title': 'Connectors',
    'connectors.subtitle': 'Vector databases, files and storage used by VectorVault™ pipelines',
    'connectors.new': 'New connector',
    'connectors.tab.db': 'Vector DB',
    'connectors.tab.model': 'AI Model',
    'connectors.tab.file': 'Vector File Storage',
    'connectors.tab.rdb': 'Database',
    'connectors.tab.storage': 'File Storage',
    'connectors.empty_hint_generic': 'Create one to describe a connection you can reuse across your flows.',
    'connectors.field.host': 'Host',
    'connectors.field.service_name': 'Service name',
    'connectors.field.schema': 'Schema',
    'connectors.field.directory': 'Folder path',
    'connectors.field.file_pattern': 'File name or mask',
    'connectors.pattern_hint': 'An exact name (data.csv) or a mask (*.csv, report_??.xlsx, **/*.json). Empty = all files.',
    'connectors.status.connected': 'Connected',
    'connectors.status.untested': 'Untested',
    'connectors.status.error': 'Error',
    'connectors.test': 'Test connection',
    'connectors.testing': 'Testing…',
    'connectors.loading': 'Loading…',
    'connectors.empty': 'No connectors in this category yet',
    'connectors.empty_hint': 'Create one to use it in Vector Source, VectorVault Projector and Vector Target nodes.',
    'connectors.load_error': 'Could not load connectors',
    'connectors.dialog.new': 'New connector',
    'connectors.dialog.edit': 'Edit connector',
    'connectors.field.name': 'Name',
    'connectors.field.category': 'Category',
    'connectors.field.provider': 'Provider',
    'connectors.field.connection_uri': 'Connection URI / host',
    'connectors.field.index_host': 'Index host URL',
    'connectors.field.port': 'Port',
    'connectors.field.database': 'Database',
    'connectors.field.username': 'Username',
    'connectors.field.table': 'Table',
    'connectors.field.hosting': 'Hosting',
    'connectors.pg.conn_https': 'HTTPS API (Firewall-Safe, Port 443)',
    'connectors.pg.conn_tcp': 'PostgreSQL TCP URI',
    'connectors.field.project_url': 'Project URL',
    'connectors.field.service_key': 'Service Role / Anon Key',
    'connectors.pg.https_hint': 'Works on Wi-Fi, cellular and corporate networks that block PostgreSQL ports (HTTPS, port 443). Find the URL and key in Supabase > Project Settings > API.',
    'connectors.pg.key_hint': 'A service_role key bypasses Row Level Security; it is stored on the server and shown masked. An anon key only sees rows its policies allow.',
    'connectors.pg.err.project_url': 'Project URL must look like https://<project-ref>.supabase.co',
    'connectors.pg.err.api_key': 'A Service Role / Anon key is required for the HTTPS API.',
    'connectors.pg.warn.project_url': 'This does not look like a Supabase project URL (expected https://<project-ref>.supabase.co).',
    'connectors.pg.source_rest': 'Supabase HTTPS API',
    'connectors.pg.mode_uri': 'Paste Connection URI',
    'connectors.pg.mode_host': 'Host & Credentials',
    'connectors.pg.uri_label': 'Connection URI',
    'connectors.pg.uri_help': 'Special characters in the password (@ # / :) are fine: everything before the last @ is the login.',
    'connectors.pg.uri_invalid': 'Could not read this URI',
    'connectors.pg.uri_placeholder_password': 'Replace [YOUR-PASSWORD] with your real database password',
    'connectors.pg.password_saved': 'Password: saved',
    'connectors.pg.password_set': 'Password: set',
    'connectors.pg.password_missing': 'Password: not set',
    'connectors.pg.parsed': 'Detected from the URI',
    'connectors.pg.host_hint': 'Host name only, without postgresql:// or a path',
    'connectors.pg.hosting.supabase': 'Supabase',
    'connectors.pg.hosting.neon': 'Neon',
    'connectors.pg.hosting.aws_rds': 'AWS RDS',
    'connectors.pg.hosting.custom': 'Custom / Local',
    'connectors.pg.tip.supabase': 'Tip: Use your Supabase Session Pooler URI (aws-0-<region>.pooler.supabase.com) for IPv4 compatibility.',
    'connectors.pg.tip.neon': 'Tip: Use the pooled Neon host (ep-...-pooler.<region>.aws.neon.tech). SSL is enabled automatically.',
    'connectors.pg.tip.aws_rds': 'Tip: RDS needs a security-group rule that allows your IP. SSL is enabled automatically.',
    'connectors.pg.err.host_malformed': 'The host looks malformed. Enter only the host name (for example db.example.com), without postgresql://, user, password or path.',
    'connectors.pg.err.port': 'Port must be a number between 1 and 65535.',
    'connectors.pg.warn.supabase_host': 'This does not look like a Supabase host (expected *.supabase.com or *.supabase.co).',
    'connectors.pg.warn.supabase_direct': 'Direct Supabase hosts (db.<ref>.supabase.co) are IPv6-only. If the connection fails, use the Session Pooler host instead.',
    'connectors.pg.warn.supabase_user': 'Supabase pooler logins use the user postgres.<project-ref>.',
    'connectors.pg.table_section': 'Table & columns',
    'connectors.pg.fetch_tables': 'Fetch Tables',
    'connectors.pg.fetch_needs_host': 'Enter a host (or paste a connection URI) first.',
    'connectors.pg.fetch_result': 'Found {tables} tables, {vector} with vector columns.',
    'connectors.pg.fetch_none': 'Connected, but no tables were found.',
    'connectors.pg.fetch_error': 'Could not fetch tables',
    'connectors.pg.no_pgvector': 'The pgvector extension is not available on this server. On Supabase enable "vector" under Database > Extensions.',
    'connectors.pg.pgvector_not_installed': 'The pgvector extension is available but not enabled yet (CREATE EXTENSION vector).',
    'connectors.pg.pick_or_type': 'Pick from the list or type a custom name',
    'connectors.pg.truncated': 'The table list was truncated; type the name of a table that is missing.',
    'connectors.field.collection': 'Collection',
    'connectors.field.class': 'Class / collection',
    'connectors.field.namespace': 'Namespace',
    'connectors.field.vector_column': 'Vector column',
    'connectors.field.named_vector': 'Named vector',
    'connectors.field.id_column': 'ID column',
    'connectors.field.db_path': 'Database file path',
    'connectors.field.dimensions': 'Dimensions',
    'connectors.field.model_id': 'Model ID',
    'connectors.field.endpoint': 'Inference endpoint',
    'connectors.field.api_key': 'API key',
    'connectors.field.password': 'Password',
    'connectors.field.file_path': 'File path',
    'connectors.field.bucket_uri': 'Bucket URI (s3://bucket/path/file.jsonl)',
    'connectors.field.vector_field': 'Vector field',
    'connectors.field.id_field': 'ID field',
    'connectors.field.region': 'Region',
    'connectors.field.endpoint_url': 'Custom endpoint URL',
    'connectors.field.aws_key': 'AWS access key ID',
    'connectors.field.aws_secret': 'AWS secret access key',
    'connectors.connection': 'Connection',
    'connectors.credentials': 'Credentials',
    'connectors.credentials_hint': 'Saved secrets are shown masked. Leave them unchanged to keep them, or clear a field to remove it.',
    'connectors.dimensions_hint': 'Leave empty to detect automatically on Test connection.',
    'connectors.file_hint': 'Supported formats: .json, .jsonl, .csv, .npy',
    'connectors.save_and_test': 'Save & test',
    'connectors.confirm_delete': 'Delete connector "{name}"?',
    'connectors.saved': 'Connector saved',
    'connectors.deleted': 'Connector deleted',
    'workflow.model_match.info': 'Only {dims}D models are listed (the vector size of {name}).',
    'workflow.model_match.auto': 'Auto-detect',
    'workflow.model_match.auto_dims': 'Auto-detect from the {dims}D source',
    'workflow.model_match.not_set': 'Not set',
    'workflow.model_match.inherit_input': 'From Vector Source: {model} ({dims}D)',
    'workflow.model_match.inherit_output': 'From Vector Target: {model} ({dims}D)',
    'workflow.model_match.none': 'No registered model has {dims}D vectors. Add one on the Embedding Models page.',
    'workflow.model_match.mismatch': '{model} produces {model_dims}D vectors, but the data is {dims}D.',
    'workflow.linked.input.none': 'No Vector Source is connected to this node. Connect one to its input.',
    'workflow.linked.output.none': 'No Vector Target is connected to this node. Connect one to its output.',
    'workflow.linked.input.no_connector': 'The connected Vector Source has no connector yet.',
    'workflow.linked.output.no_connector': 'The connected Vector Target has no connector yet.',
    'workflow.linked.missing': 'The connector chosen in the connected node no longer exists.',
    'nav.embedding_models': 'Embedding Models',
    'models.title': 'Embedding Models',
    'models.subtitle': 'Model schemas and pre-calibrated projection matrices used by VectorVault™ pipelines',
    'models.add': 'Add Model',
    'models.tab.all': 'All models',
    'models.matrices': '{count} projection matrices',
    'models.no_matrix': 'No projection matrix',
    'models.loading': 'Loading models…',
    'models.empty': 'No embedding models registered yet.',
    'models.load_error': 'Could not load models',
    'models.none_available': 'No embedding models registered. Add one on the Embedding Models page.',
    'models.missing_selected': 'The selected model is no longer registered.',
    'models.manage': 'Manage embedding models',
    'models.dialog.new': 'Add Model',
    'models.dialog.edit': 'Edit model',
    'models.field.name': 'Display Name',
    'models.field.model_id': 'Model ID',
    'models.field.provider': 'Provider',
    'models.field.dimensions': 'Dimensions',
    'models.field.notes': 'Notes',
    'models.name_hint': 'Empty = the last part of the model ID',
    'models.model_id_hint': 'Projection matrices are matched on this ID (<source>__to__<target>.npz)',
    'models.error.model_id': 'Model ID is required.',
    'models.error.dimensions': 'Dimensions must be a positive whole number.',
    'models.created': 'Model "{name}" added',
    'models.updated': 'Model "{name}" saved',
    'models.deleted': 'Model "{name}" deleted',
    'models.confirm_delete': 'Delete model "{name}"? Flows that use it will need another model.',
    'connectors.duplicate': 'Duplicate',
    'connectors.duplicated': 'Created "{name}"',
    'connectors.save_error': 'Save failed',
    'connectors.test_error': 'Test failed',
    'connectors.last_tested': 'Last tested',
    'connectors.never_tested': 'Never tested',
    'connectors.name_required': 'Name is required',
    'connectors.select_placeholder': 'Select a connector…',
    'connectors.none_available': 'No matching connectors yet. Create one in the Connectors page.',
    'connectors.manage': 'Manage connectors',
    'connectors.sidebar.nodes': 'Vector nodes',
    'connectors.sidebar.saved': 'Saved connectors',
    'connectors.missing_selected': 'The selected connector no longer exists.',
  },
};

const STORAGE_KEY = 'app_language';
const DIRECTION_OF: Record<Language, Direction> = { en: 'ltr', he: 'rtl' };
const DEFAULT_LANGUAGE: Language = UI_DIRECTION === 'rtl' ? 'he' : 'en';

export interface LabelsApi {
  t: (key: string, fallback?: string) => string;
  language: Language;
  direction: Direction;
  setLanguage: (lang: Language) => void;
}

function readStoredLanguage(): Language {
  const stored = localStorage.getItem(STORAGE_KEY);
  return stored === 'en' || stored === 'he' ? stored : DEFAULT_LANGUAGE;
}

const LabelsContext = createContext<LabelsApi | null>(null);

export function LabelsProvider({ children }: { children: ReactNode }) {
  const language: Language = 'en';
  const setLanguageState = (_: Language) => {};

  const setLanguage = useCallback((lang: Language) => {
    localStorage.setItem(STORAGE_KEY, lang);
    // English-only
  }, []);

  const direction = DIRECTION_OF[language];

  useEffect(() => {
    document.documentElement.dir = direction;
    document.documentElement.lang = language;
  }, [language, direction]);

  // Page bodies contain hard-coded Hebrew; translate it at runtime in English mode.
  // Layout effect => applied before the browser paints (no Hebrew flash).
  useLayoutEffect(() => {
    if (language === 'en') {
      enableEnglishTranslation();
    } else {
      disableEnglishTranslation();
    }
  }, [language]);

  const t = useCallback(
    (key: string, fallback?: string) => DICTIONARY[language][key] || fallback || key,
    [language],
  );

  const value = useMemo<LabelsApi>(
    () => ({ t, language, direction, setLanguage }),
    [t, language, direction, setLanguage],
  );

  return <LabelsContext.Provider value={value}>{children}</LabelsContext.Provider>;
}

export function useLabels(): LabelsApi {
  const ctx = useContext(LabelsContext);
  if (!ctx) {
    throw new Error('useLabels must be used inside <LabelsProvider>');
  }
  return ctx;
}
