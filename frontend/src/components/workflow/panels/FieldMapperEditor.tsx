import React, { useCallback, useEffect, useState } from 'react';
import { Box, Button, FormControl, MenuItem, Select, Typography } from '@mui/material';
import { connectorsApi } from '../../../lib/connectors';

export function FieldMapperEditor({ config, setConfig, inputNode, outputNode, apiBaseUrl, hideIdField = false, upstreamFieldsOverride = [] }: any) {
  const [inputFields, setInputFields] = useState<string[]>(['id', 'text', 'vector', 'metadata', 'file', 'page', 'chunk_index']);
  const [outputCols, setOutputCols] = useState<{ name: string; type?: string; is_vector?: boolean }[]>([]);
  const [targetLabel, setTargetLabel] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const hiddenRows: string[] = Array.isArray(config.hidden_rows) ? config.hidden_rows : [];
  const restoreRows = () => setConfig({ ...config, hidden_rows: [] });

  const loadSchemas = useCallback(async () => {
    setLoading(true);
    setStatusMsg('');
    try {
      const upstreamOut = [
        ...(Array.isArray(upstreamFieldsOverride) ? upstreamFieldsOverride : []),
        ...(Array.isArray(config?.in_fields) ? config.in_fields : []),
        ...(Array.isArray(inputNode?.config?.output_fields) ? inputNode.config.output_fields : []),
        ...(Array.isArray(inputNode?.config?.selected_fields) ? inputNode.config.selected_fields : []),
      ]
        .map((f: any) => (typeof f === 'string' ? f : f?.name || f?.field))
        .filter((f: any): f is string => typeof f === 'string' && f.trim().length > 0);
      const baseInputs = upstreamOut.length > 0
        ? Array.from(new Set(upstreamOut))
        : ['id', 'text', 'vector', 'metadata', 'file', 'page', 'chunk_index'];
      setInputFields(baseInputs);
      const inConnId = inputNode?.config?.connector_id;
      if (inConnId) {
        try {
          const r = await fetch(`${apiBaseUrl}/api/filesystem/connector-preview/${encodeURIComponent(inConnId)}?limit=3`);
          if (r.ok) {
            const d = await r.json();
            const cols = Array.isArray(d.columns) ? d.columns.map((c: any) => typeof c === 'string' ? c : c?.name).filter(Boolean) : Array.isArray(d.rows) && d.rows.length > 0 && d.rows[0] && typeof d.rows[0] === 'object' ? Object.keys(d.rows[0]) : [];
            if (cols.length) setInputFields(Array.from(new Set([...baseInputs, ...cols])));
          }
        } catch {}
      }
      const outConnId = outputNode?.config?.connector_id;
      if (!outputNode) { setStatusMsg('Not connected to a Vector Target node yet.'); return; }
      if (!outConnId) { setStatusMsg('Select a Target Connector inside the connected Vector Target node first.'); return; }
      const conn = (await connectorsApi.list()).find((c: any) => c.id === outConnId);
      if (!conn) { setStatusMsg('Target connector not found.'); return; }
      const tbl = (outputNode?.config?.table_name || conn.config?.collection || conn.config?.table_name || conn.config?.table || '').trim();
      setTargetLabel(`${conn.name || outConnId}${tbl ? ` → ${tbl}` : ''}`);
      const dData = await connectorsApi.discover({ connector_id: outConnId, provider: conn.provider || 'pgvector', config: conn.config || {} });
      const tables = Array.isArray(dData.tables) ? dData.tables : [];
      const matched = tables.find((tb: any) => (tb.name || tb.table) === tbl) || tables.find((tb: any) => (tb.name || tb.table)?.toLowerCase() === tbl.toLowerCase()) || (tables.length > 0 ? tables : null);
      const cols = matched && !Array.isArray(matched) && Array.isArray(matched.columns) ? matched.columns : [];
      if (cols.length) setOutputCols(cols);
      else setStatusMsg(`No columns discovered${tbl ? ` for table "${tbl}"` : ''}.`);
    } catch (e: any) {
      setStatusMsg(e?.message || 'Failed to load schemas.');
    } finally {
      setLoading(false);
    }
  }, [apiBaseUrl, inputNode, outputNode]);

  useEffect(() => { loadSchemas(); }, [loadSchemas]);
  const outputChoices = Array.from(new Set([...outputCols.map((c) => c.name).filter(Boolean), config.id_target_field, config.text_target_field, config.vector_target_field, config.metadata_target_field, ...(outputCols.length === 0 ? ['id', 'content', 'embedding', 'metadata'] : [])].filter(Boolean)));
  const customPairs = String(config.field_mappings || '').trim().split(/\r?\n/).filter(Boolean).map((line) => { const sep = line.includes('->') ? '->' : line.includes(':') ? ':' : '='; const [l, r] = line.split(sep); return { src: (l || '').trim(), dst: (r || '').trim() }; });
  const saveCustomPairs = (pairs: { src: string; dst: string }[]) => setConfig({ ...config, field_mappings: pairs.filter((p) => p.src || p.dst).map((p) => `${p.src} -> ${p.dst}`).join('\n') });
  const detectedVectorCol = outputCols.find((c) => c.is_vector || c.name === 'embedding')?.name || '';

  const renderRow = (label: string, srcVal: string, onSrc: (v: string) => void, dstVal: string, onDst: (v: string) => void, allowEmpty = false, onDel?: () => void) => (
    <Box key={label} sx={{ mb: 2 }}>
      <Typography sx={{ fontSize: 11, color: '#a0a0c0', mb: 0.5, fontWeight: 600 }}>{label}</Typography>
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
        <FormControl size="small" sx={{ flex: 1 }}>
          <Select value={srcVal || ''} onChange={(e) => onSrc(e.target.value)} displayEmpty sx={{ bgcolor: '#1e1e36', color: '#fff', fontSize: 12, '& .MuiOutlinedInput-notchedOutline': { borderColor: '#4a4a6a' }, '& .MuiSelect-icon': { color: '#a0a0c0' } }} MenuProps={{ PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0', fontSize: 12 } } } }}>
            <MenuItem value=""><em>Select input field</em></MenuItem>
            {Array.from(new Set([...inputFields, srcVal].filter(Boolean))).map((f) => <MenuItem key={f} value={f}>{f}</MenuItem>)}
          </Select>
        </FormControl>
        <Typography sx={{ color: '#8b5cf6', fontWeight: 700 }}>→</Typography>
        <FormControl size="small" sx={{ flex: 1 }}>
          <Select value={dstVal || ''} onChange={(e) => onDst(e.target.value)} displayEmpty sx={{ bgcolor: '#1e1e36', color: '#fff', fontSize: 12, '& .MuiOutlinedInput-notchedOutline': { borderColor: '#4a4a6a' }, '& .MuiSelect-icon': { color: '#a0a0c0' } }} MenuProps={{ PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0', fontSize: 12 } } } }}>
            <MenuItem value=""><em>{allowEmpty ? '(None / Skip)' : 'Select output column'}</em></MenuItem>
            {outputChoices.map((colName) => { const meta = outputCols.find((c) => c.name === colName); return <MenuItem key={colName} value={colName}>{colName}{meta?.type ? ` (${meta.type})` : ''}</MenuItem>; })}
          </Select>
        </FormControl>
        {onDel && <Button size="small" onClick={onDel} title="Remove mapping" sx={{ minWidth: 28, color: '#ef4444' }}>✕</Button>}
      </Box>
    </Box>
  );

  return (
    <Box sx={{ p: 2, bgcolor: '#252540', borderRadius: 2, border: '1px solid #3d3d54' }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.5 }}>
        <Box>
          <Typography sx={{ fontSize: 14, fontWeight: 600, color: '#fff' }}>🔀 Input → Output Field Mapping</Typography>
          {targetLabel && <Typography sx={{ fontSize: 11, color: '#34d399', mt: 0.25 }}>Target: {targetLabel}</Typography>}
        </Box>
        <Button size="small" onClick={loadSchemas} disabled={loading} sx={{ color: '#a78bfa', fontSize: 11 }}>{loading ? 'Loading...' : '↻ Refresh Schema'}</Button>
      </Box>
      {statusMsg && <Typography sx={{ fontSize: 11, color: '#f59e0b', mb: 1.5 }}>{statusMsg}</Typography>}
      {!hideIdField && !hiddenRows.includes('id') && renderRow('Record Primary Key (Input ID → Target ID Column)', config.id_source_field || 'id', (v: string) => setConfig({ ...config, id_source_field: v }), config.id_target_field ?? 'id', (v: string) => setConfig({ ...config, id_target_field: v }), true, () => setConfig({ ...config, id_source_field: '', id_target_field: '', hidden_rows: [...hiddenRows, 'id'] }))}
      {!hiddenRows.includes('text') && renderRow('Chunk Text (Input Text → Target Text/Content Column)', config.text_source_field || 'text', (v: string) => setConfig({ ...config, text_source_field: v }), config.text_target_field || '', (v: string) => setConfig({ ...config, text_target_field: v }), true, () => setConfig({ ...config, text_target_field: '', hidden_rows: [...hiddenRows, 'text'] }))}
      {!hiddenRows.includes('vector') && renderRow('Embedding Vector (Input Vector → Target Vector Column)', config.vector_source_field || 'vector', (v: string) => setConfig({ ...config, vector_source_field: v }), config.vector_target_field ?? detectedVectorCol, (v: string) => setConfig({ ...config, vector_target_field: v }), true, () => setConfig({ ...config, vector_target_field: '', hidden_rows: [...hiddenRows, 'vector'] }))}
      {!hiddenRows.includes('metadata') && renderRow('Metadata JSONB (Extra Fields → Target JSONB Column)', config.metadata_source_field || 'metadata', (v: string) => setConfig({ ...config, metadata_source_field: v }), config.metadata_target_field || '', (v: string) => setConfig({ ...config, metadata_target_field: v }), true, () => setConfig({ ...config, metadata_target_field: '', hidden_rows: [...hiddenRows, 'metadata'] }))}
      {customPairs.map((pair, idx) => renderRow(`Custom Mapping #${idx + 1}`, pair.src, (v: string) => { const n = [...customPairs]; n[idx] = { ...n[idx], src: v }; saveCustomPairs(n); }, pair.dst, (v: string) => { const n = [...customPairs]; n[idx] = { ...n[idx], dst: v }; saveCustomPairs(n); }, true, () => saveCustomPairs(customPairs.filter((_, i) => i !== idx))))}
      <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
        <Button size="small" variant="outlined" onClick={() => saveCustomPairs([...customPairs, { src: inputFields.find((f) => !['id', 'text', 'vector', 'metadata'].includes(f)) || 'file', dst: outputChoices.find((c) => !['id', config.text_target_field, config.vector_target_field || detectedVectorCol].includes(c)) || '' }])} sx={{ color: '#a78bfa', borderColor: '#4c1d95', fontSize: 12 }}>+ Add Field Mapping</Button>
        {hiddenRows.length > 0 && <Button size="small" onClick={restoreRows} sx={{ color: '#9ca3af', fontSize: 11 }}>Restore Removed ({hiddenRows.length})</Button>}
      </Box>
    </Box>
  );
}
