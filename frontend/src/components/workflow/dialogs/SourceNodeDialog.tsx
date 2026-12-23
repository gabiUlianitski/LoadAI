import { runComponentValidation } from '../componentValidation';
import React, { useEffect, useState } from 'react';
import {
  Box, Button, Checkbox, Chip, CircularProgress, IconButton, MenuItem, Select, TextField, Typography,
} from '@mui/material';
import { Close, InsertDriveFile, Refresh, Check, Storage, Message } from '@mui/icons-material';
import ConnectorSelect from '../panels/ConnectorSelect';
import JsonPathBuilderModal from './JsonPathBuilderModal';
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
  const [statusMsg, setStatusMsg] = useState<{ text: string; error?: boolean } | null>(null);
  const [dbTables, setDbTables] = useState<any[]>([]);
  const [loadingDbTables, setLoadingDbTables] = useState(false);
  const [dbSourceMode, setDbSourceMode] = useState<'table' | 'sql'>((node.config || {}).sql_query ? 'sql' : 'table');
  const [activeTab, setActiveTab] = useState<'basic' | 'advanced'>('basic');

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
  const fileFormat = isPdfFormat ? 'pdf' : rawFormat;
  const isJsonFormat = !isPdfFormat && (fileFormat === 'json' || fileFormat === 'jsonl' || fileFormat === 'auto');
  const jsonParser = String(config.json_parser || cc.json_parser || 'auto').toLowerCase();
  const pdfMode = String(config.pdf_mode || cc.pdf_mode || 'per_page').toLowerCase();

  const rootLabel = jsonParser === 'jsonata' ? 'JSONata Query Expression (optional)' : jsonParser === 'ijson' ? 'ijson Stream Prefix (optional)' : 'JSON Root Path (optional)';
  const rootPlaceholder = jsonParser === 'jsonata' ? 'e.g. payload.orders[amount > 0]' : jsonParser === 'ijson' ? 'e.g. records.item or item' : 'e.g. records or payload.items';

  const handleDetectSchema = async () => {
    setStatusMsg(null);
    if (!connectorMeta) { setStatusMsg({ text: 'Select a connector first.', error: true }); return; }
    if (isFileOrStorage) {
      const fileName = String(config.source_file || '').trim();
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
          const params = new URLSearchParams({ limit: '5' });
          if (fileName) params.set('file_name', fileName);
          const res = await fetch(`${API_BASE_URL}/api/filesystem/connector-preview/${encodeURIComponent(connectorMeta.id)}?${params}`);
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            setStatusMsg({ text: err.detail || 'Could not preview PDF file from connector.', error: true });
            return;
          }
          const data = await res.json();
          const firstRow = Array.isArray(data.rows) && data.rows.length > 0 ? data.rows[0] : null;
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
        } else {
          const params = new URLSearchParams({ limit: '5' });
          if (fileName) params.set('file_name', fileName);
          const res = await fetch(`${API_BASE_URL}/api/filesystem/connector-preview/${encodeURIComponent(connectorMeta.id)}?${params}`);
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            setStatusMsg({ text: err.detail || 'Could not preview fields from connector.', error: true });
            return;
          }
          const data = await res.json();
          const firstRow = Array.isArray(data.rows) && data.rows.length > 0 ? data.rows[0] : null;
          const fields = firstRow && typeof firstRow === 'object'
            ? extractFieldsFromRecord(firstRow)
            : Array.isArray(data.columns)
              ? data.columns.map((c: any) => ({ name: String(c.name), type: 'string', sample: c.sample ?? '' }))
              : [];
          if (fields.length > 0) {
            const names = fields.map((f: ParsedField) => f.name);
            setConfig((prev) => ({ ...prev, parsed_fields: fields, selected_fields: names, in_fields: names, output_fields: names }));
            setStatusMsg({ text: `Detected ${fields.length} field(s) from ${data.fileName || fileName || 'connector'}.` });
          } else {
            setStatusMsg({ text: 'No fields detected in sample file.', error: true });
          }
        }
      } catch (e: any) {
        setStatusMsg({ text: e?.message || 'Error previewing fields.', error: true });
      } finally {
        setDetectingFields(false);
      }
    }
  };

  const parsedFields: ParsedField[] = Array.isArray(config.parsed_fields) ? config.parsed_fields : [];
  const selectedFields: string[] = Array.isArray(config.selected_fields) ? config.selected_fields : [];
  const toggleField = (name: string) => setConfig({ ...config, selected_fields: selectedFields.includes(name) ? selectedFields.filter((f) => f !== name) : [...selectedFields, name] });

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', maxHeight: '88vh', bgcolor: '#141424', color: '#f8fafc' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 2.5, py: 1.5, borderBottom: '1px solid #2d2d4a', bgcolor: '#1a1a2e', flexShrink: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
          {isDatabase ? <Storage sx={{ color: '#60a5fa' }} /> : isMessage ? <Message sx={{ color: '#f472b6' }} /> : <InsertDriveFile sx={{ color: '#34d399' }} />}
          <Box>
            <Typography sx={{ fontSize: 16, fontWeight: 600 }}>{component?.name || 'Source Component'}</Typography>
            <Typography sx={{ fontSize: 12, color: '#94a3b8' }}>Inherits connection & format settings from the selected connector</Typography>
          </Box>
        </Box>
        <IconButton onClick={onClose} size="small" sx={{ color: '#94a3b8' }}><Close /></IconButton>
      </Box>

      {isDatabase && (
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', borderBottom: '1px solid #2d2d4a', bgcolor: '#17172b', flexShrink: 0 }}>
          {(['basic', 'advanced'] as const).map((t) => {
            const active = activeTab === t;
            const hasFilter = Boolean(String(config.sql_filter || '').trim());
            return (
              <Box
                key={t}
                onClick={() => setActiveTab(t)}
                sx={{
                  py: 1.25, textAlign: 'center', cursor: 'pointer', fontSize: 13.5, fontWeight: 700,
                  color: active ? '#a5b4fc' : '#94a3b8',
                  borderBottom: active ? '2.5px solid #818cf8' : '2.5px solid transparent',
                  bgcolor: active ? 'rgba(99, 102, 241, 0.08)' : 'transparent',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 1,
                }}
              >
                <span>{t === 'basic' ? 'Basic' : 'Advanced'}</span>
                {t === 'advanced' && hasFilter && (
                  <Chip size="small" label="Filter Active" sx={{ height: 18, fontSize: 10, bgcolor: 'rgba(16,185,129,0.18)', color: '#6ee7b7', fontWeight: 700 }} />
                )}
              </Box>
            );
          })}
        </Box>
      )}

      <Box sx={{ flex: 1, overflowY: 'auto', p: 2.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
        {isDatabase && activeTab === 'advanced' ? (
          <SqlFilterBuilderPanel
            connectorId={config.connector_id || ''}
            tableName={config.table_name || ''}
            sqlQuery={config.sql_query || ''}
            sqlFilter={config.sql_filter || ''}
            columns={parsedFields}
            onChangeFilter={(val) => setConfig((prev) => ({ ...prev, sql_filter: val }))}
          />
        ) : (<>
        <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', p: 2, bgcolor: '#1a1a2e', borderRadius: 2, border: '1px solid #2d2d4a' }}>
          <Box sx={{ flex: 1, minWidth: 220 }}>
            <Typography sx={{ fontSize: 12.5, color: '#cbd5e1', mb: 0.5, fontWeight: 500 }}>Node Name</Typography>
            <TextField fullWidth size="small" value={config.node_name || ''} onChange={(e) => setConfig({ ...config, node_name: e.target.value })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#252540', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } } }} />
          </Box>
          <Box sx={{ flex: 1.5, minWidth: 260 }}>
            <Typography sx={{ fontSize: 12.5, color: '#cbd5e1', mb: 0.5, fontWeight: 500 }}>Connector <span style={{ color: '#ef4444' }}>*</span></Typography>
            <ConnectorSelect value={config.connector_id || ''} categories={allowedCategories} onChange={(id) => setConfig({ ...config, connector_id: id })} sx={{ bgcolor: '#252540', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } }} />
          </Box>
        </Box>

        {loadingConnector && <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: '#94a3b8', fontSize: 13 }}><CircularProgress size={16} /> Loading connector definitions...</Box>}

        {connectorMeta && (
          <Box sx={{ px: 2, py: 1.1, bgcolor: '#17172b', borderRadius: 2, border: '1px solid #2b2b46', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1.5 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
              <Chip size="small" label={connectorMeta.provider_label || connectorMeta.provider} sx={{ height: 22, bgcolor: 'rgba(99, 102, 241, 0.18)', color: '#a5b4fc', fontWeight: 700, fontSize: 11 }} />
              {cc.host && (
                <Typography sx={{ fontSize: 12.5, color: '#cbd5e1', fontFamily: 'monospace' }}>
                  {cc.host}{cc.database ? ` / ${cc.database}` : ''}
                </Typography>
              )}
              {(cc.directory || cc.file_path) && (
                <Typography sx={{ fontSize: 12, color: '#cbd5e1', fontFamily: 'monospace', wordBreak: 'break-all' }}>
                  {cc.directory || cc.file_path}
                </Typography>
              )}
              {isFileOrStorage && (
                <>
                  <Chip size="small" label={fileFormat.toUpperCase()} sx={{ height: 21, bgcolor: '#23233d', color: '#a5b4fc', fontSize: 11, fontWeight: 700 }} />
                  {!isPdfFormat && (
                    <Chip size="small" label={cc.encoding || 'utf-8-sig'} sx={{ height: 21, bgcolor: '#23233d', color: '#94a3b8', fontSize: 11 }} />
                  )}
                  {fileFormat === 'csv' && (
                    <Chip size="small" label={`Delim: ${cc.delimiter === '\t' ? 'Tab' : cc.delimiter || ','}`} sx={{ height: 21, bgcolor: '#23233d', color: '#6ee7b7', fontSize: 11 }} />
                  )}
                </>
              )}
            </Box>
            {isFileOrStorage && isJsonFormat && (
              <Select
                size="small"
                value={jsonParser}
                onChange={(e) => setConfig({ ...config, json_parser: String(e.target.value) })}
                sx={{ height: 30, bgcolor: '#23233d', color: '#c4b5fd', fontSize: 12, fontWeight: 600, '& .MuiOutlinedInput-notchedOutline': { borderColor: '#3a3a5a' }, '& .MuiSvgIcon-root': { color: '#c4b5fd' } }}
              >
                <MenuItem value="auto">Auto (5-Stage Cascading)</MenuItem>
                <MenuItem value="stdlib">json (stdlib + raw_decode)</MenuItem>
                <MenuItem value="orjson">orjson (High-speed RFC-8259)</MenuItem>
                <MenuItem value="json5">json5 / pyjson5</MenuItem>
                <MenuItem value="ijson">ijson (Streaming)</MenuItem>
                <MenuItem value="jsonata">JSONata (Query)</MenuItem>
              </Select>
            )}
          </Box>
        )}

        {connectorMeta && isFileOrStorage && (
          <Box sx={{ p: 2, bgcolor: '#1a1a2e', borderRadius: 2, border: '1px solid #2d2d4a', display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Typography sx={{ fontSize: 13.5, fontWeight: 600, color: isPdfFormat ? '#f472b6' : '#a5b4fc' }}>
              {isPdfFormat ? 'PDF Document Source Parameters' : 'File Source Parameters'}
            </Typography>
            <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
              <Box sx={{ flex: 1.5, minWidth: 240 }}>
                <Typography sx={{ fontSize: 12.5, color: '#cbd5e1', mb: 0.5, fontWeight: 500 }}>File Name / Mask / Regex <span style={{ color: '#ef4444' }}>*</span></Typography>
                <TextField fullWidth size="small" placeholder="e.g. customer_order.json, *.json" value={config.source_file || ''} onChange={(e) => setConfig({ ...config, source_file: e.target.value })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#252540', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } } }} />
              </Box>
              {isJsonFormat && jsonParser !== 'jsonata' && (
                <Box sx={{ flex: 1.4, minWidth: 240 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
                    <Typography sx={{ fontSize: 12.5, color: '#cbd5e1', fontWeight: 500 }}>{rootLabel}</Typography>
                    <Button size="small" onClick={() => setBuilderOpen(true)} sx={{ p: 0, minWidth: 0, fontSize: 11.5, color: '#a5b4fc', textTransform: 'none' }}>
                      Visual Tree Builder
                    </Button>
                  </Box>
                  <TextField fullWidth size="small" placeholder={rootPlaceholder} value={config.root_path || ''} onChange={(e) => setConfig({ ...config, root_path: e.target.value })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#252540', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } } }} />
                </Box>
              )}
              <Box sx={{ flex: 0.7, minWidth: 130 }}>
                <Typography sx={{ fontSize: 12.5, color: '#cbd5e1', mb: 0.5, fontWeight: 500 }}>
                  {isPdfFormat ? 'Max Pages / Chunks (0 = all)' : 'Max Records (0 = all)'}
                </Typography>
                <TextField fullWidth size="small" type="number" value={config.max_records ?? 0} onChange={(e) => setConfig({ ...config, max_records: parseInt(e.target.value, 10) || 0 })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#252540', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } } }} />
              </Box>
            </Box>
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
                    <Typography sx={{ fontSize: 12, color: '#94a3b8' }}>Streams items using prefix <strong>{config.root_path || 'item'}</strong> without loading the full document.</Typography>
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
                <Typography sx={{ fontSize: 12.5, color: '#cbd5e1', mb: 0.5, fontWeight: 500 }}>Topic / Queue / Resource Name</Typography>
                <TextField fullWidth size="small" placeholder="e.g. orders.created" value={config.topic_name || ''} onChange={(e) => setConfig({ ...config, topic_name: e.target.value })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#252540', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } } }} />
              </Box>
              <Box sx={{ flex: 0.7, minWidth: 130 }}>
                <Typography sx={{ fontSize: 12.5, color: '#cbd5e1', mb: 0.5, fontWeight: 500 }}>Batch Limit (0 = all)</Typography>
                <TextField fullWidth size="small" type="number" value={config.max_records ?? 0} onChange={(e) => setConfig({ ...config, max_records: parseInt(e.target.value, 10) || 0 })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#252540', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } } }} />
              </Box>
            </Box>
          </Box>
        )}

        {connectorMeta && (
          <Box sx={{ p: 2, bgcolor: '#1a1a2e', borderRadius: 2, border: '1px solid #2d2d4a' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1.25 }}>
              <Typography sx={{ fontSize: 13.5, fontWeight: 600 }}>Output Fields ({selectedFields.length > 0 ? `${selectedFields.length} selected` : 'All fields'})</Typography>
              {isFileOrStorage && <Button size="small" variant="outlined" startIcon={<Refresh />} disabled={detectingFields} onClick={handleDetectSchema} sx={{ borderColor: '#4f46e5', color: '#a5b4fc', textTransform: 'none' }}>{detectingFields ? 'Detecting...' : 'Preview Fields from File'}</Button>}
            </Box>
            {statusMsg && <Typography sx={{ fontSize: 12, color: statusMsg.error ? '#f87171' : '#94a3b8', mb: 1 }}>{statusMsg.text}</Typography>}
            {parsedFields.length === 0 ? (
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

      <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1.5, px: 2.5, py: 1.5, borderTop: '1px solid #2d2d4a', bgcolor: '#1a1a2e', flexShrink: 0 }}>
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
        }} sx={{ bgcolor: '#6366f1', '&:hover': { bgcolor: '#4f46e5' }, textTransform: 'none' }}>OK</Button>
      </Box>
    </Box>
  );
}
