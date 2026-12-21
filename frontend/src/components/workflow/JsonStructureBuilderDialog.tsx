import React, { useEffect, useState } from 'react';
import {
  Box, Button, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControl, IconButton, MenuItem, Select, TextField, Typography,
} from '@mui/material';
import { Add, Close, DataObject, Delete } from '@mui/icons-material';

export type JsonFieldType = 'string' | 'number' | 'boolean' | 'object' | 'array' | 'null';

export interface JsonSchemaRow {
  id: string;
  key: string;
  type: JsonFieldType;
  sampleValue: string;
  children?: JsonSchemaRow[];
}

interface Props {
  open: boolean;
  initialJson: string;
  title?: string;
  onClose: () => void;
  onApply: (formattedJson: string) => void;
}

const uid = () => Math.random().toString(36).slice(2, 9);

function parseObjectToRows(obj: any): JsonSchemaRow[] {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return [];
  return Object.entries(obj).map(([k, v]) => {
    if (v === null) return { id: uid(), key: k, type: 'null', sampleValue: 'null' };
    if (Array.isArray(v)) {
      const first = v[0];
      if (first && typeof first === 'object' && !Array.isArray(first)) {
        return { id: uid(), key: k, type: 'array', sampleValue: '', children: parseObjectToRows(first) };
      }
      return { id: uid(), key: k, type: 'array', sampleValue: first !== undefined ? String(first) : 'item' };
    }
    if (typeof v === 'object') {
      return { id: uid(), key: k, type: 'object', sampleValue: '', children: parseObjectToRows(v) };
    }
    if (typeof v === 'boolean' || v === 'boolean') {
      return { id: uid(), key: k, type: 'boolean', sampleValue: typeof v === 'boolean' ? String(v) : 'true' };
    }
    if (typeof v === 'number' || v === 'number') {
      return { id: uid(), key: k, type: 'number', sampleValue: typeof v === 'number' ? String(v) : '0' };
    }
    return { id: uid(), key: k, type: 'string', sampleValue: v === 'string' ? '' : String(v) };
  });
}

function rowsToJsonObject(rows: JsonSchemaRow[], mode: 'schema' | 'sample'): Record<string, any> {
  const out: Record<string, any> = {};
  for (const r of rows) {
    const k = r.key.trim();
    if (!k) continue;
    if (r.type === 'object') {
      out[k] = rowsToJsonObject(r.children || [], mode);
    } else if (r.type === 'array') {
      if (r.children && r.children.length > 0) {
        out[k] = [rowsToJsonObject(r.children, mode)];
      } else if (mode === 'schema') {
        out[k] = [r.sampleValue || 'string'];
      } else {
        out[k] = r.sampleValue ? r.sampleValue.split(',').map((s) => s.trim()) : [];
      }
    } else if (mode === 'schema') {
      out[k] = r.type;
    } else if (r.type === 'number') {
      const n = Number(r.sampleValue);
      out[k] = Number.isFinite(n) && r.sampleValue.trim() !== '' ? n : 0;
    } else if (r.type === 'boolean') {
      out[k] = r.sampleValue.trim().toLowerCase() === 'true';
    } else if (r.type === 'null') {
      out[k] = null;
    } else {
      out[k] = r.sampleValue || '';
    }
  }
  return out;
}

export default function JsonStructureBuilderDialog({ open, initialJson, title = 'JSON Structure Builder', onClose, onApply }: Props) {
  const [rows, setRows] = useState<JsonSchemaRow[]>([]);
  const [outputMode, setOutputMode] = useState<'schema' | 'sample'>('schema');

  useEffect(() => {
    if (!open) return;
    try {
      const parsed = JSON.parse(initialJson || '{}');
      const nextRows = parseObjectToRows(parsed);
      setRows(nextRows);
      const hasCustomSample = (list: JsonSchemaRow[]): boolean =>
        list.some((r) =>
          (r.sampleValue && !['string', 'number', 'boolean', 'null', ''].includes(r.sampleValue)) ||
          (r.children && hasCustomSample(r.children))
        );
      setOutputMode(hasCustomSample(nextRows) ? 'sample' : 'schema');
    } catch {
      setRows([]);
      setOutputMode('schema');
    }
  }, [open, initialJson]);

  const previewJson = JSON.stringify(rowsToJsonObject(rows, outputMode), null, 2);

  const renderRows = (list: JsonSchemaRow[], onChange: (next: JsonSchemaRow[]) => void, depth = 0) => (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, pl: depth * 2.5 }}>
      {list.map((row, idx) => {
        const update = (patch: Partial<JsonSchemaRow>) => {
          const copy = [...list];
          copy[idx] = { ...row, ...patch };
          onChange(copy);
        };
        return (
          <Box key={row.id} sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
              <TextField
                size="small"
                placeholder="field_name"
                value={row.key}
                onChange={(e) => update({ key: e.target.value })}
                sx={{ flex: 1.2, '& .MuiOutlinedInput-root': { bgcolor: '#262640', color: '#fff', fontFamily: 'monospace', fontSize: 13 } }}
              />
              <FormControl size="small" sx={{ minWidth: 120 }}>
                <Select
                  value={row.type}
                  onChange={(e) => {
                    const t = e.target.value as JsonFieldType;
                    update({
                      type: t,
                      children: (t === 'object' || t === 'array') && !row.children?.length
                        ? [{ id: uid(), key: 'id', type: 'string', sampleValue: '123' }]
                        : row.children,
                    });
                  }}
                  sx={{ bgcolor: '#262640', color: '#c4b5fd', fontSize: 13 }}
                  MenuProps={{ sx: { zIndex: 2400 }, PaperProps: { sx: { bgcolor: '#2a2a42', color: '#e2e8f0' } } }}
                >
                  {(['string', 'number', 'boolean', 'object', 'array', 'null'] as JsonFieldType[]).map((t) => (
                    <MenuItem key={t} value={t}>{t}</MenuItem>
                  ))}
                </Select>
              </FormControl>
              {row.type !== 'object' && row.type !== 'null' && (
                <TextField
                  size="small"
                  placeholder={row.type === 'array' ? 'item1, item2' : 'sample value'}
                  value={row.sampleValue}
                  onChange={(e) => {
                    const val = e.target.value;
                    update({ sampleValue: val });
                    if (val.trim() && !['string', 'number', 'boolean', 'object', 'array', 'null'].includes(val.trim())) {
                      setOutputMode('sample');
                    }
                  }}
                  sx={{ flex: 1, '& .MuiOutlinedInput-root': { bgcolor: '#262640', color: '#cbd5e1', fontSize: 13 } }}
                />
              )}
              <IconButton size="small" onClick={() => onChange(list.filter((_, i) => i !== idx))} sx={{ color: '#f87171' }}>
                <Delete fontSize="small" />
              </IconButton>
            </Box>
            {(row.type === 'object' || row.type === 'array') && (
              <Box sx={{ borderLeft: '2px solid rgba(139, 92, 246, 0.4)', pl: 1.5, py: 0.5 }}>
                {renderRows(row.children || [], (nextChildren) => update({ children: nextChildren }), depth + 1)}
                <Button
                  size="small"
                  startIcon={<Add />}
                  onClick={() => update({ children: [...(row.children || []), { id: uid(), key: '', type: 'string', sampleValue: '' }] })}
                  sx={{ mt: 0.5, textTransform: 'none', color: '#a5b4fc', fontSize: 11.5 }}
                >
                  Add Nested Field
                </Button>
              </Box>
            )}
          </Box>
        );
      })}
    </Box>
  );

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth sx={{ zIndex: 2200 }}
      PaperProps={{ sx: { bgcolor: '#1b1b2f', color: '#f1f5f9', border: '1px solid #4a4a6a', borderRadius: 2 } }}>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 2.5, py: 1.5, borderBottom: '1px solid #2e2e48', bgcolor: '#252540' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <DataObject sx={{ color: '#a5b4fc' }} />
          <Typography sx={{ fontSize: 15, fontWeight: 700 }}>{title}</Typography>
        </Box>
        <IconButton size="small" onClick={onClose} sx={{ color: '#cbd5e1' }}><Close fontSize="small" /></IconButton>
      </DialogTitle>
      <DialogContent sx={{ p: 2.5, display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1.35fr 1fr' }, gap: 2.5 }}>
        <Box>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.25 }}>
            <Typography sx={{ fontSize: 12, fontWeight: 700, color: '#a5b4fc', textTransform: 'uppercase' }}>Fields & Types</Typography>
            <Button
              size="small"
              startIcon={<Add />}
              onClick={() => setRows([...rows, { id: uid(), key: '', type: 'string', sampleValue: '' }])}
              sx={{ textTransform: 'none', color: '#c4b5fd', border: '1px solid rgba(139,92,246,0.45)', px: 1.25, py: 0.25 }}
            >
              Add Field
            </Button>
          </Box>
          {rows.length === 0 ? (
            <Box sx={{ p: 2, borderRadius: 1.5, border: '1px dashed #3f3f63', bgcolor: '#151526', textAlign: 'center' }}>
              <Typography sx={{ fontSize: 12.5, color: '#94a3b8' }}>
                No fields defined yet. Click <strong>+ Add Field</strong> to add keys to your JSON structure.
              </Typography>
            </Box>
          ) : (
            renderRows(rows, setRows)
          )}
        </Box>
        <Box sx={{ display: 'flex', flexDirection: 'column' }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
            <Typography sx={{ fontSize: 12, fontWeight: 700, color: '#34d399', textTransform: 'uppercase' }}>Generated JSON</Typography>
            <Box sx={{ display: 'flex', gap: 0.5 }}>
              {(['schema', 'sample'] as const).map((m) => (
                <Button key={m} size="small" onClick={() => setOutputMode(m)}
                  sx={{ fontSize: 11, py: 0.2, px: 1, textTransform: 'none', bgcolor: outputMode === m ? '#6366f1' : '#252540', color: '#fff' }}>
                  {m === 'schema' ? 'Type Schema' : 'Sample Values'}
                </Button>
              ))}
            </Box>
          </Box>
          <Box component="pre" sx={{ flex: 1, m: 0, p: 1.5, bgcolor: '#121222', border: '1px solid #2e2e48', borderRadius: 1.5, fontFamily: 'monospace', fontSize: 12, color: '#e2e8f0', overflow: 'auto', minHeight: 220 }}>
            {previewJson}
          </Box>
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 2.5, py: 1.5, borderTop: '1px solid #2e2e48', bgcolor: '#252540', gap: 1 }}>
        <Button size="small" onClick={onClose} sx={{ color: '#94a3b8', textTransform: 'none' }}>Cancel</Button>
        <Button size="small" variant="contained" onClick={() => { onApply(previewJson); onClose(); }} sx={{ bgcolor: '#6366f1', textTransform: 'none', fontWeight: 600 }}>
          Apply JSON Structure
        </Button>
      </DialogActions>
    </Dialog>
  );
}
