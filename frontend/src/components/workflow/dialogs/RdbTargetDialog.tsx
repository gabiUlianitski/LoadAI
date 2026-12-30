const mapCanonicalToSqlColumnType = (rawType?: string): string => {
  const t = String(rawType || '').trim().toUpperCase();
  if (t === 'BOOL' || t === 'BOOLEAN') return 'BOOLEAN';
  if (t === 'INT' || t === 'INT64' || t === 'INTEGER' || t === 'BIGINT') return 'BIGINT';
  if (t === 'DEC' || t === 'DECIMAL' || t === 'NUMERIC') return 'NUMERIC';
  if (t === 'FLT' || t === 'FLOAT64' || t === 'DOUBLE PRECISION') return 'DOUBLE PRECISION';
  if (t === 'DATE') return 'DATE';
  if (t === 'TS' || t === 'TIMESTAMP' || t === 'TIMESTAMPTZ') return 'TIMESTAMPTZ';
  if (t === 'UUID') return 'UUID';
  if (t === 'ARR' || t === 'ARRAY' || t === 'OBJ' || t === 'OBJECT' || t === 'JSONB') return 'JSONB';
  return 'TEXT';
};

import React, { useEffect, useMemo, useState } from 'react';
import { FieldTypeChip } from '../workflowHelpers';
import {
  Autocomplete, Box, Button, Checkbox, Chip, CircularProgress, Divider,
  IconButton, MenuItem, Select, TextField, Tooltip, Typography,
} from '@mui/material';
import {
  Add, AutoFixHigh, Check, CheckCircle, Close, Delete, Refresh, Storage, TableChart,
} from '@mui/icons-material';
import ConnectorSelect from '../panels/ConnectorSelect';
import { API_BASE_URL } from '../../../config';
import { connectorsApi } from '../../../lib/connectors';

export interface NewTableColumn {
  name: string;
  type: string;
  nullable: boolean;
  primary_key: boolean;
}

const DIALECT_SQL_TYPES: Record<string, string[]> = {
  postgresql: ['TEXT', 'VARCHAR(255)', 'INTEGER', 'BIGINT', 'NUMERIC', 'DOUBLE PRECISION', 'BOOLEAN', 'TIMESTAMPTZ', 'DATE', 'JSONB', 'UUID'],
  mssql: ['NVARCHAR(MAX)', 'NVARCHAR(255)', 'INT', 'BIGINT', 'DECIMAL(38,9)', 'FLOAT', 'BIT', 'DATETIMEOFFSET', 'DATETIME2', 'DATE', 'UNIQUEIDENTIFIER'],
  oracle: ['CLOB', 'VARCHAR2(255)', 'VARCHAR2(4000)', 'NUMBER(10,0)', 'NUMBER(19,0)', 'NUMBER(38,9)', 'BINARY_DOUBLE', 'NUMBER(1,0)', 'TIMESTAMP WITH TIME ZONE', 'DATE'],
  mysql: ['LONGTEXT', 'VARCHAR(255)', 'INT', 'BIGINT', 'DECIMAL(38,9)', 'DOUBLE', 'TINYINT(1)', 'DATETIME(6)', 'DATE', 'JSON', 'CHAR(36)'],
  mariadb: ['LONGTEXT', 'VARCHAR(255)', 'INT', 'BIGINT', 'DECIMAL(38,9)', 'DOUBLE', 'TINYINT(1)', 'DATETIME(6)', 'DATE', 'JSON', 'CHAR(36)'],
  sqlite: ['TEXT', 'INTEGER', 'REAL', 'BLOB'],
};
function mapTypeForDialect(pg: string, d: string): string {
  const k = d.toLowerCase();
  if (k === 'mssql') return ({ TEXT: 'NVARCHAR(MAX)', 'VARCHAR(255)': 'NVARCHAR(255)', INTEGER: 'INT', BIGINT: 'BIGINT', NUMERIC: 'DECIMAL(38,9)', 'DOUBLE PRECISION': 'FLOAT', BOOLEAN: 'BIT', TIMESTAMPTZ: 'DATETIMEOFFSET', DATE: 'DATE', JSONB: 'NVARCHAR(MAX)', UUID: 'UNIQUEIDENTIFIER' } as Record<string, string>)[pg] || pg;
  if (k === 'oracle') return ({ TEXT: 'CLOB', 'VARCHAR(255)': 'VARCHAR2(255)', INTEGER: 'NUMBER(10,0)', BIGINT: 'NUMBER(19,0)', NUMERIC: 'NUMBER(38,9)', 'DOUBLE PRECISION': 'BINARY_DOUBLE', BOOLEAN: 'NUMBER(1,0)', TIMESTAMPTZ: 'TIMESTAMP WITH TIME ZONE', DATE: 'DATE', JSONB: 'CLOB', UUID: 'VARCHAR2(36)' } as Record<string, string>)[pg] || pg;
  if (k === 'mysql' || k === 'mariadb') return ({ TEXT: 'LONGTEXT', 'VARCHAR(255)': 'VARCHAR(255)', INTEGER: 'INT', BIGINT: 'BIGINT', NUMERIC: 'DECIMAL(38,9)', 'DOUBLE PRECISION': 'DOUBLE', BOOLEAN: 'TINYINT(1)', TIMESTAMPTZ: 'DATETIME(6)', DATE: 'DATE', JSONB: 'JSON', UUID: 'CHAR(36)' } as Record<string, string>)[pg] || pg;
  if (k === 'sqlite') return ({ INTEGER: 'INTEGER', BIGINT: 'INTEGER', NUMERIC: 'REAL', 'DOUBLE PRECISION': 'REAL', BOOLEAN: 'INTEGER' } as Record<string, string>)[pg] || 'TEXT';
  return pg;
}

function inferSqlType(fieldName: string, rawType?: string, sample?: any): string {
  const rt = String(rawType || '').toLowerCase();
  const fn = fieldName.toLowerCase();
  if (rt.includes('bool') || typeof sample === 'boolean') return 'BOOLEAN';
  if (rt.includes('int') || (typeof sample === 'number' && Number.isInteger(sample))) return fn === 'id' || fn.endsWith('_id') ? 'BIGINT' : 'INTEGER';
  if (rt.includes('float') || rt.includes('double') || rt.includes('num') || rt.includes('dec') || typeof sample === 'number') return 'DOUBLE PRECISION';
  if (rt.includes('date') || rt.includes('time') || fn.endsWith('_at') || fn.includes('timestamp')) return 'TIMESTAMPTZ';
  if (rt.includes('json') || rt.includes('obj') || rt.includes('arr') || (sample !== null && typeof sample === 'object')) return 'JSONB';
  return 'TEXT';
}

interface Props {
  node: { id: string; type: string; config: Record<string, any> };
  upstreamNodes?: Array<{ id: string; type: string; config: Record<string, any> }>;
  onSave: (config: Record<string, any>) => void;
  onClose: () => void;
}

export default function RdbTargetDialog({ node, upstreamNodes = [], onSave, onClose }: Props) {
  const [config, setConfig] = useState<Record<string, any>>({
    table_mode: 'existing',
    auto_create_table: true,
    write_mode: 'append',
    batch_mode: 'all',
    batch_size: 500,
    upsert_key: 'id',
    ...node.config,
  });
  const [tables, setTables] = useState<Array<{ name: string; columns: Array<{ name: string; type: string }> }>>([]);
  const [connectorProvider, setConnectorProvider] = useState<string>('postgresql');
  const [loadingTables, setLoadingTables] = useState(false);
  const [creatingTable, setCreatingTable] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; error?: boolean } | null>(null);

  const inferredUpstreamCols = useMemo<NewTableColumn[]>(() => {
    const map = new Map<string, NewTableColumn>();
    for (const up of upstreamNodes) {
      const uCfg = up?.config || {};
      const parsed = Array.isArray(uCfg.parsed_fields) ? uCfg.parsed_fields : [];
      const parsedByName = new Map<string, any>(parsed.map((f: any) => [typeof f === 'string' ? f : f?.name, f]));
      const outFields: string[] = Array.isArray(uCfg.output_fields) && uCfg.output_fields.length > 0
        ? uCfg.output_fields
        : Array.isArray(uCfg.selected_fields) && uCfg.selected_fields.length > 0
        ? uCfg.selected_fields
        : parsed.map((f: any) => (typeof f === 'string' ? f : f?.name)).filter(Boolean);
      const maps = Array.isArray(uCfg.output_mappings) ? uCfg.output_mappings : [];
      if (up.type === 'data-transform' && maps.length > 0) {
        for (const m of maps) {
          const outName = String(m?.output || m?.target || m?.to || m?.field || '').trim();
          if (outName && !map.has(outName)) {
            map.set(outName, { name: outName, type: mapTypeForDialect(inferSqlType(outName, m?.type), connectorProvider), nullable: outName !== 'id', primary_key: outName === 'id' });
          }
        }
      } else {
        for (const fn of outFields) {
          const clean = String(fn || '').trim();
          if (!clean || map.has(clean)) continue;
          const meta = parsedByName.get(clean);
          map.set(clean, { name: clean, type: mapTypeForDialect(inferSqlType(clean, meta?.type, meta?.sample), connectorProvider), nullable: clean !== 'id', primary_key: clean === 'id' });
        }
      }
    }
    return Array.from(map.values());
  }, [upstreamNodes, connectorProvider]);

  const createColumns: NewTableColumn[] = Array.isArray(config.create_columns) && config.create_columns.length > 0
    ? config.create_columns
    : inferredUpstreamCols;

  const discoverTables = async (cid: string, keepBanner = false) => {
    if (!cid) return;
    setLoadingTables(true);
    if (!keepBanner) setStatusMsg(null);
    try {
      const list = await connectorsApi.list();
      const found = list.find((c) => c.id === cid);
      if (found?.provider) setConnectorProvider(String(found.provider).toLowerCase());
      const res = await fetch(`${API_BASE_URL}/api/connectors/discover`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: found?.provider || 'postgresql', connector_id: cid, config: found?.config || {} }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to discover tables');
      const rawTables = Array.isArray(data.tables) ? data.tables : [];
      const norm = rawTables.map((t: any) => typeof t === 'string'
        ? { name: t, columns: [] }
        : { name: t.name || t.table_name || '', columns: Array.isArray(t.columns) ? t.columns : [] }).filter((t: any) => t.name);
      setTables(norm);
    } catch (err: any) {
      setStatusMsg({ text: err?.message || 'Could not list database tables', error: true });
    } finally {
      setLoadingTables(false);
    }
  };

  useEffect(() => {
    if (config.connector_id) discoverTables(config.connector_id);
  }, [config.connector_id]);

  const sqlTypesForDialect = DIALECT_SQL_TYPES[connectorProvider] || DIALECT_SQL_TYPES.postgresql;
  const ddlPreview = useMemo(() => {
    const p = connectorProvider.toLowerCase();
    const raw = String(config.table_name || 'new_target_table').trim() || 'new_target_table';
    const tbl = p === 'oracle' ? raw.toUpperCase() : raw.toLowerCase();
    const cols = createColumns.filter((c) => c.name.trim());
    if (cols.length === 0) return `-- Connect an upstream node or add columns below`;
    const q = (id: string) => p === 'mssql' ? `[${id}]` : (p === 'mysql' || p === 'mariadb') ? `\`${id}\`` : `"${p === 'oracle' ? id.toUpperCase() : id}"`;
    const lines = cols.map((c) => `  ${q(c.name.trim())} ${c.type}${c.primary_key ? ' PRIMARY KEY' : c.nullable ? '' : ' NOT NULL'}`);
    if (p === 'mssql') return `IF OBJECT_ID(N'${tbl}', N'U') IS NULL CREATE TABLE ${q(tbl)} (\n${lines.join(',\n')}\n);`;
    if (p === 'oracle') return `CREATE TABLE ${q(tbl)} (\n${lines.join(',\n')}\n);`;
    return `CREATE TABLE IF NOT EXISTS ${q(tbl)} (\n${lines.join(',\n')}\n);`;
  }, [config.table_name, createColumns, connectorProvider]);

  const handleCreateTableNow = async () => {
    const tbl = String(config.table_name || '').trim().toLowerCase();
    if (!config.connector_id || !tbl) {
      setStatusMsg({ text: 'Select a Relational DB Connector and enter a new table name first.', error: true });
      return;
    }
    setCreatingTable(true);
    setStatusMsg(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/connectors/create-table`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ connector_id: config.connector_id, table_name: tbl, columns: createColumns }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || 'Failed to create table');
      setStatusMsg({ text: `Created table "${tbl}" in ${connectorProvider.toUpperCase()} (${createColumns.length} columns)!` });
      await discoverTables(config.connector_id, true);
    } catch (err: any) {
      setStatusMsg({ text: err?.message || 'Table creation failed', error: true });
    } finally {
      setCreatingTable(false);
    }
  };

  const trimmedTable = String(config.table_name || '').trim();
  const selectedTableObj = tables.find((t) => t.name.toLowerCase() === trimmedTable.toLowerCase());
  const mode = config.table_mode === 'create' ? 'create' : 'existing';
  const missingExistingTable = mode === 'existing' && Boolean(trimmedTable) && !loadingTables && tables.length > 0 && !selectedTableObj;

  const handleSave = () => {
    const existingCols = Array.isArray(selectedTableObj?.columns)
      ? selectedTableObj.columns.map((c: any) => String(typeof c === 'string' ? c : c?.name || '')).filter(Boolean)
      : [];
    const createdCols = createColumns.map((c) => String(c.name || '').trim()).filter(Boolean);
    const resolvedOutputFields = mode === 'existing' && existingCols.length > 0 ? existingCols : createdCols;
    const resolvedTableCols = mode === 'existing' && Array.isArray(selectedTableObj?.columns) && selectedTableObj.columns.length > 0
      ? selectedTableObj.columns
      : createColumns;
    onSave({
      ...config,
      table_columns: resolvedTableCols,
      create_columns: createColumns,
      output_fields: resolvedOutputFields,
      selected_fields: resolvedOutputFields,
    });
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: 'min(760px, 92vh)', minHeight: 680, bgcolor: '#121426', color: '#f8fafc', WebkitFontSmoothing: 'antialiased' }}>
      <Box sx={{ px: 3, py: 2, background: 'linear-gradient(135deg, rgba(79,70,229,0.22) 0%, rgba(15,23,42,0.95) 100%)', borderBottom: '1px solid #313558', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Box sx={{ width: 40, height: 40, borderRadius: 2, background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 18px rgba(99,102,241,0.4)' }}>
            <Storage sx={{ color: '#fff', fontSize: 22 }} />
          </Box>
          <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography sx={{ fontSize: 16.5, fontWeight: 700, color: '#ffffff' }}>Relational DB Target Studio</Typography>
              {tables.length > 0 && (
                <Chip size="small" label={`${tables.length} tables discovered`} sx={{ height: 21, fontSize: 11, fontWeight: 700, bgcolor: 'rgba(16,185,129,0.16)', color: '#34d399', border: '1px solid rgba(52,211,153,0.35)' }} />
              )}
            </Box>
            <Typography sx={{ fontSize: 13.5, color: '#e2e8f0' }}>Stream upstream rows into an existing relational DB table or auto-generate a new table</Typography>
          </Box>
        </Box>
        <IconButton size="small" onClick={onClose} sx={{ color: '#cbd5e1' }}><Close /></IconButton>
      </Box>
      {statusMsg && (
        <Box sx={{ px: 3, py: 1, bgcolor: statusMsg.error ? 'rgba(239,68,68,0.18)' : 'rgba(16,185,129,0.18)', borderBottom: '1px solid', borderColor: statusMsg.error ? 'rgba(239,68,68,0.45)' : 'rgba(52,211,153,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography sx={{ fontSize: 12.5, fontWeight: 700, color: statusMsg.error ? '#fca5a5' : '#6ee7b7' }}>{statusMsg.text}</Typography>
          <IconButton size="small" onClick={() => setStatusMsg(null)} sx={{ color: '#cbd5e1', p: 0.25 }}><Close sx={{ fontSize: 15 }} /></IconButton>
        </Box>
      )}

      <Box sx={{ flex: 1, overflowY: 'auto', p: 2.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Box sx={{ p: 2, borderRadius: 2.5, bgcolor: '#181b30', border: '1px solid #313558', display: 'flex', gap: 2, flexWrap: 'wrap' }}>
          <Box sx={{ flex: 1.5, minWidth: 260 }}>
            <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: '#f1f5f9', mb: 0.6 }}>Relational DB Connector <span style={{ color: '#ef4444' }}>*</span></Typography>
            <Box sx={{ '& .MuiSelect-select, & .MuiInputBase-input, & .MuiTypography-root': { color: '#ffffff !important', fontWeight: 600 }, '& .MuiSvgIcon-root': { color: '#cbd5e1' } }}><ConnectorSelect value={config.connector_id || ''} categories={['rdb']} onChange={(cid) => setConfig({ ...config, connector_id: cid })} /></Box>
          </Box>
          <Box sx={{ flex: 1, minWidth: 200 }}>
            <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: '#f1f5f9', mb: 0.6 }}>Component Name <span style={{ color: '#ef4444' }}>*</span></Typography>
            <TextField fullWidth size="small" placeholder="e.g. Save Orders to Postgres" value={config.node_name || ''} onChange={(e) => setConfig({ ...config, node_name: e.target.value })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#101222', color: '#fff', fontSize: 13.5, '& fieldset': { borderColor: '#35385c' } } }} />
          </Box>
        </Box>

        <Box sx={{ p: 2.25, borderRadius: 2.5, bgcolor: '#181b30', border: '1px solid #313558', display: 'flex', flexDirection: 'column', gap: 1.75 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
            <Typography sx={{ fontSize: 12.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#e2e8f0' }}>Target Table Strategy</Typography>
            <Box sx={{ display: 'flex', bgcolor: '#0e101f', p: 0.45, borderRadius: 2, border: '1px solid #313558', gap: 0.5 }}>
              <Box onClick={() => setConfig({ ...config, table_mode: 'existing' })} sx={{ px: 1.75, py: 0.6, borderRadius: 1.5, cursor: 'pointer', fontSize: 12.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 0.75, bgcolor: mode === 'existing' ? '#4f46e5' : 'transparent', color: mode === 'existing' ? '#fff' : '#cbd5e1' }}>
                <TableChart sx={{ fontSize: 16 }} /> 1. Select Existing Table
              </Box>
              <Box onClick={() => setConfig({ ...config, table_mode: 'create', create_columns: createColumns })} sx={{ px: 1.75, py: 0.6, borderRadius: 1.5, cursor: 'pointer', fontSize: 12.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 0.75, bgcolor: mode === 'create' ? '#7c3aed' : 'transparent', color: mode === 'create' ? '#fff' : '#cbd5e1' }}>
                <AutoFixHigh sx={{ fontSize: 16 }} /> 2. Create New Table from Upstream
              </Box>
            </Box>
          </Box>

          {mode === 'existing' ? (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
              <Box sx={{ display: 'flex', gap: 1, alignItems: 'end' }}>
                <Box sx={{ flex: 1 }}>
                  <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: '#f1f5f9', mb: 0.6 }}>Target Table Name <span style={{ color: '#ef4444' }}>*</span></Typography>
                  <Autocomplete
                    freeSolo
                    options={tables.map((t) => t.name)}
                    value={config.table_name || ''}
                    onChange={(_, val) => setConfig({ ...config, table_name: val || '' })}
                    onInputChange={(_, val) => setConfig({ ...config, table_name: val || '' })}
                    renderInput={(params) => (
                      <TextField {...params} size="small" placeholder={loadingTables ? 'Loading database tables...' : 'Choose an existing table or type name...'} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#101222', color: '#fff', fontFamily: 'monospace', fontSize: 13.5, '& fieldset': { borderColor: '#35385c' } } }} />
                    )}
                  />
                </Box>
                <Button size="small" variant="outlined" startIcon={loadingTables ? <CircularProgress size={14} /> : <Refresh sx={{ fontSize: 16 }} />} disabled={!config.connector_id || loadingTables} onClick={() => discoverTables(config.connector_id)} sx={{ height: 40, px: 1.75, borderColor: '#4f46e5', color: '#c4b5fd', textTransform: 'none', fontWeight: 600 }}>
                  Refresh Tables
                </Button>
              </Box>
              {missingExistingTable && (
                <Box sx={{ px: 1.5, py: 0.9, borderRadius: 1.5, bgcolor: 'rgba(245,158,11,0.14)', border: '1px solid rgba(245,158,11,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                  <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: '#fbbf24' }}>
                    Table "{trimmedTable}" does not exist in this database. Select an existing table from the dropdown or switch to "2. Create New Table from Upstream".
                  </Typography>
                  <Button size="small" onClick={() => setConfig({ ...config, table_mode: 'create', table_name: trimmedTable.toLowerCase(), create_columns: createColumns })} sx={{ textTransform: 'none', fontWeight: 700, color: '#fde68a', whiteSpace: 'nowrap' }}>
                    Create "{trimmedTable.toLowerCase()}" -&gt;
                  </Button>
                </Box>
              )}
              {selectedTableObj && selectedTableObj.columns.length > 0 && (
                <Box sx={{ borderRadius: 2, bgcolor: '#0d0f1d', border: '1px solid #2c3052', overflow: 'hidden' }}>
                  <Box sx={{ px: 1.5, py: 1, bgcolor: '#14172b', borderBottom: '1px solid #2c3052', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Typography sx={{ fontSize: 12, fontWeight: 700, color: '#a5b4fc' }}>
                      Table Schema Structure ? <span style={{ color: '#f8fafc', fontFamily: 'monospace' }}>{selectedTableObj.name}</span> ({selectedTableObj.columns.length} columns)
                    </Typography>
                    <Typography sx={{ fontSize: 11, color: '#94a3b8' }}>
                      {selectedTableObj.columns.filter((c: any) => inferredUpstreamCols.some((u) => u.name.toLowerCase() === String(c.name).toLowerCase())).length}/{selectedTableObj.columns.length} matched with upstream
                    </Typography>
                  </Box>
                  <Box sx={{ maxHeight: 240, overflowY: 'auto' }}>
                    <Box sx={{ display: 'grid', gridTemplateColumns: '36px 1.4fr 1.1fr 74px 1.2fr 105px', px: 1.5, py: 0.75, bgcolor: '#111426', borderBottom: '1px solid #252947', position: 'sticky', top: 0, zIndex: 1 }}>
                      <Typography sx={{ fontSize: 10.5, fontWeight: 700, color: '#64748b' }}>#</Typography>
                      <Typography sx={{ fontSize: 10.5, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase' }}>Column Name</Typography>
                      <Typography sx={{ fontSize: 10.5, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase' }}>Native SQL Type</Typography>
                      <Typography sx={{ fontSize: 10.5, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase' }}>Canonical</Typography>
                      <Typography sx={{ fontSize: 10.5, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase' }}>Constraints / Default</Typography>
                      <Typography sx={{ fontSize: 10.5, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', textAlign: 'right' }}>Upstream</Typography>
                    </Box>
                    {selectedTableObj.columns.map((col: any, idx: number) => {
                      const matched = inferredUpstreamCols.some((u) => u.name.toLowerCase() === String(col.name).toLowerCase());
                      const isPk = Boolean(col.primary_key || col.is_primary_key || col.pk);
                      const isNullable = col.nullable !== false && col.is_nullable !== 'NO' && col.is_nullable !== false;
                      const defVal = col.default ?? col.column_default;
                      return (
                        <Box key={col.name} sx={{ display: 'grid', gridTemplateColumns: '36px 1.4fr 1.1fr 74px 1.2fr 105px', alignItems: 'center', px: 1.5, py: 0.75, borderBottom: '1px solid rgba(44,48,82,0.5)', bgcolor: idx % 2 === 0 ? 'rgba(20,23,43,0.45)' : 'transparent', '&:hover': { bgcolor: 'rgba(99,102,241,0.08)' } }}>
                          <Typography sx={{ fontSize: 11, color: '#64748b', fontFamily: 'monospace' }}>{idx + 1}</Typography>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                            <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: '#f1f5f9', fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{col.name}</Typography>
                            {isPk && <span style={{ fontSize: 9.5, fontWeight: 800, padding: '1px 5px', borderRadius: 4, background: 'rgba(250,204,21,0.16)', color: '#facc15', border: '1px solid rgba(250,204,21,0.4)' }}>PK</span>}
                          </Box>
                          <Typography sx={{ fontSize: 12, color: '#38bdf8', fontFamily: 'monospace' }}>{col.type || 'text'}</Typography>
                          <Box><FieldTypeChip rawType={col.type} /></Box>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 5px', borderRadius: 4, background: isNullable ? 'rgba(148,163,184,0.12)' : 'rgba(248,113,113,0.14)', color: isNullable ? '#94a3b8' : '#fca5a5' }}>
                              {isNullable ? 'NULL' : 'NOT NULL'}
                            </span>
                            {defVal !== null && defVal !== undefined && String(defVal) !== '' && (
                              <Typography title={String(defVal)} sx={{ fontSize: 10.5, color: '#a78bfa', fontFamily: 'monospace', maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                = {String(defVal)}
                              </Typography>
                            )}
                          </Box>
                          <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
                            {matched ? (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10.5, fontWeight: 700, padding: '2px 7px', borderRadius: 999, background: 'rgba(16,185,129,0.14)', color: '#34d399', border: '1px solid rgba(52,211,153,0.35)' }}>
                                Matched
                              </span>
                            ) : (
                              <span style={{ fontSize: 10.5, fontWeight: 600, padding: '2px 7px', borderRadius: 999, background: 'rgba(100,116,139,0.15)', color: '#94a3b8' }}>
                                Unmapped
                              </span>
                            )}
                          </Box>
                        </Box>
                      );
                    })}
                  </Box>
                </Box>
              )}
            </Box>
          ) : (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
              <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap', alignItems: 'end' }}>
                <Box sx={{ flex: 2, minWidth: 240 }}>
                  <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: '#f1f5f9', mb: 0.6 }}>New Table Name <span style={{ color: '#ef4444' }}>*</span></Typography>
                  <TextField fullWidth size="small" placeholder="e.g. orders_enriched_2026" value={config.table_name || ''} onChange={(e) => setConfig({ ...config, table_name: e.target.value.toLowerCase() })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#101222', color: '#fff', fontFamily: 'monospace', fontSize: 13.5, '& fieldset': { borderColor: '#35385c' } } }} />
                </Box>
                <Button size="small" variant="outlined" startIcon={<Refresh sx={{ fontSize: 15 }} />} onClick={() => setConfig({ ...config, create_columns: inferredUpstreamCols })} sx={{ height: 40, borderColor: '#6366f1', color: '#c4b5fd', textTransform: 'none', fontWeight: 600 }}>
                  Sync from Upstream ({inferredUpstreamCols.length})
                </Button>
                <Button size="small" variant="contained" startIcon={creatingTable ? <CircularProgress size={14} color="inherit" /> : <Add sx={{ fontSize: 16 }} />} disabled={creatingTable || !config.connector_id || !String(config.table_name || '').trim()} onClick={handleCreateTableNow} sx={{ height: 40, px: 2, textTransform: 'none', fontWeight: 700, background: 'linear-gradient(135deg, #10b981, #059669)', color: '#fff' }}>
                  {creatingTable ? 'Creating...' : 'Create Table Now'}
                </Button>
              </Box>

              <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: '#101222', border: '1px solid #2c3052', display: 'flex', flexDirection: 'column', gap: 1 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Typography sx={{ fontSize: 12, fontWeight: 700, color: '#a5b4fc' }}>Inferred Table Columns ({createColumns.length})</Typography>
                  <Button size="small" startIcon={<Add sx={{ fontSize: 14 }} />} onClick={() => setConfig({ ...config, create_columns: [...createColumns, { name: '', type: 'TEXT', nullable: true, primary_key: false }] })} sx={{ fontSize: 11.5, color: '#a78bfa', textTransform: 'none' }}>Add Column</Button>
                </Box>
                <Box sx={{ maxHeight: 190, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                  {createColumns.map((col, idx) => (
                    <Box key={idx} sx={{ display: 'grid', gridTemplateColumns: '1.5fr 1.2fr 65px 65px 32px', gap: 0.75, alignItems: 'center' }}>
                      <TextField size="small" placeholder="column_name" value={col.name} onChange={(e) => { const next = [...createColumns]; next[idx] = { ...col, name: e.target.value }; setConfig({ ...config, create_columns: next }); }} sx={{ '& .MuiOutlinedInput-root': { height: 32, bgcolor: '#181b30', color: '#fff', fontFamily: 'monospace', fontSize: 12.5 } }} />
                      <Select size="small" value={col.type} onChange={(e) => { const next = [...createColumns]; next[idx] = { ...col, type: String(e.target.value) }; setConfig({ ...config, create_columns: next }); }} sx={{ height: 32, bgcolor: '#181b30', color: '#c4b5fd', fontFamily: 'monospace', fontSize: 12 }}>
                        {sqlTypesForDialect.map((t) => <MenuItem key={t} value={t} sx={{ fontFamily: 'monospace', fontSize: 12 }}>{t}</MenuItem>)}
                      </Select>
                      <Tooltip title="Primary Key"><Box sx={{ display: 'flex', alignItems: 'center', fontSize: 11, color: '#cbd5e1' }}><Checkbox size="small" checked={col.primary_key} onChange={(e) => { const next = [...createColumns]; next[idx] = { ...col, primary_key: e.target.checked }; setConfig({ ...config, create_columns: next }); }} sx={{ p: 0.25, color: '#8b5cf6' }} />PK</Box></Tooltip>
                      <Tooltip title="Allow NULL"><Box sx={{ display: 'flex', alignItems: 'center', fontSize: 11, color: '#cbd5e1' }}><Checkbox size="small" checked={col.nullable} disabled={col.primary_key} onChange={(e) => { const next = [...createColumns]; next[idx] = { ...col, nullable: e.target.checked }; setConfig({ ...config, create_columns: next }); }} sx={{ p: 0.25, color: '#6366f1' }} />Null</Box></Tooltip>
                      <IconButton size="small" onClick={() => setConfig({ ...config, create_columns: createColumns.filter((_, i) => i !== idx) })} sx={{ color: '#94a3b8', '&:hover': { color: '#ef4444' } }}><Delete sx={{ fontSize: 16 }} /></IconButton>
                    </Box>
                  ))}
                </Box>
              </Box>

              <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: '#0b0e1a', border: '1px solid #2c3052' }}>
                <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: '#38bdf8', mb: 0.5 }}>Live Dialect DDL Preview</Typography>
                <Box component="pre" sx={{ m: 0, fontFamily: 'monospace', fontSize: 12, color: '#e2e8f0', whiteSpace: 'pre-wrap' }}>{ddlPreview}</Box>
              </Box>
            </Box>
          )}

          
        </Box>
          <Box sx={{ p: 2.25, borderRadius: 2.5, bgcolor: '#181b30', border: '1px solid #313558', display: 'flex', flexDirection: 'column', gap: 1.75 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
              <Typography sx={{ fontSize: 12.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#e2e8f0' }}>Load Strategy &amp; Batching</Typography>
              <Chip size="small" label={`${(config.write_mode || 'append').toUpperCase()} | ${config.batch_mode === 'batch' ? `Batches of ${config.batch_size || 500}` : 'All at once'}`} sx={{ height: 21, fontSize: 11, fontWeight: 700, bgcolor: 'rgba(99,102,241,0.18)', color: '#c4b5fd', border: '1px solid rgba(139,92,246,0.35)' }} />
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, minmax(0, 1fr))' }, gap: 1.1 }}>
              {[
                { id: 'append', title: 'Append Rows', desc: 'Keep existing rows and insert new records', color: '#34d399' },
                { id: 'replace', title: 'Replace Table', desc: 'Truncate table first, then load fresh rows', color: '#f59e0b' },
                { id: 'upsert', title: 'Upsert (Merge)', desc: 'Insert new or update matching conflict key', color: '#38bdf8' },
              ].map((opt) => {
                const active = (config.write_mode || 'append') === opt.id;
                return (
                  <Box key={opt.id} onClick={() => setConfig({ ...config, write_mode: opt.id })} sx={{ p: 1.35, borderRadius: 2, cursor: 'pointer', border: active ? `1.5px solid ${opt.color}` : '1px solid #313558', bgcolor: active ? 'rgba(99,102,241,0.22)' : '#101222', transition: 'all 0.15s', '&:hover': { borderColor: opt.color } }}>
                    <Typography sx={{ fontSize: 14, fontWeight: 700, color: '#ffffff', mb: 0.3 }}>{opt.title}</Typography>
                    <Typography sx={{ fontSize: 12.5, fontWeight: 500, color: active ? '#f8fafc' : '#cbd5e1', lineHeight: 1.35 }}>{opt.desc}</Typography>
                  </Box>
                );
              })}
            </Box>

            {(config.write_mode || 'append') === 'upsert' && (() => {
              const targetColOptions = mode === 'create'
                ? createColumns.map((c) => c.name.trim()).filter(Boolean)
                : (selectedTableObj?.columns || []).map((c: any) => String(c.name || '').trim()).filter(Boolean);
              const keyOptions = targetColOptions.length > 0 ? targetColOptions : inferredUpstreamCols.map((c) => c.name);
              return (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                  <Typography sx={{ fontSize: 13, fontWeight: 600, color: '#f1f5f9' }}>Conflict / Primary Key Column:</Typography>
                  <Autocomplete
                    freeSolo
                    size="small"
                    options={keyOptions}
                    value={config.upsert_key || ''}
                    onChange={(_, val) => setConfig({ ...config, upsert_key: String(val || '').trim() })}
                    onInputChange={(_, val) => setConfig({ ...config, upsert_key: String(val || '').trim() })}
                    sx={{ width: 260 }}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        placeholder={keyOptions.length > 0 ? 'Select target column...' : 'Select a target table first...'}
                        sx={{ '& .MuiOutlinedInput-root': { height: 36, bgcolor: '#101222', color: '#fff', fontFamily: 'monospace', fontSize: 13.5, '& fieldset': { borderColor: '#35385c' } } }}
                      />
                    )}
                  />
                </Box>
              );
            })()}

            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1.5, pt: 0.5, borderTop: '1px solid #282c4a' }}>
              <Box sx={{ display: 'flex', bgcolor: '#0e101f', p: 0.4, borderRadius: 2, border: '1px solid #313558', gap: 0.5 }}>
                <Box onClick={() => setConfig({ ...config, batch_mode: 'all' })} sx={{ px: 1.6, py: 0.55, borderRadius: 1.5, cursor: 'pointer', fontSize: 12.5, fontWeight: 700, bgcolor: (config.batch_mode || 'all') === 'all' ? '#4f46e5' : 'transparent', color: (config.batch_mode || 'all') === 'all' ? '#fff' : '#cbd5e1' }}>
                  Load All at Once
                </Box>
                <Box onClick={() => setConfig({ ...config, batch_mode: 'batch', batch_size: config.batch_size || 500 })} sx={{ px: 1.6, py: 0.55, borderRadius: 1.5, cursor: 'pointer', fontSize: 12.5, fontWeight: 700, bgcolor: config.batch_mode === 'batch' ? '#7c3aed' : 'transparent', color: config.batch_mode === 'batch' ? '#fff' : '#cbd5e1' }}>
                  Load in Batches
                </Box>
              </Box>

              {config.batch_mode === 'batch' && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: '#f1f5f9' }}>Rows per Batch:</Typography>
                  <TextField size="small" type="number" value={config.batch_size ?? 500} onChange={(e) => setConfig({ ...config, batch_size: Math.max(1, parseInt(e.target.value, 10) || 500) })} sx={{ width: 120, '& .MuiOutlinedInput-root': { height: 34, bgcolor: '#101222', color: '#fff', fontFamily: 'monospace', fontSize: 13, '& fieldset': { borderColor: '#35385c' } } }} />
                </Box>
              )}
            </Box>
          </Box>
      </Box>

      <Divider sx={{ borderColor: '#313558' }} />
      <Box sx={{ px: 3, py: 1.75, bgcolor: '#101222', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Typography sx={{ fontSize: 12, color: '#94a3b8' }}>{mode === 'create' ? 'Table will also auto-create on workflow run if missing' : 'Inserts upstream rows into selected target table'}</Typography>
        <Box sx={{ display: 'flex', gap: 1.25 }}>
          <Button onClick={onClose} sx={{ color: '#cbd5e1', textTransform: 'none', px: 2 }}>Cancel</Button>
          <Button variant="contained" startIcon={<Check />} disabled={!config.connector_id || !String(config.node_name || '').trim() || !trimmedTable || missingExistingTable} onClick={handleSave} sx={{ textTransform: 'none', fontWeight: 700, px: 3, background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)' }}>OK</Button>
        </Box>
      </Box>
    </Box>
  );
}
