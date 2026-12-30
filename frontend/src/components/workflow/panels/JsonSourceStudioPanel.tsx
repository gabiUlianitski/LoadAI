import React, { useState } from 'react';
import {
  Box, Button, Checkbox, Chip, CircularProgress, MenuItem, Select, TextField, Typography,
} from '@mui/material';
import {
  AutoFixHigh, DataObject, Refresh, AccountTree, Bolt, Code, Stream, AutoAwesome, Visibility, TableRows,
} from '@mui/icons-material';

export interface ParsedField { name: string; type: string; sample?: string; }

const PARSER_MODES = [
  { id: 'auto', label: 'Auto', badge: '5-Stage', sub: 'Cascading safe', color: '#a78bfa', desc: 'Cascading parser: strips BOM/comments, fixes trailing commas & splits multi-object files.' },
  { id: 'orjson', label: 'orjson', badge: '10x', sub: 'Rust RFC-8259', color: '#fbbf24', desc: 'Native Rust RFC-8259 parser for high-throughput, strict production JSON files.' },
  { id: 'json5', label: 'json5', badge: 'Lenient', sub: 'Comments & trails', color: '#34d399', desc: 'Allows // comments, trailing commas, single quotes, and unquoted keys.' },
  { id: 'ijson', label: 'ijson', badge: 'Stream', sub: 'Low-RAM GB files', color: '#38bdf8', desc: 'Constant-memory iterative streamer for multi-hundred-MB or multi-GB JSON files.' },
  { id: 'jsonata', label: 'JSONata', badge: 'Query', sub: 'Filter & reshape', color: '#818cf8', desc: 'Filter, reshape, flatten, and project nested JSON structures inline.' },
];

interface Props {
  config: Record<string, any>;
  setConfig: React.Dispatch<React.SetStateAction<Record<string, any>>>;
  jsonParser: string;
  availableFiles: string[];
  sampleRecords: any[];
  detectingFields: boolean;
  statusMsg: { text: string; error?: boolean } | null;
  onDetectSchema: (overrideFile?: string) => void;
  onOpenRegexBuilder: () => void;
  onOpenTreeBuilder: () => void;
  section?: 'general' | 'details' | 'all';
}

export function JsonSourceStudioPanel({
  config, setConfig, jsonParser, availableFiles, sampleRecords, detectingFields,
  statusMsg, onDetectSchema, onOpenRegexBuilder, onOpenTreeBuilder, section = 'all',
}: Props) {
  const [inspectTab, setInspectTab] = useState<'schema' | 'sample'>('schema');
  const [fieldFilter, setFieldFilter] = useState('');
  const parsedFields: ParsedField[] = Array.isArray(config.parsed_fields) ? config.parsed_fields : [];
  const selectedFields: string[] = Array.isArray(config.selected_fields) ? config.selected_fields : [];
  const activeMode = PARSER_MODES.find((m) => m.id === jsonParser) || PARSER_MODES[0];

  const toggleField = (name: string) => {
    const next = selectedFields.includes(name) ? selectedFields.filter((f) => f !== name) : [...selectedFields, name];
    setConfig({ ...config, selected_fields: next, output_fields: next });
  };

  const visibleFields = parsedFields.filter((f) => f.name.toLowerCase().includes(fieldFilter.toLowerCase()));
  const [previewedFile, setPreviewedFile] = useState<string>('');
  const matchedFiles = React.useMemo(() => {
    const raw = String(config.source_file || '').trim();
    if (!raw) return availableFiles;
    if (raw.startsWith('re:')) {
      try {
        const rx = new RegExp(raw.slice(3), 'i');
        return availableFiles.filter((fn) => rx.test(fn));
      } catch {
        return [];
      }
    }
    if (/[*?\[\]]/.test(raw)) {
      const esc = raw.replace(/[.+^${}()|\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
      try {
        const rx = new RegExp(`^${esc}$`, 'i');
        return availableFiles.filter((fn) => rx.test(fn));
      } catch {
        return [];
      }
    }
    return availableFiles.filter((fn) => fn.toLowerCase() === raw.toLowerCase());
  }, [availableFiles, config.source_file]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      {(section === 'all' || section === 'general') && (<Box sx={{ p: 2.25, borderRadius: 2.5, bgcolor: '#181b30', border: '1px solid #313558', display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <DataObject sx={{ color: '#a78bfa', fontSize: 20 }} />
            <Typography sx={{ fontSize: 13.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#f8fafc' }}>File Selection &amp; Batch Controls</Typography>
            <Chip size="small" label={matchedFiles.length > 0 ? `${matchedFiles.length} file(s) matched` : String(config.source_file || '').trim() ? '0 files matched' : 'Ready'} sx={{ height: 22, fontSize: 11.5, fontWeight: 700, bgcolor: matchedFiles.length > 0 ? 'rgba(16,185,129,0.18)' : 'rgba(245,158,11,0.16)', color: matchedFiles.length > 0 ? '#34d399' : '#fbbf24', border: '1px solid rgba(52,211,153,0.35)' }} />
          </Box>
          {detectingFields && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, color: '#a5b4fc', fontSize: 12.5, fontWeight: 600 }}>
              <CircularProgress size={14} color="inherit" /> Inspecting schema...
            </Box>
          )}
        </Box>

        <Box>
          <Typography sx={{ fontSize: 13, fontWeight: 600, color: '#f8fafc', mb: 0.7 }}>File Name / Glob Mask / Regex <span style={{ color: '#ef4444' }}>*</span></Typography>
          <Box sx={{ display: 'flex', gap: 1.25 }}>
            <TextField fullWidth size="small" placeholder="e.g. data.csv, *.pdf, re:^orders_.*\.(json|csv)$" value={config.source_file || ''} onChange={(e) => setConfig({ ...config, source_file: e.target.value })} sx={{ '& .MuiOutlinedInput-root': { height: 40, bgcolor: '#0e101f', color: '#ffffff', fontFamily: 'monospace', fontSize: 13.5, fontWeight: 500, borderRadius: 2, '& fieldset': { borderColor: '#35385c' }, '&:hover fieldset': { borderColor: '#818cf8' } } }} />
            <Button variant="outlined" onClick={onOpenRegexBuilder} startIcon={<AutoFixHigh sx={{ fontSize: 17 }} />} sx={{ height: 40, borderColor: 'rgba(139,92,246,0.55)', color: '#ddd6fe', textTransform: 'none', fontSize: 13, fontWeight: 600, px: 2, whiteSpace: 'nowrap', borderRadius: 2, flexShrink: 0, '&:hover': { borderColor: '#8b5cf6', bgcolor: 'rgba(139,92,246,0.18)' } }}>Regex Builder</Button>
          </Box>
        </Box>

        <Box sx={{ p: 1.5, borderRadius: 2, bgcolor: '#101222', border: '1px solid #2c3052', display: 'flex', flexDirection: 'column', gap: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <Typography sx={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: '#cbd5e1' }}>Matched Files ({matchedFiles.length})</Typography>
            <Typography sx={{ fontSize: 12, color: '#94a3b8' }}>{matchedFiles.length > 0 ? 'Click a file to preview its fields' : 'No files match current filter'}</Typography>
          </Box>
          <Box sx={{ display: 'flex', gap: 0.85, flexWrap: 'wrap', alignContent: 'flex-start', height: 68, overflowY: 'auto', pr: 0.5 }}>
            {matchedFiles.length > 0 ? (
              matchedFiles.slice(0, 24).map((fn) => {
                const isSel = (previewedFile || matchedFiles[0]) === fn;
                return (
                  <Chip key={fn} size="small" label={fn} onClick={() => { setPreviewedFile(fn); onDetectSchema(fn); }} sx={{ height: 26, fontSize: 12, fontWeight: isSel ? 700 : 500, fontFamily: 'monospace', bgcolor: isSel ? 'rgba(99,102,241,0.34)' : '#1a1e36', color: isSel ? '#ffffff' : '#e2e8f0', border: isSel ? '1.5px solid #818cf8' : '1px solid #353a61', cursor: 'pointer', '&:hover': { bgcolor: 'rgba(99,102,241,0.24)', borderColor: '#818cf8' } }} />
                );
              })
            ) : (
              <Typography sx={{ fontSize: 12.5, color: '#64748b', fontStyle: 'italic', py: 0.5 }}>
                {availableFiles.length === 0 ? 'Select a connector folder to list available files.' : 'No files in folder match this name, glob mask, or regex.'}
              </Typography>
            )}
          </Box>
        </Box>

        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1.65fr 1fr' }, gap: 1.5, alignItems: 'stretch' }}>
          <Box sx={{ p: 1.5, height: 114, borderRadius: 2, bgcolor: '#101222', border: '1px solid #2c3052', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
            <Box sx={{ flex: 1, minWidth: 160 }}>
              <Typography sx={{ fontSize: 13, fontWeight: 700, color: '#f8fafc', mb: 0.25 }}>Multi-File Processing Mode</Typography>
              <Typography sx={{ fontSize: 12, color: '#cbd5e1', lineHeight: 1.35 }}>
                {(config.multi_file_mode || 'merged') === 'one_by_one'
                  ? 'Streams each matched file one by one'
                  : 'Merges all matched files into one batch'}
              </Typography>
            </Box>
            <Box sx={{ display: 'flex', bgcolor: '#090b14', p: 0.4, borderRadius: 1.75, border: '1px solid #313558', gap: 0.4 }}>
              {[{ val: 'merged', label: 'All at once' }, { val: 'one_by_one', label: 'One by one' }].map((opt) => {
                const active = (config.multi_file_mode || 'merged') === opt.val;
                return (
                  <Box key={opt.val} onClick={() => setConfig({ ...config, multi_file_mode: opt.val })} sx={{ px: 1.5, py: 0.6, borderRadius: 1.35, cursor: 'pointer', fontSize: 12.5, fontWeight: 700, bgcolor: active ? '#4f46e5' : 'transparent', color: active ? '#ffffff' : '#cbd5e1', transition: 'all 0.15s' }}>
                    {opt.label}
                  </Box>
                );
              })}
            </Box>
          </Box>

          <Box sx={{ p: 1.5, height: 114, borderRadius: 2, bgcolor: '#101222', border: '1px solid #2c3052', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 1 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
              <Typography sx={{ fontSize: 13, fontWeight: 700, color: '#f8fafc' }}>Record Limit</Typography>
              <Box sx={{ display: 'flex', bgcolor: '#090b14', p: 0.35, borderRadius: 1.5, border: '1px solid #313558', gap: 0.35 }}>
                {[
                  { id: 'all', label: 'All records' },
                  { id: 'limit', label: 'Limit to' },
                ].map((opt) => {
                  const isLimit = Number(config.max_records || 0) > 0;
                  const active = (opt.id === 'limit') === isLimit;
                  return (
                    <Box
                      key={opt.id}
                      onClick={() => setConfig({ ...config, max_records: opt.id === 'all' ? 0 : (Number(config.max_records || 0) > 0 ? Number(config.max_records) : 100) })}
                      sx={{ px: 1.2, py: 0.45, borderRadius: 1.15, cursor: 'pointer', fontSize: 12, fontWeight: 700, bgcolor: active ? '#4f46e5' : 'transparent', color: active ? '#ffffff' : '#cbd5e1', transition: 'all 0.15s' }}
                    >
                      {opt.label}
                    </Box>
                  );
                })}
              </Box>
            </Box>
            {Number(config.max_records || 0) > 0 ? (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <TextField
                  fullWidth
                  size="small"
                  inputMode="numeric"
                  value={Number(config.max_records || 0).toLocaleString('en-US')}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/[^0-9]/g, '');
                    setConfig({ ...config, max_records: Math.max(1, parseInt(digits, 10) || 1) });
                  }}
                  sx={{ '& .MuiOutlinedInput-root': { height: 34, bgcolor: '#090b14', color: '#ffffff', fontFamily: 'monospace', fontSize: 13.5, borderRadius: 1.5, '& fieldset': { borderColor: '#35385c' } } }}
                />
                <Typography sx={{ fontSize: 12, color: '#cbd5e1', whiteSpace: 'nowrap' }}>rows</Typography>
              </Box>
            ) : (
              <Typography sx={{ fontSize: 12, color: '#94a3b8' }}>Loads every record from matched files</Typography>
            )}
          </Box>
        </Box>
      </Box>)}

      {(section === 'all' || section === 'details') && (<>
      <Box sx={{ p: 2.25, borderRadius: 2.5, bgcolor: '#181a2f', border: '1px solid #35385c', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Typography sx={{ fontSize: 12.5, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: '#e2e8f0' }}>JSON Parsing &amp; Extraction Engine</Typography>
          <Chip size="small" label={`Active: ${activeMode.label}`} sx={{ height: 22, fontSize: 11.5, fontWeight: 700, bgcolor: 'rgba(139,92,246,0.22)', color: '#ddd6fe', border: '1px solid rgba(167,139,250,0.4)' }} />
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 1.1 }}>
          {PARSER_MODES.map((m) => {
            const selected = jsonParser === m.id;
            return (
              <Box key={m.id} onClick={() => setConfig({ ...config, json_parser: m.id })} sx={{ minWidth: 0, p: 1.25, borderRadius: 2, cursor: 'pointer', border: selected ? `1.5px solid ${m.color}` : '1px solid #323556', bgcolor: selected ? 'rgba(99,102,241,0.24)' : '#121426', boxShadow: selected ? '0 4px 14px rgba(99,102,241,0.25)' : 'none', transition: 'all 0.15s', '&:hover': { borderColor: m.color, bgcolor: '#1c1f38' } }}>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 0.5, mb: 0.5 }}>
                  <Typography sx={{ fontSize: 13.5, fontWeight: 700, color: '#ffffff' }} noWrap>{m.label}</Typography>
                  <Chip size="small" label={m.badge} sx={{ height: 19, fontSize: 10.5, fontWeight: 700, bgcolor: '#0b0d1a', color: m.color, border: `1px solid ${m.color}44`, '& .MuiChip-label': { px: 0.7 } }} />
                </Box>
                <Typography sx={{ fontSize: 11.5, fontWeight: 500, color: selected ? '#e2e8f0' : '#cbd5e1' }} noWrap>{m.sub}</Typography>
              </Box>
            );
          })}
        </Box>
        <Box sx={{ px: 1.5, py: 1, borderRadius: 1.5, bgcolor: '#111324', border: '1px solid #2b2e4d' }}>
          <Typography sx={{ fontSize: 12.5, color: '#f1f5f9', lineHeight: 1.45 }}>{activeMode.desc}</Typography>
        </Box>

        {jsonParser === 'jsonata' ? (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#c4b5fd' }}>JSONata Projection / Filter Expression</Typography>
              <Button size="small" variant="outlined" startIcon={<AccountTree sx={{ fontSize: 14 }} />} onClick={onOpenTreeBuilder} sx={{ borderColor: '#6366f1', color: '#c4b5fd', fontSize: 11.5, textTransform: 'none', py: 0.25 }}>Visual Tree &amp; JSONata Builder</Button>
            </Box>
            <TextField fullWidth multiline minRows={2} size="small" placeholder="e.g. payload.orders[amount > 0].{order_id: id, total: amount}" value={config.root_path || ''} onChange={(e) => setConfig({ ...config, root_path: e.target.value })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#0f0f1e', color: '#fff', fontFamily: 'monospace', fontSize: 12.5, '& fieldset': { borderColor: '#3a3a5a' } } }} />
          </Box>
        ) : (
          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'end' }}>
            <Box sx={{ flex: 2, minWidth: 240 }}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.5 }}>
                <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: '#f1f5f9' }}>{jsonParser === 'ijson' ? 'Records Array Path (blank = root array)' : 'JSON Root Path (optional)'}</Typography>
                <Button size="small" startIcon={<AccountTree sx={{ fontSize: 14 }} />} onClick={onOpenTreeBuilder} sx={{ p: 0, minWidth: 0, fontSize: 11.5, color: '#a78bfa', textTransform: 'none' }}>Visual Tree Builder</Button>
              </Box>
              <TextField fullWidth size="small" placeholder={jsonParser === 'ijson' ? 'e.g. records.item or item' : 'e.g. records or payload.items'} value={config.root_path || ''} onChange={(e) => setConfig({ ...config, root_path: e.target.value })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#0f0f1e', color: '#fff', fontFamily: 'monospace', fontSize: 12.5, '& fieldset': { borderColor: '#3a3a5a' } } }} />
            </Box>
            {jsonParser === 'ijson' && (
              <Box sx={{ flex: 0.8, minWidth: 140 }}>
                <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#7dd3fc', mb: 0.5 }}>Stream Batch Size</Typography>
                <TextField fullWidth size="small" type="number" value={config.stream_batch_size ?? 500} onChange={(e) => setConfig({ ...config, stream_batch_size: parseInt(e.target.value, 10) || 500 })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#0f0f1e', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } } }} />
              </Box>
            )}
          </Box>
        )}
      </Box>

      <Box sx={{ p: 2, borderRadius: 2.5, bgcolor: '#17172b', border: '1px solid #2d2d4a' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1, mb: 1.25 }}>
          <Box sx={{ display: 'flex', gap: 0.75, bgcolor: '#10101e', p: 0.4, borderRadius: 1.75, border: '1px solid #2d2d4a' }}>
            <Box onClick={() => setInspectTab('schema')} sx={{ px: 1.5, py: 0.4, borderRadius: 1.25, cursor: 'pointer', fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 0.6, bgcolor: inspectTab === 'schema' ? '#6366f1' : 'transparent', color: inspectTab === 'schema' ? '#fff' : '#94a3b8' }}>
              <TableRows sx={{ fontSize: 14 }} /> Schema ({selectedFields.length}/{parsedFields.length})
            </Box>
            <Box onClick={() => setInspectTab('sample')} sx={{ px: 1.5, py: 0.4, borderRadius: 1.25, cursor: 'pointer', fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 0.6, bgcolor: inspectTab === 'sample' ? '#6366f1' : 'transparent', color: inspectTab === 'sample' ? '#fff' : '#94a3b8' }}>
              <Visibility sx={{ fontSize: 14 }} /> Live JSON Records ({sampleRecords.length})
            </Box>
          </Box>
          {inspectTab === 'schema' && parsedFields.length > 0 && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <TextField size="small" placeholder="Filter fields..." value={fieldFilter} onChange={(e) => setFieldFilter(e.target.value)} sx={{ width: 150, '& .MuiOutlinedInput-root': { height: 28, bgcolor: '#10101e', color: '#fff', fontSize: 12, '& fieldset': { borderColor: '#2d2d4a' } } }} />
              <Button size="small" onClick={() => { const all = parsedFields.map((f) => f.name); setConfig({ ...config, selected_fields: all, output_fields: all }); }} sx={{ minWidth: 0, px: 1, fontSize: 11, color: '#a78bfa', textTransform: 'none' }}>All</Button>
              <Button size="small" onClick={() => setConfig({ ...config, selected_fields: [], output_fields: [] })} sx={{ minWidth: 0, px: 1, fontSize: 11, color: '#94a3b8', textTransform: 'none' }}>None</Button>
            </Box>
          )}
        </Box>
        {statusMsg && <Typography sx={{ fontSize: 12, color: statusMsg.error ? '#f87171' : '#34d399', mb: 1 }}>{statusMsg.text}</Typography>}
        {inspectTab === 'schema' ? (
          parsedFields.length === 0 ? (
            <Typography sx={{ fontSize: 13, color: '#cbd5e1' }}>Auto-detecting columns and sample values from your file...</Typography>
          ) : (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, maxHeight: 220, overflowY: 'auto' }}>
              {visibleFields.map((f) => (
                <Box key={f.name} onClick={() => toggleField(f.name)} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 1.25, py: 0.55, borderRadius: 1.5, bgcolor: selectedFields.includes(f.name) ? 'rgba(99,102,241,0.14)' : '#121222', border: '1px solid', borderColor: selectedFields.includes(f.name) ? 'rgba(129,140,248,0.35)' : '#23233d', cursor: 'pointer' }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Checkbox size="small" checked={selectedFields.includes(f.name)} sx={{ p: 0.25, color: '#6366f1' }} />
                    <TextField
                      size="small"
                      defaultValue={f.name}
                      key={`json-fn-${f.name}`}
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      }}
                      onBlur={(e) => {
                        const nextName = e.target.value.trim();
                        if (!nextName || nextName === f.name) return;
                        if (parsedFields.some((pf) => pf.name === nextName)) {
                          e.target.value = f.name;
                          return;
                        }
                        const origName = Object.entries(config.json_field_renames || {}).find(([, v]) => v === f.name)?.[0] || f.name;
                        const nextRenames = { ...(config.json_field_renames || {}), [origName]: nextName };
                        const nextTypes = { ...(config.json_field_types || {}) };
                        if (nextTypes[f.name]) { nextTypes[nextName] = nextTypes[f.name]; delete nextTypes[f.name]; }
                        const nextFields = parsedFields.map((pf) => pf.name === f.name ? { ...pf, name: nextName } : pf);
                        const mapName = (n: string) => (n === f.name ? nextName : n);
                        const nextSel = (Array.isArray(config.selected_fields) && config.selected_fields.length > 0 ? config.selected_fields : parsedFields.map((pf) => pf.name)).map(mapName);
                        setConfig((prev) => ({
                          ...prev,
                          json_field_renames: nextRenames,
                          json_field_types: nextTypes,
                          _parsed_fields: nextFields,
                          parsed_fields: nextFields,
                          selected_fields: nextSel,
                          in_fields: nextSel,
                          output_fields: nextSel,
                        }));
                      }}
                      sx={{
                        width: 155,
                        '& .MuiOutlinedInput-root': {
                          height: 24, fontSize: 12.5, fontWeight: 600, fontFamily: 'monospace', color: '#f8fafc', bgcolor: '#16162a', borderRadius: 1,
                          '& fieldset': { borderColor: '#2c3052' },
                          '&:hover fieldset': { borderColor: '#6366f1' },
                          '&.Mui-focused fieldset': { borderColor: '#818cf8' },
                        },
                        '& .MuiOutlinedInput-input': { py: 0, px: 0.85 },
                      }}
                    />
                    <Select
                      size="small"
                      value={(config.json_field_types && config.json_field_types[f.name]) || f.type || 'string'}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        e.stopPropagation();
                        const nextType = String(e.target.value);
                        const nextTypes = { ...(config.json_field_types || {}), [f.name]: nextType };
                        const nextFields = parsedFields.map((pf) => pf.name === f.name ? { ...pf, type: nextType } : pf);
                        setConfig((prev) => ({ ...prev, json_field_types: nextTypes, _parsed_fields: nextFields, parsed_fields: nextFields }));
                      }}
                      sx={{
                        height: 22, fontSize: 11, fontFamily: 'monospace', bgcolor: '#1e1e36', color: '#a5b4fc', borderRadius: 1,
                        '& .MuiOutlinedInput-notchedOutline': { borderColor: '#35385c' },
                        '& .MuiSelect-select': { py: 0, px: 1, color: '#a5b4fc' },
                        '& .MuiSvgIcon-root': { color: '#94a3b8', fontSize: 15 },
                      }}
                    >
                      {['string', 'number', 'integer', 'float', 'boolean', 'date', 'datetime', 'object', 'array'].map((t) => (
                        <MenuItem key={t} value={t} sx={{ fontSize: 12, fontFamily: 'monospace' }}>{t}</MenuItem>
                      ))}
                    </Select>
                  </Box>
                  {f.sample && <Typography sx={{ fontSize: 11.5, color: '#94a3b8', fontFamily: 'monospace', maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.sample}</Typography>}
                </Box>
              ))}
            </Box>
          )
        ) : (
          <Box sx={{ p: 1.5, borderRadius: 1.75, bgcolor: '#0b0f19', border: '1px solid #23233d', maxHeight: 240, overflow: 'auto', fontFamily: 'monospace', fontSize: 12, color: '#e2e8f0', whiteSpace: 'pre-wrap' }}>
            {sampleRecords.length > 0 ? JSON.stringify(sampleRecords.slice(0, 3), null, 2) : 'No sample records loaded yet.'}
          </Box>
        )}
      </Box>
      </>)}
    </Box>
  );
}
