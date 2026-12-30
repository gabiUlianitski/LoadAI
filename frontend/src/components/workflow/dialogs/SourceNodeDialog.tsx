import { TextSourceStudioPanel } from './TextSourceStudioPanel';
import { runComponentValidation } from '../componentValidation';
import React, { useEffect, useState } from 'react';
import {
  Box, Button, Checkbox, Chip, CircularProgress, IconButton, MenuItem, Select, TextField, Typography,
} from '@mui/material';
import { LinearProgress } from '@mui/material';
import { Close, HelpOutline, InsertDriveFile, Refresh, Check, Storage, Message, AutoFixHigh } from '@mui/icons-material';
import SourceNodeHelpModal from './SourceNodeHelpModal';
import ConnectorSelect from '../panels/ConnectorSelect';
import JsonPathBuilderModal from './JsonPathBuilderModal';
import FilenameRegexBuilderModal from './FilenameRegexBuilderModal';
import { JsonSourceStudioPanel } from '../panels/JsonSourceStudioPanel';
import { CsvSourceStudioPanel } from '../panels/CsvSourceStudioPanel';
import { SqlFilterBuilderPanel } from '../panels/SqlFilterBuilderPanel';
import { Connector, ConnectorCategory, connectorsApi } from '../../../lib/connectors';
import { API_BASE_URL } from '../../../config';

interface WorkflowNode { id: string; type: string; x: number; y: number; config: Record<string, any>; }
interface ParsedField { name: string; type: string; sample?: string; }
interface SourceNodeDialogProps {
  node: WorkflowNode;
  component: any;
  onSave: (config: Record<string, any>) => void;
  onClose: () => void;
}

function inferType(val: any): string {
  if (val === null || val === undefined) return 'string';
  if (Array.isArray(val)) return 'array';
  if (typeof val === 'object') return 'object';
  if (typeof val === 'boolean') return 'boolean';
  if (typeof val === 'number') return 'number';
  return 'string';
}

function extractFieldsFromRecord(rec: Record<string, any>): ParsedField[] {
  return Object.entries(rec || {}).map(([k, v]) => ({
    name: k,
    type: inferType(v),
    sample: v !== null && v !== undefined ? String(typeof v === 'object' ? JSON.stringify(v) : v).slice(0, 60) : '',
  }));
}

export default function SourceNodeDialog({ node, component, onSave, onClose }: SourceNodeDialogProps) {
  const [helpOpen, setHelpOpen] = React.useState(false);
  const [config, setConfig] = useState<Record<string, any>>({
    node_name: (node.config || {}).node_name || component?.name || 'Source',
    connector_id: (node.config || {}).connector_id || '',
    source_file: (node.config || {}).source_file || '',
    root_path: (node.config || {}).root_path || '',
    table_name: (node.config || {}).table_name || '',
    sql_query: (node.config || {}).sql_query || '',
    topic_name: (node.config || {}).topic_name || '',
    max_records: (node.config || {}).max_records ?? 0,
    parsed_fields: (node.config || {}).parsed_fields || [],
    selected_fields: (node.config || {}).selected_fields || [],
    ...node.config,
  });
  const [connectorMeta, setConnectorMeta] = useState<Connector | null>(null);
  const [loadingConnector, setLoadingConnector] = useState(false);
  const [detectingFields, setDetectingFields] = useState(false);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [regexBuilderOpen, setRegexBuilderOpen] = useState(false);
  const [availableJsonFiles, setAvailableJsonFiles] = useState<string[]>([]);
  useEffect(() => {
    const cid = String(config.connector_id || '').trim();
    if (!cid || !connectorMeta) {
      setAvailableJsonFiles([]);
      return;
    }
    const fpSingle = String((connectorMeta?.config as any)?.file_path || '').trim();
    if (fpSingle) {
      const base = fpSingle.split(/[\\/]/).pop() || fpSingle;
      setAvailableJsonFiles([base]);
      return;
    }
    let cancelled = false;
    fetch(`${API_BASE_URL}/api/filesystem/connector-files/${encodeURIComponent(cid)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        const raw = Array.isArray(data.files) ? data.files : Array.isArray(data) ? data : [];
        const files = raw.map((f: any) => (typeof f === 'string' ? f : String(f?.name || ''))).filter(Boolean);
        setAvailableJsonFiles(files);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [config.connector_id, connectorMeta]);
  const [sampleJsonRecords, setSampleJsonRecords] = useState<any[]>([]);
  const [csvStats, setCsvStats] = useState<{ total_parsed?: number; skipped_rows?: number; ragged_rows?: number; warnings?: string[] } | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ text: string; error?: boolean } | null>(null);
  useEffect(() => { setStatusMsg(null); }, [config.source_file]);
  const [dbTables, setDbTables] = useState<any[]>([]);
  const [loadingDbTables, setLoadingDbTables] = useState(false);
  const [dbSourceMode, setDbSourceMode] = useState<'table' | 'sql'>((node.config || {}).sql_query ? 'sql' : 'table');
  const [activeTab, setActiveTab] = useState<'basic' | 'advanced'>('basic');
  const [pdfSubTab, setPdfSubTab] = useState<'fields' | 'samples'>('fields');

  const fetchDbTables = React.useCallback((conn: Connector | null) => {
    if (!conn || !['rdb', 'db'].includes(String(conn.category || '').toLowerCase())) {
      setDbTables([]);
      return;
    }
    setLoadingDbTables(true);
    connectorsApi.discover({
      provider: conn.provider,
      connector_id: conn.id,
      config: conn.config || {},
    }).then((res: any) => {
      setDbTables(Array.isArray(res?.tables) ? res.tables : []);
    }).catch(() => {
      setDbTables([]);
    }).finally(() => {
      setLoadingDbTables(false);
    });
  }, []);

  useEffect(() => {
    fetchDbTables(connectorMeta);
  }, [connectorMeta, fetchDbTables]);

  const allowedCategories: ConnectorCategory[] =
    node.type === 'rdb-source' ? ['rdb', 'db'] : node.type === 'file-source' ? ['file', 'storage'] : ['file', 'storage', 'rdb', 'db', 'integrations'];

  useEffect(() => {
    if (!config.connector_id) { setConnectorMeta(null); return; }
    let cancelled = false;
    setLoadingConnector(true);
    connectorsApi.list().then((list) => {
      if (cancelled) return;
      const found = list.find((c) => c.id === config.connector_id) || null;
      setConnectorMeta(found);
      if (found) {
        const cat = String(found.category || '').toLowerCase();
        const cc = found.config || {};
        const nextSrc = cat === 'file' || cat === 'storage' ? 'file' : cat === 'rdb' || cat === 'db' ? 'db' : 'message';
        const resolvedFmt = (String(cc.file_format || '').toLowerCase() === 'pdf' || String(cc.file_pattern || cc.file_path || cc.filename || '').toLowerCase().endsWith('.pdf'))
          ? 'pdf'
          : (cc.file_format || (found.provider === 'csv' ? 'csv' : found.provider === 'json_jsonl' ? 'json' : 'auto'));
        setConfig((prev) => ({
          ...prev,
          input_source: nextSrc,
          source_file: prev.source_file || cc.file_pattern || cc.filename || '',
          encoding: cc.encoding || prev.encoding || 'utf-8-sig',
          file_format: resolvedFmt,
          pdf_mode: prev.pdf_mode || cc.pdf_mode || 'per_page',
          json_parser: prev.json_parser || cc.json_parser || 'auto',
          input_delimiter: cc.delimiter || prev.input_delimiter || ',',
        }));
      }
    }).catch(() => {}).finally(() => { if (!cancelled) setLoadingConnector(false); });
    return () => { cancelled = true; };
  }, [config.connector_id]);

  const cat = String(connectorMeta?.category || (node.type === 'rdb-source' ? 'rdb' : 'file')).toLowerCase();
  const isFileOrStorage = cat === 'file' || cat === 'storage';
  const isDatabase = cat === 'rdb' || cat === 'db';
  const isMessage = !isFileOrStorage && !isDatabase;
  const cc = connectorMeta?.config || {};
  const rawFormat = String(cc.file_format || (connectorMeta?.provider === 'csv' ? 'csv' : 'json')).toLowerCase();
  const connPatternLower = String(cc.file_pattern || cc.file_path || cc.filename || '').trim().toLowerCase();
  const srcFileLower = String(config.source_file || '').trim().toLowerCase();
  const isPdfFormat = rawFormat === 'pdf' || srcFileLower.endsWith('.pdf') || (rawFormat === 'auto' && connPatternLower.endsWith('.pdf'));
  const isTxtFormat = !isPdfFormat && (rawFormat === 'txt' || srcFileLower.endsWith('.txt') || srcFileLower.endsWith('.md') || srcFileLower.endsWith('.log') || (rawFormat === 'auto' && (connPatternLower.endsWith('.txt') || connPatternLower.endsWith('.md') || connPatternLower.endsWith('.log'))));
  const fileFormat = isPdfFormat ? 'pdf' : isTxtFormat ? 'txt' : rawFormat;
  const isJsonFormat = !isPdfFormat && !isTxtFormat && (fileFormat === 'json' || fileFormat === 'jsonl' || fileFormat === 'auto');
  const jsonParser = String(config.json_parser || cc.json_parser || 'auto').toLowerCase();
  const pdfMode = String(config.pdf_mode || cc.pdf_mode || 'per_page').toLowerCase();

  const rootLabel = jsonParser === 'jsonata' ? 'JSONata Query Expression (optional)' : jsonParser === 'ijson' ? 'ijson Stream Prefix (optional)' : 'JSON Root Path (optional)';
  const rootPlaceholder = jsonParser === 'jsonata' ? 'e.g. payload.orders[amount > 0]' : jsonParser === 'ijson' ? 'e.g. records.item or item' : 'e.g. records or payload.items';

  const [pdfHasMore, setPdfHasMore] = useState(false);
  const [loadingMorePdf, setLoadingMorePdf] = useState(false);

  const handleDetectSchema = async (overrideFile?: string, appendNextPdf = false) => {
    setStatusMsg(null);
    if (!connectorMeta) { setStatusMsg({ text: 'Select a connector first.', error: true }); return; }
    if (isFileOrStorage) {
      const fileName = String(overrideFile || config.file_pattern || config.filename || config.source_file || '').trim();
      if (!fileName && !cc.file_path) {
        setStatusMsg({ text: 'Enter a File Name, Glob Mask (e.g. *.json), or Regex (re:...) first.', error: true });
        return;
      }
      setDetectingFields(true);
      try {
        if (isJsonFormat) {
          const res = await fetch(`${API_BASE_URL}/api/filesystem/json-structure/${encodeURIComponent(connectorMeta.id)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              file_name: fileName,
              json_parser: jsonParser,
              root_path: config.root_path || '',
            }),
          });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            setStatusMsg({ text: err.detail || 'Could not preview fields from sample file.', error: true });
            return;
          }
          const data = await res.json();
          setAvailableJsonFiles(Array.isArray(data.available_files) ? data.available_files : []);
          setSampleJsonRecords(Array.isArray(data.records) ? data.records : []);
          const firstRow = Array.isArray(data.records) && data.records.length > 0 ? data.records[0] : null;
          if (firstRow && typeof firstRow === 'object') {
            const fields = extractFieldsFromRecord(firstRow);
            const names = fields.map((f) => f.name);
            setConfig((prev) => ({ ...prev, parsed_fields: fields, selected_fields: names, in_fields: names, output_fields: names }));
            setStatusMsg({ text: `Detected ${fields.length} field(s) from ${data.file_name || fileName || 'sample file'}.` });
          } else {
            setStatusMsg({ text: 'No records matched the current path/filter expression.', error: true });
          }
        } else if (isPdfFormat) {
          const nextOffset = appendNextPdf ? sampleJsonRecords.length : 0;
          if (appendNextPdf) setLoadingMorePdf(true);
          const res = await fetch(`${API_BASE_URL}/api/filesystem/connector-preview/${encodeURIComponent(connectorMeta.id)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              limit: 20,
              offset: nextOffset,
              file_name: fileName || undefined,
              pdf_options: {
                pdf_mode: pdfMode,
                page_range: config.page_range || 'all',
                skip_empty_pages: config.skip_empty_pages !== false,
                include_metadata: config.include_metadata !== false,
                strip_headers_footers: config.strip_headers_footers !== false,
                extract_sections: config.extract_sections !== false,
                skip_toc_pages: Boolean(config.skip_toc_pages),
              },
            }),
          });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            setStatusMsg({ text: err.detail || 'Could not preview PDF file from connector.', error: true });
            return;
          }
          const data = await res.json();
          const sRows = Array.isArray(data.sample_rows) ? data.sample_rows : (Array.isArray(data.rows) ? data.rows : []);
          const combinedRows = appendNextPdf ? [...sampleJsonRecords, ...sRows] : sRows;
          setSampleJsonRecords(combinedRows);
          setPdfHasMore(Boolean(data.has_more));
          const firstRow = sRows.length > 0 ? sRows[0] : null;
          const includeMeta = config.include_metadata !== false;
          const pdfFields: ParsedField[] = [
            { name: 'text', type: 'string', sample: firstRow?.text ? String(firstRow.text).slice(0, 80) : 'Extracted PDF text' },
          ];
          if (includeMeta) {
            if (pdfMode !== 'full_document') {
              pdfFields.push({ name: 'page', type: 'number', sample: firstRow?.page ?? 1 });
              pdfFields.push({ name: 'page_label', type: 'string', sample: 'Page 1' });
            }
            if (pdfMode === 'paragraphs') pdfFields.push({ name: 'chunk_index', type: 'number', sample: '0' });
            if (config.strip_headers_footers !== false) {
              pdfFields.push({ name: 'header', type: 'string', sample: 'Running header' });
              pdfFields.push({ name: 'footer', type: 'string', sample: 'Running footer' });
            }
            if (config.extract_sections !== false) {
              pdfFields.push({ name: 'section', type: 'string', sample: '1.1 Overview' });
            }
            pdfFields.push({ name: 'total_pages', type: 'number', sample: firstRow?.total_pages ?? 1 });
            pdfFields.push({ name: 'source_file', type: 'string', sample: data.fileName || fileName || 'document.pdf' });
          }
          const names = pdfFields.map((f) => f.name);
          setConfig((prev) => ({
            ...prev,
            file_format: 'pdf',
            pdf_mode: pdfMode,
            parsed_fields: pdfFields,
            selected_fields: names,
            in_fields: names,
            output_fields: names,
          }));
          setStatusMsg({ text: `Detected ${pdfFields.length} PDF field(s) from ${data.fileName || fileName || 'PDF document'}.` });
        } else if (isTxtFormat) {
          const nextOffset = appendNextPdf ? sampleJsonRecords.length : 0;
          if (appendNextPdf) setLoadingMorePdf(true);
          const res = await fetch(`${API_BASE_URL}/api/filesystem/connector-preview/${encodeURIComponent(connectorMeta.id)}`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              limit: 20, offset: nextOffset, file_name: fileName || config.source_file || undefined,
              text_options: { text_mode: config.text_mode, encoding: config.encoding, skip_leading_lines: config.skip_leading_lines ?? 0, skip_empty_lines: config.skip_empty_lines !== false, trim_whitespace: config.trim_whitespace !== false, strip_frontmatter: config.strip_frontmatter !== false, include_metadata: config.include_metadata !== false, chunk_size: config.chunk_size ?? 1000, chunk_overlap: config.chunk_overlap ?? 150, log_levels: config.log_levels || 'ALL', regex_filter: config.regex_filter || '', regex_mode: config.regex_mode || 'include' },
            }),
          });
          if (!res.ok) { const err = await res.json().catch(() => ({})); setStatusMsg({ text: err.detail || 'Could not preview text file.', error: true }); return; }
          const data = await res.json();
          const sRows = Array.isArray(data.sample_rows) ? data.sample_rows : (Array.isArray(data.rows) ? data.rows : []);
          const combinedRows = appendNextPdf ? [...sampleJsonRecords, ...sRows] : sRows;
          setSampleJsonRecords(combinedRows);
          setPdfHasMore(Boolean(data.has_more));
          const firstRow = combinedRows.length > 0 ? combinedRows[0] : null;
          const fields = firstRow && typeof firstRow === 'object' ? extractFieldsFromRecord(firstRow) : [];
          if (fields.length > 0) {
            const names = fields.map((f: ParsedField) => f.name);
            setConfig((prev) => ({ ...prev, parsed_fields: fields, selected_fields: names, in_fields: names, output_fields: names }));
            setStatusMsg({ text: `Detected ${fields.length} field(s) from ${data.file_name || fileName || 'text file'}.` });
          } else { setStatusMsg({ text: 'No records matched the current text/log filter settings.', error: true }); }
        } else {
          const res = await fetch(`${API_BASE_URL}/api/filesystem/connector-preview/${encodeURIComponent(connectorMeta.id)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              limit: 8,
              file_name: fileName || config.source_file || undefined,
              csv_options: {
                override_connector: true,
                has_header: config.csv_has_header,
                custom_headers: config.csv_custom_headers,
                delimiter: config.csv_delimiter,
                encoding: config.csv_encoding,
                quotechar: config.csv_quotechar,
                escapechar: config.csv_escapechar,
                skip_rows: config.csv_skip_rows,
                skip_empty_lines: config.csv_skip_empty_lines,
                trim_whitespace: config.csv_trim_whitespace,
                comment_char: config.csv_comment_char,
                bad_line_mode: config.csv_bad_line_mode,
                decimal_separator: config.csv_decimal_separator,
                null_tokens: config.csv_null_tokens,
              },
            }),
          });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            setStatusMsg({ text: err.detail || 'Could not preview fields from connector.', error: true });
            return;
          }
          const data = await res.json();
          const sRows = Array.isArray(data.sample_rows) ? data.sample_rows : (Array.isArray(data.rows) ? data.rows : []);
          setSampleJsonRecords(sRows);
          setCsvStats(data.csv_stats || null);
          const firstRow = sRows.length > 0 ? sRows[0] : null;
          const fields = firstRow && typeof firstRow === 'object'
            ? extractFieldsFromRecord(firstRow)
            : Array.isArray(data.columns)
              ? data.columns.map((c: any) => ({ name: String(c.name), type: 'string', sample: c.sample ?? '' }))
              : [];
          if (fields.length > 0) {
            const names = fields.map((f: ParsedField) => f.name);
            setConfig((prev) => ({ ...prev, _parsed_fields: fields, parsed_fields: fields, selected_fields: names, in_fields: names, output_fields: names }));
            setStatusMsg({ text: `Detected ${fields.length} field(s) from ${data.fileName || fileName || 'connector'}.` });
          } else {
            setStatusMsg({ text: 'No fields detected in sample file.', error: true });
          }
        }
      } catch (e: any) {
        setStatusMsg({ text: e?.message || 'Error previewing fields.', error: true });
      } finally {
        setDetectingFields(false);
        setLoadingMorePdf(false);
      }
    }
  };

  const parsedFields: ParsedField[] = Array.isArray(config.parsed_fields) ? config.parsed_fields : [];
  const selectedFields: string[] = Array.isArray(config.selected_fields) ? config.selected_fields : [];
  const toggleField = (name: string) => setConfig({ ...config, selected_fields: selectedFields.includes(name) ? selectedFields.filter((f) => f !== name) : [...selectedFields, name] });

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', maxHeight: '88vh', bgcolor: '#131526', color: '#f8fafc', WebkitFontSmoothing: 'antialiased', MozOsxFontSmoothing: 'grayscale' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 2.5, py: 1.5, borderBottom: '1px solid #2d2d4a', bgcolor: '#1a1a2e', flexShrink: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
          {isDatabase ? <Storage sx={{ color: '#60a5fa' }} /> : isMessage ? <Message sx={{ color: '#f472b6' }} /> : <InsertDriveFile sx={{ color: '#34d399' }} />}
          <Box>
            <Typography sx={{ fontSize: 16, fontWeight: 600 }}>{component?.name || 'Source Component'}</Typography>
            <Typography sx={{ fontSize: 12.5, color: '#cbd5e1' }}>Inherits connection & format settings from the selected connector</Typography>
          </Box>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <IconButton
            onClick={() => setHelpOpen(true)}
            size="small"
            title="Open File / Storage Source User Guide"
            sx={{
              color: '#a5b4fc',
              border: '1px solid rgba(165, 180, 252, 0.35)',
              bgcolor: 'rgba(99, 102, 241, 0.14)',
              '&:hover': { bgcolor: 'rgba(99, 102, 241, 0.28)', color: '#ffffff' },
            }}
          >
            <HelpOutline fontSize="small" />
          </IconButton>
          <IconButton onClick={onClose} size="small" sx={{ color: '#94a3b8' }}><Close /></IconButton>
        </Box>
      </Box>

      {connectorMeta && (
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', borderBottom: '1px solid #2d2d4a', bgcolor: '#17172b', flexShrink: 0 }}>
          {([
            { id: 'basic' as const, label: 'General' },
            { id: 'advanced' as const, label: isDatabase ? 'Table & Query' : isMessage ? 'Stream & Schema' : isJsonFormat ? 'JSON Settings' : fileFormat === 'csv' ? 'CSV Settings' : isPdfFormat ? 'PDF Settings' : `${fileFormat.toUpperCase()} Settings` },
          ]).map((t) => {
            const active = activeTab === t.id;
            const badge = t.id === 'advanced' ? (isDatabase && String(config.sql_filter || '').trim() ? 'Filter Active' : selectedFields.length > 0 ? `${selectedFields.length} fields` : '') : '';
            return (
              <Box key={t.id} onClick={() => {
                  setActiveTab(t.id);
                }} sx={{ py: 1.25, textAlign: 'center', cursor: 'pointer', fontSize: 13.5, fontWeight: 700, color: active ? '#a5b4fc' : '#94a3b8', borderBottom: active ? '2.5px solid #818cf8' : '2.5px solid transparent', bgcolor: active ? 'rgba(99, 102, 241, 0.08)' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1 }}>
                <span>{t.label}</span>
                {badge && <Chip size="small" label={badge} sx={{ height: 18, fontSize: 10, bgcolor: 'rgba(16,185,129,0.18)', color: '#6ee7b7', fontWeight: 700 }} />}
              </Box>
            );
          })}
        </Box>
      )}

      <Box sx={{ height: '72vh', overflowY: 'auto', overflowX: 'hidden', p: 2.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
        {activeTab === 'advanced' && isDatabase ? (
          <SqlFilterBuilderPanel
            connectorId={config.connector_id || ''}
            tableName={config.table_name || ''}
            sqlQuery={config.sql_query || ''}
            sqlFilter={config.sql_filter || ''}
            columns={parsedFields}
            onChangeFilter={(val) => setConfig((prev) => ({ ...prev, sql_filter: val }))}
          />
        ) : (<>
        <Box sx={{ display: (!connectorMeta || activeTab === 'basic') ? 'flex' : 'none', flexDirection: 'column', gap: 1.75, p: 2.25, bgcolor: '#181b30', borderRadius: 2.5, border: '1px solid #313558' }}>
          <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
            <Box sx={{ flex: 1, minWidth: 220 }}>
              <Typography sx={{ fontSize: 13, color: '#f8fafc', mb: 0.7, fontWeight: 600 }}>Node Name <span style={{ color: '#ef4444' }}>*</span></Typography>
              <TextField fullWidth size="small" placeholder="e.g. Load Customer Orders" value={config.node_name || ''} onChange={(e) => setConfig({ ...config, node_name: e.target.value })} sx={{ '& .MuiOutlinedInput-root': { height: 40, bgcolor: '#0e101f', color: '#ffffff', fontSize: 13.5, borderRadius: 2, '& fieldset': { borderColor: '#35385c' } } }} />
            </Box>
            <Box sx={{ flex: 1.6, minWidth: 260 }}>
              <Typography sx={{ fontSize: 13, color: '#f8fafc', mb: 0.7, fontWeight: 600 }}>Connector <span style={{ color: '#ef4444' }}>*</span></Typography>
              <ConnectorSelect value={config.connector_id || ''} categories={allowedCategories} onChange={(id) => setConfig({ ...config, connector_id: id })} sx={{ height: 40, bgcolor: '#0e101f', color: '#ffffff', fontSize: 13.5, borderRadius: 2, '& fieldset': { borderColor: '#35385c' } }} />
            </Box>
          </Box>

          {connectorMeta && (
            <Box sx={{ px: 1.75, py: 1.15, bgcolor: '#101222', borderRadius: 2, border: '1px solid #2c3052', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1.5 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap', minWidth: 0, flex: 1 }}>
                <Chip size="small" label={connectorMeta.provider_label || connectorMeta.provider} sx={{ height: 24, bgcolor: 'rgba(99,102,241,0.22)', color: '#c7d2fe', fontWeight: 700, fontSize: 11.5, border: '1px solid rgba(129,140,248,0.35)' }} />
                {(cc.directory || cc.file_path) && (
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                    <Typography sx={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#94a3b8' }}>Path:</Typography>
                    <Typography sx={{ fontSize: 13, color: '#f1f5f9', fontFamily: 'monospace', fontWeight: 500, wordBreak: 'break-all' }}>{cc.directory || cc.file_path}</Typography>
                  </Box>
                )}
                {cc.host && (
                  <Typography sx={{ fontSize: 13, color: '#f1f5f9', fontFamily: 'monospace' }}>
                    {cc.host}{cc.database ? ` / ${cc.database}` : ''}
                  </Typography>
                )}
              </Box>
              {isFileOrStorage && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                  <Chip size="small" label={fileFormat.toUpperCase()} sx={{ height: 23, bgcolor: '#1e223d', color: '#a5b4fc', fontSize: 11.5, fontWeight: 700 }} />
                  {!isPdfFormat && (
                    <Chip size="small" label={String(cc.encoding || 'utf-8-sig').toUpperCase()} sx={{ height: 23, bgcolor: '#1e223d', color: '#cbd5e1', fontSize: 11.5, fontWeight: 600 }} />
                  )}
                  {fileFormat === 'csv' && (
                    <Chip size="small" label={`Delim: ${cc.delimiter === '\t' ? 'Tab' : cc.delimiter || ','}`} sx={{ height: 23, bgcolor: '#1e223d', color: '#6ee7b7', fontSize: 11.5, fontWeight: 600 }} />
                  )}
                </Box>
              )}
            </Box>
          )}
        </Box>

        {loadingConnector && <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: '#cbd5e1', fontSize: 13.5 }}><CircularProgress size={16} /> Loading connector definitions...</Box>}

        <FilenameRegexBuilderModal
          open={regexBuilderOpen}
          onClose={() => setRegexBuilderOpen(false)}
          initialValue={config.source_file || ''}
          defaultSample={availableJsonFiles[0] || ''}
          availableFiles={availableJsonFiles}
          connectorId={String(config.connector_id || '')}
          folderPath={String(cc.directory || cc.folder_path || cc.base_path || cc.file_path || config.folder_path || config.directory || '')}
          prefixTag="re:"
          applyLabel="Apply Regex to Source File"
          onApply={(formatted) => { setStatusMsg(null); setConfig((prev) => ({ ...prev, source_file: formatted })); if (isJsonFormat) handleDetectSchema(formatted); }}
        />

        {connectorMeta && isFileOrStorage && (activeTab === 'basic' || isJsonFormat) && (
          <JsonSourceStudioPanel
            section={activeTab === 'basic' ? 'general' : 'details'}
            config={config}
            setConfig={setConfig}
            jsonParser={jsonParser}
            availableFiles={availableJsonFiles}
            sampleRecords={sampleJsonRecords}
            detectingFields={detectingFields}
            statusMsg={statusMsg}
            onDetectSchema={handleDetectSchema}
            onOpenRegexBuilder={() => setRegexBuilderOpen(true)}
            onOpenTreeBuilder={() => setBuilderOpen(true)}
          />
        )}

        {connectorMeta && isFileOrStorage && isTxtFormat && activeTab !== 'basic' && (
          <TextSourceStudioPanel config={config} setConfig={setConfig} sampleRows={sampleJsonRecords} detectingFields={detectingFields} loadingMore={loadingMorePdf} hasMore={pdfHasMore} statusMsg={statusMsg} onPreview={(appendNext = false) => handleDetectSchema(config.file_pattern || config.filename || config.source_file, appendNext)} />
        )}

        {connectorMeta && isFileOrStorage && !isJsonFormat && !isPdfFormat && !isTxtFormat && activeTab !== 'basic' && (
          <CsvSourceStudioPanel
            config={config}
            setConfig={setConfig}
            connectorConfig={connectorMeta.config || {}}
            sampleRows={sampleJsonRecords}
            csvStats={csvStats}
            detectingFields={detectingFields}
            statusMsg={statusMsg}
            onPreviewCsv={() => handleDetectSchema(config.file_pattern || config.filename || config.source_file)}
          />
        )}

        {connectorMeta && isFileOrStorage && isPdfFormat && activeTab !== 'basic' && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            {isPdfFormat && (
              <Box sx={{ p: 1.75, bgcolor: '#20203a', borderRadius: 1.5, border: '1px solid #ec4899', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
                  <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: '#f9a8d4' }}>PDF Extraction Settings</Typography>
                  <Chip size="small" label="Outputs: text, page, page_label, header, footer, section, total_pages, source_file" sx={{ bgcolor: 'rgba(236, 72, 153, 0.16)', color: '#fbcfe8', fontSize: 11 }} />
                </Box>
                <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
                  <Box sx={{ flex: 1.3, minWidth: 220 }}>
                    <Typography sx={{ fontSize: 12, color: '#cbd5e1', mb: 0.5 }}>Extraction Granularity</Typography>
                    <Select
                      fullWidth
                      size="small"
                      value={pdfMode}
                      onChange={(e) => setConfig({ ...config, file_format: 'pdf', pdf_mode: String(e.target.value) })}
                      sx={{ bgcolor: '#141424', color: '#f8fafc', fontSize: 13, '& .MuiOutlinedInput-notchedOutline': { borderColor: '#3a3a5a' }, '& .MuiSvgIcon-root': { color: '#f9a8d4' } }}
                    >
                      <MenuItem value="per_page">Per Page (1 record per page)</MenuItem>
                      <MenuItem value="full_document">Full Document (1 record per PDF)</MenuItem>
                      <MenuItem value="paragraphs">Chunked / Paragraphs</MenuItem>
                    </Select>
                  </Box>
                  <Box sx={{ flex: 1, minWidth: 180 }}>
                    <Typography sx={{ fontSize: 12, color: '#cbd5e1', mb: 0.5 }}>Page Range (all or e.g. 1-5, 8)</Typography>
                    <TextField
                      fullWidth
                      size="small"
                      placeholder="all"
                      value={config.page_range || 'all'}
                      onChange={(e) => setConfig({ ...config, file_format: 'pdf', page_range: e.target.value })}
                      sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#141424', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } } }}
                    />
                  </Box>
                </Box>
                <Box sx={{ display: 'flex', gap: 2.5, flexWrap: 'wrap', alignItems: 'center' }}>
                  <Box onClick={() => setConfig({ ...config, file_format: 'pdf', skip_empty_pages: config.skip_empty_pages === false })} sx={{ display: 'flex', alignItems: 'center', gap: 1, cursor: 'pointer', userSelect: 'none' }}>
                    <Checkbox checked={config.skip_empty_pages !== false} size="small" sx={{ p: 0.25, color: '#f472b6', '&.Mui-checked': { color: '#ec4899' } }} />
                    <Typography sx={{ fontSize: 12.5, color: '#e2e8f0' }}>Skip blank / empty pages</Typography>
                  </Box>
                  <Box onClick={() => setConfig({ ...config, file_format: 'pdf', include_metadata: config.include_metadata === false })} sx={{ display: 'flex', alignItems: 'center', gap: 1, cursor: 'pointer', userSelect: 'none' }}>
                    <Checkbox checked={config.include_metadata !== false} size="small" sx={{ p: 0.25, color: '#f472b6', '&.Mui-checked': { color: '#ec4899' } }} />
                    <Typography sx={{ fontSize: 12.5, color: '#e2e8f0' }}>Include metadata (page, total_pages, source_file)</Typography>
                  </Box>
                  <Box onClick={() => setConfig({ ...config, file_format: 'pdf', strip_headers_footers: config.strip_headers_footers === false })} sx={{ display: 'flex', alignItems: 'center', gap: 1, cursor: 'pointer', userSelect: 'none' }}>
                    <Checkbox checked={config.strip_headers_footers !== false} size="small" sx={{ p: 0.25, color: '#f472b6', '&.Mui-checked': { color: '#ec4899' } }} />
                    <Typography sx={{ fontSize: 12.5, color: '#e2e8f0' }}>Extract &amp; strip repeating headers / footers into separate fields</Typography>
                  </Box>
                  <Box onClick={() => setConfig({ ...config, file_format: 'pdf', extract_sections: config.extract_sections === false })} sx={{ display: 'flex', alignItems: 'center', gap: 1, cursor: 'pointer', userSelect: 'none' }}>
                    <Checkbox checked={config.extract_sections !== false} size="small" sx={{ p: 0.25, color: '#f472b6', '&.Mui-checked': { color: '#ec4899' } }} />
                    <Typography sx={{ fontSize: 12.5, color: '#e2e8f0' }}>Detect section headings (section)</Typography>
                  </Box>
                  <Box onClick={() => setConfig({ ...config, file_format: 'pdf', skip_toc_pages: !config.skip_toc_pages })} sx={{ display: 'flex', alignItems: 'center', gap: 1, cursor: 'pointer', userSelect: 'none' }}>
                    <Checkbox checked={Boolean(config.skip_toc_pages)} size="small" sx={{ p: 0.25, color: '#f472b6', '&.Mui-checked': { color: '#ec4899' } }} />
                    <Typography sx={{ fontSize: 12.5, color: '#e2e8f0' }}>Skip Table of Contents (dot-leader) pages</Typography>
                  </Box>
                </Box>
              </Box>
            )}
            {isJsonFormat && jsonParser === 'auto' && (
              <Box sx={{ p: 1.5, bgcolor: '#20203a', borderRadius: 1.5, border: '1px solid #8b5cf6', display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: '#c4b5fd' }}>
                  Auto (5-Stage Cascading Engine)
                </Typography>
                <Typography sx={{ fontSize: 12, color: '#cbd5e1' }}>
                  Best all-around choice: automatically handles standard JSON, strips BOM/comments/trailing commas, and splits concatenated multi-object JSON files without manual tuning.
                </Typography>
              </Box>
            )}
            {isJsonFormat && jsonParser === 'stdlib' && (
              <Box sx={{ p: 1.5, bgcolor: '#20203a', borderRadius: 1.5, border: '1px solid #6366f1', display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: '#a5b4fc' }}>
                  json (Python stdlib + raw_decode)
                </Typography>
                <Typography sx={{ fontSize: 12, color: '#cbd5e1' }}>
                  Zero external dependencies with rock-solid RFC-8259 compliance and sequential <code>raw_decode</code> support for back-to-back JSON objects in a single file.
                </Typography>
              </Box>
            )}
            {isJsonFormat && jsonParser === 'orjson' && (
              <Box sx={{ p: 1.5, bgcolor: '#20203a', borderRadius: 1.5, border: '1px solid #f59e0b', display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: '#fcd34d' }}>
                  orjson (High-Speed Rust RFC-8259 Engine)
                </Typography>
                <Typography sx={{ fontSize: 12, color: '#cbd5e1' }}>
                  Up to 10x faster parsing with native UTF-8 speed and strict RFC-8259 validation ? ideal for large, clean production JSON payloads.
                </Typography>
              </Box>
            )}
            {isJsonFormat && jsonParser === 'json5' && (
              <Box sx={{ p: 1.5, bgcolor: '#20203a', borderRadius: 1.5, border: '1px solid #10b981', display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: '#6ee7b7' }}>
                  json5 / pyjson5 (Human-Friendly Lenient Parser)
                </Typography>
                <Typography sx={{ fontSize: 12, color: '#cbd5e1' }}>
                  Supports single-line (<code>//</code>) and block (<code>/* */</code>) comments, trailing commas, single-quoted strings, and unquoted keys ? ideal for config or hand-edited JSON files.
                </Typography>
              </Box>
            )}
            {isJsonFormat && jsonParser === 'ijson' && (
              <Box sx={{ p: 1.5, bgcolor: '#20203a', borderRadius: 1.5, border: '1px solid #0ea5e9', display: 'flex', flexDirection: 'column', gap: 1 }}>
                <Box>
                  <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: '#7dd3fc' }}>
                    ijson (Incremental Streaming Parser)
                  </Typography>
                  <Typography sx={{ fontSize: 12, color: '#cbd5e1' }}>
                    Streams records iteratively with constant low memory usage ? ideal for multi-hundred-MB or multi-GB JSON files that would otherwise exhaust RAM.
                  </Typography>
                </Box>
                <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center' }}>
                  <Box sx={{ flex: 1, minWidth: 180 }}>
                    <Typography sx={{ fontSize: 12, color: '#7dd3fc', mb: 0.5 }}>Stream Batch Size</Typography>
                    <TextField fullWidth size="small" type="number" value={config.stream_batch_size ?? 500} onChange={(e) => setConfig({ ...config, stream_batch_size: parseInt(e.target.value, 10) || 500 })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#141424', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } } }} />
                  </Box>
                  <Box sx={{ flex: 2, minWidth: 200 }}>
                    <Typography sx={{ fontSize: 12.5, color: '#cbd5e1' }}>Streams items using prefix <strong>{config.root_path || 'item'}</strong> without loading the full document.</Typography>
                  </Box>
                </Box>
              </Box>
            )}
            {isJsonFormat && jsonParser === 'jsonata' && (
              <Box sx={{ p: 1.5, bgcolor: '#20203a', borderRadius: 1.5, border: '1px solid #4f46e5', display: 'flex', flexDirection: 'column', gap: 1 }}>
                <Box>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: '#c4b5fd' }}>
                      JSONata (Declarative Query &amp; Projection Engine)
                    </Typography>
                    <Button size="small" variant="outlined" onClick={() => setBuilderOpen(true)} sx={{ borderColor: '#6366f1', color: '#c4b5fd', fontSize: 11.5, textTransform: 'none', py: 0.25 }}>
                      Open Visual JSONata &amp; Tree Builder
                    </Button>
                  </Box>
                  <Typography sx={{ fontSize: 12, color: '#cbd5e1' }}>
                    Filter, reshape, flatten, and aggregate nested JSON structures inline during ingestion ? eliminating extra transform nodes for complex payloads.
                  </Typography>
                </Box>
                <TextField fullWidth multiline minRows={3} size="small" placeholder="e.g. payload.orders[amount > 0].{order_id: id, total: amount}" value={config.root_path || ''} onChange={(e) => setConfig({ ...config, root_path: e.target.value })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#141424', color: '#fff', fontFamily: 'monospace', '& fieldset': { borderColor: '#3a3a5a' } } }} />
              </Box>
            )}
          </Box>
        )}

        {connectorMeta && isDatabase && (
          <Box sx={{ p: 2.25, bgcolor: '#17172b', borderRadius: 2.5, border: '1px solid rgba(96,165,250,0.32)', display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Typography sx={{ fontSize: 13.5, fontWeight: 700, color: '#93c5fd' }}>Database Source</Typography>
                <Chip size="small" label={loadingDbTables ? 'Scanning tables...' : `${dbTables.length} table(s)`} sx={{ bgcolor: '#1e1e36', color: '#93c5fd', border: '1px solid #303052', fontSize: 11, fontWeight: 600 }} />
              </Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, bgcolor: '#111120', p: 0.4, borderRadius: 1.75, border: '1px solid #2d2d4a' }}>
                {(['table', 'sql'] as const).map((m) => (
                  <Box key={m} onClick={() => { setDbSourceMode(m); if (m === 'table') setConfig({ ...config, sql_query: '' }); }} sx={{ px: 1.5, py: 0.45, borderRadius: 1.25, cursor: 'pointer', fontSize: 12, fontWeight: 700, bgcolor: dbSourceMode === m ? '#3b82f6' : 'transparent', color: dbSourceMode === m ? '#fff' : '#94a3b8' }}>
                    {m === 'table' ? 'Table' : 'Custom SQL'}
                  </Box>
                ))}
              </Box>
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: dbSourceMode === 'table' ? '2fr 1fr' : '1fr', gap: 1.5, alignItems: 'end' }}>
              {dbSourceMode === 'table' && (
                <Box>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.6 }}>
                    <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.5 }}>Table <span style={{ color: '#ef4444' }}>*</span></Typography>
                    <Button size="small" startIcon={<Refresh sx={{ fontSize: 14 }} />} disabled={loadingDbTables} onClick={() => fetchDbTables(connectorMeta)} sx={{ p: 0, minWidth: 0, fontSize: 11, color: '#60a5fa', textTransform: 'none' }}>Refresh</Button>
                  </Box>
                  <Select
                    fullWidth
                    size="small"
                    displayEmpty
                    value={config.table_name || ''}
                    onChange={(e) => {
                      const tblName = String(e.target.value);
                      const tblObj = dbTables.find((t: any) => t.name === tblName);
                      const cols: ParsedField[] = (tblObj?.columns || []).map((c: any) => ({
                        name: String(c.name),
                        type: String(c.type || 'string'),
                        sample: (tblObj?.primary_key || []).includes(c.name) ? 'PRIMARY KEY' : '',
                      }));
                      const names = cols.map((c) => c.name);
                      setConfig({
                        ...config,
                        table_name: tblName,
                        sql_query: '',
                        parsed_fields: cols,
                        selected_fields: names,
                        in_fields: names,
                        output_fields: names,
                      });
                    }}
                    sx={{ bgcolor: '#1d1d33', color: '#fff', borderRadius: 2, '& .MuiOutlinedInput-notchedOutline': { borderColor: '#30304d' }, '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: '#60a5fa' }, '& .MuiSvgIcon-root': { color: '#94a3b8' } }}
                    MenuProps={{ PaperProps: { sx: { bgcolor: '#1e1e36', color: '#f8fafc', border: '1px solid #3a3a5c', maxHeight: 300 } } }}
                  >
                    <MenuItem value="" disabled><em style={{ color: '#94a3b8' }}>{loadingDbTables ? 'Discovering tables...' : 'Select table...'}</em></MenuItem>
                    {dbTables.map((t: any) => (
                      <MenuItem key={t.name} value={t.name}>
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: 1 }}>
                          <Typography sx={{ fontSize: 13, fontFamily: 'monospace', fontWeight: 600 }}>{t.name}</Typography>
                          <Chip size="small" label={`${(t.columns || []).length} cols`} sx={{ height: 18, fontSize: 10, bgcolor: '#252545', color: '#93c5fd' }} />
                        </Box>
                      </MenuItem>
                    ))}
                    {config.table_name && !dbTables.some((t: any) => t.name === config.table_name) && (
                      <MenuItem value={config.table_name}>{config.table_name}</MenuItem>
                    )}
                  </Select>
                </Box>
              )}
              <Box>
                <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.5, mb: 0.6 }}>Max Rows (0 = All)</Typography>
                <TextField fullWidth size="small" type="number" value={config.max_records ?? 0} onChange={(e) => setConfig({ ...config, max_records: parseInt(e.target.value, 10) || 0 })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#1d1d33', color: '#fff', borderRadius: 2, '& fieldset': { borderColor: '#30304d' } }, '& input': { fontFamily: 'monospace' } }} />
              </Box>
            </Box>

            {dbSourceMode === 'sql' && (
              <Box>
                <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.5, mb: 0.6 }}>SQL Query</Typography>
                <TextField fullWidth multiline minRows={3} size="small" value={config.sql_query || ''} onChange={(e) => setConfig({ ...config, sql_query: e.target.value })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#1d1d33', color: '#fff', borderRadius: 2, fontFamily: 'monospace', fontSize: 13, '& fieldset': { borderColor: '#30304d' } } }} />
              </Box>
            )}
          </Box>
        )}

        {connectorMeta && isMessage && (
          <Box sx={{ p: 2, bgcolor: '#1a1a2e', borderRadius: 2, border: '1px solid #2d2d4a', display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Typography sx={{ fontSize: 13.5, fontWeight: 600, color: '#f472b6' }}>Message / Stream Parameters</Typography>
            <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
              <Box sx={{ flex: 1.5, minWidth: 240 }}>
                <Typography sx={{ fontSize: 12.5, color: '#f1f5f9', mb: 0.6, fontWeight: 600 }}>Topic / Queue / Resource Name</Typography>
                <TextField fullWidth size="small" placeholder="e.g. orders.created" value={config.topic_name || ''} onChange={(e) => setConfig({ ...config, topic_name: e.target.value })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#252540', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } } }} />
              </Box>
              <Box sx={{ flex: 0.7, minWidth: 130 }}>
                <Typography sx={{ fontSize: 12.5, color: '#f1f5f9', mb: 0.6, fontWeight: 600 }}>Batch Limit (0 = all)</Typography>
                <TextField fullWidth size="small" type="number" value={config.max_records ?? 0} onChange={(e) => setConfig({ ...config, max_records: parseInt(e.target.value, 10) || 0 })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#252540', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } } }} />
              </Box>
            </Box>
          </Box>
        )}

        {connectorMeta && activeTab === 'advanced' && !(isFileOrStorage && !isPdfFormat) && (
          <Box sx={{ p: 2, bgcolor: '#1a1a2e', borderRadius: 2, border: '1px solid #2d2d4a' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1, mb: 1.25 }}>
              <Typography sx={{ fontSize: 13.5, fontWeight: 600 }}>Output Fields ({selectedFields.length > 0 ? `${selectedFields.length} selected` : 'All fields'})</Typography>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                {isPdfFormat && (
                  <Box sx={{ display: 'flex', bgcolor: '#111120', p: 0.35, borderRadius: 1.5, border: '1px solid #2d2d4a' }}>
                    {(['fields', 'samples'] as const).map((tabKey) => (
                      <Box key={tabKey} onClick={() => setPdfSubTab(tabKey)} sx={{ px: 1.25, py: 0.35, borderRadius: 1, cursor: 'pointer', fontSize: 12, fontWeight: 700, bgcolor: pdfSubTab === tabKey ? '#ec4899' : 'transparent', color: pdfSubTab === tabKey ? '#fff' : '#94a3b8' }}>
                        {tabKey === 'fields' ? 'Fields' : `Sample Rows (${sampleJsonRecords.length})`}
                      </Box>
                    ))}
                  </Box>
                )}
                {isFileOrStorage && (
                  <>
                    <Button size="small" variant="outlined" startIcon={(detectingFields && !loadingMorePdf) ? <CircularProgress size={14} sx={{ color: '#a5b4fc' }} /> : <Refresh />} disabled={detectingFields || loadingMorePdf} onClick={() => handleDetectSchema(config.file_pattern || config.filename || config.source_file, false)} sx={{ borderColor: '#4f46e5', color: '#a5b4fc', textTransform: 'none' }}>{detectingFields && !loadingMorePdf ? 'Reading PDF...' : isPdfFormat ? 'Preview Fields & Rows' : 'Preview Fields from File'}</Button>
                    {isPdfFormat && pdfSubTab === 'samples' && sampleJsonRecords.length > 0 && pdfHasMore && (
                      <Button size="small" variant="contained" disabled={detectingFields || loadingMorePdf} onClick={() => handleDetectSchema(config.file_pattern || config.filename || config.source_file, true)} sx={{ bgcolor: '#ec4899', '&:hover': { bgcolor: '#db2777' }, textTransform: 'none', fontWeight: 600 }}>
                        {loadingMorePdf ? 'Loading...' : 'Load Next 20'}
                      </Button>
                    )}
                  </>
                )}
              </Box>
            </Box>
            {(detectingFields || loadingMorePdf) && (
              <Box sx={{ mb: 1.25, p: 1, borderRadius: 1.5, bgcolor: 'rgba(236, 72, 153, 0.1)', border: '1px solid rgba(236, 72, 153, 0.35)' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.6 }}>
                  <CircularProgress size={14} sx={{ color: '#f472b6' }} />
                  <Typography sx={{ fontSize: 12, color: '#fbcfe8', fontWeight: 600 }}>
                    {loadingMorePdf ? `Loading next 20 PDF records (from row ${sampleJsonRecords.length + 1})...` : 'Extracting PDF fields and first 20 sample records...'}
                  </Typography>
                </Box>
                <LinearProgress sx={{ height: 3, borderRadius: 2, bgcolor: 'rgba(236,72,153,0.2)', '& .MuiLinearProgress-bar': { bgcolor: '#ec4899' } }} />
              </Box>
            )}
            {statusMsg && <Typography sx={{ fontSize: 12, color: statusMsg.error ? '#f87171' : '#34d399', mb: 1 }}>{statusMsg.text}</Typography>}
            {isPdfFormat && pdfSubTab === 'samples' ? (
              sampleJsonRecords.length === 0 ? (
                <Typography sx={{ fontSize: 12.5, color: '#94a3b8' }}>Click "Preview Fields & Rows" to inspect extracted PDF records.</Typography>
              ) : (
                <Box sx={{ overflowX: 'auto', maxHeight: 260, border: '1px solid #2d2d4a', borderRadius: 1.5 }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, fontFamily: 'monospace' }}>
                    <thead>
                      <tr style={{ background: '#111120', color: '#f9a8d4', textAlign: 'left' }}>
                        <th style={{ padding: '6px 8px', borderBottom: '1px solid #2d2d4a' }}>#</th>
                        {Object.keys(sampleJsonRecords[0] || {}).map((col) => (
                          <th key={col} style={{ padding: '6px 8px', borderBottom: '1px solid #2d2d4a', whiteSpace: 'nowrap' }}>{col}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sampleJsonRecords.map((row, idx) => (
                        <tr key={idx} style={{ borderBottom: '1px solid #23233d', background: idx % 2 === 0 ? '#16162a' : '#1b1b32' }}>
                          <td style={{ padding: '6px 8px', color: '#64748b' }}>{idx + 1}</td>
                          {Object.keys(sampleJsonRecords[0] || {}).map((col) => (
                            <td key={col} style={{ padding: '6px 8px', color: '#e2e8f0', maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={String(row?.[col] ?? '')}>
                              {row?.[col] === null || row?.[col] === undefined ? 'null' : String(row[col])}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Box>
              )
            ) : parsedFields.length === 0 ? (
              <Typography sx={{ fontSize: 12.5, color: '#94a3b8' }}>All fields from the source records will pass automatically to downstream nodes.</Typography>
            ) : (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, maxHeight: 220, overflowY: 'auto' }}>
                {parsedFields.map((f) => (
                  <Box key={f.name} onClick={() => toggleField(f.name)} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 1, py: 0.5, borderRadius: 1, bgcolor: '#252540', cursor: 'pointer' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <Checkbox size="small" checked={selectedFields.includes(f.name)} sx={{ p: 0.25, color: '#6366f1' }} />
                      <Typography sx={{ fontSize: 13, fontWeight: 500 }}>{f.name}</Typography>
                      <Chip size="small" label={f.type} sx={{ height: 18, fontSize: 10.5, bgcolor: '#1a1a2e', color: '#94a3b8' }} />
                    </Box>
                    {f.sample && <Typography sx={{ fontSize: 11.5, color: '#64748b', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.sample}</Typography>}
                  </Box>
                ))}
              </Box>
            )}
          </Box>
        )}
        </>)}
      </Box>

      {connectorMeta && (
        <JsonPathBuilderModal
          open={builderOpen}
          onClose={() => setBuilderOpen(false)}
          connectorId={connectorMeta.id}
          fileName={config.source_file || ''}
          jsonParser={jsonParser}
          initialPath={config.root_path || ''}
          onApply={(nextPath, sampleRows) => {
            const firstRow = Array.isArray(sampleRows) && sampleRows.length > 0 ? sampleRows[0] : null;
            const fields = firstRow && typeof firstRow === 'object' ? extractFieldsFromRecord(firstRow) : config.parsed_fields;
            setConfig((prev) => ({
              ...prev,
              root_path: nextPath,
              parsed_fields: fields,
              selected_fields: Array.isArray(fields) ? fields.map((f: any) => f.name) : prev.selected_fields,
            }));
          }}
        />
      )}

      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1.5, px: 2.5, py: 1.6, borderTop: '1px solid #313558', bgcolor: '#101222', flexShrink: 0 }}>
        <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: statusMsg?.error ? '#fca5a5' : statusMsg ? '#34d399' : '#94a3b8' }}>
          {statusMsg ? statusMsg.text : selectedFields.length > 0 ? `${selectedFields.length} output field(s) configured` : 'All source fields pass downstream automatically'}
        </Typography>
        <Box sx={{ display: 'flex', gap: 1.25 }}>
        <Button onClick={onClose} sx={{ color: '#cbd5e1', textTransform: 'none' }}>Cancel</Button>
        <Button variant="contained" startIcon={<Check />} onClick={() => {
          const fieldNames = Array.isArray(config.parsed_fields)
            ? config.parsed_fields.map((f: any) => (typeof f === 'string' ? f : f?.name)).filter(Boolean)
            : [];
          const sel = Array.isArray(config.selected_fields) && config.selected_fields.length > 0 ? config.selected_fields : fieldNames;
          const nextCfg = {
            ...config,
            connectorId: config.connector_id,
            in_fields: fieldNames.length > 0 ? fieldNames : config.in_fields,
            output_fields: sel.length > 0 ? sel : config.output_fields,
          };
          const vRes = runComponentValidation(node.type, nextCfg);
          onSave({
            ...nextCfg,
            is_valid: vRes.valid,
            validation_errors: vRes.errors,
          });
        }} sx={{ bgcolor: '#6366f1', '&:hover': { bgcolor: '#4f46e5' }, textTransform: 'none', fontWeight: 700, px: 3 }}>OK</Button>
        </Box>
      </Box>
          <SourceNodeHelpModal open={helpOpen} onClose={() => setHelpOpen(false)} nodeType={node.type} />
</Box>
  );
}
