import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, Dialog, IconButton, TextField, Tooltip, Typography } from '@mui/material';
import { ChevronRight, Close, DataObject, Functions, Input, Save } from '@mui/icons-material';

export interface FlowVarItem { name: string; type?: string; defaultValue?: string; currentValue?: string; }

export interface ExprOpItem { token: string; desc: string; insert?: string; }

interface Props {
  open: boolean; value: string; flowVariables?: FlowVarItem[]; globalVariables?: FlowVarItem[];
  inputFields?: string[]; tableFields?: string[]; tableName?: string;
  operators?: ExprOpItem[]; title?: string; subtitle?: string; placeholder?: string; applyLabel?: string;
  onApply: (nextValue: string) => void; onClose: () => void;
}

const OPS = [
  { token: 'site:', desc: 'Restrict to domain (e.g. site:yad2.co.il)' },
  { token: '""', desc: 'Exact phrase match', insert: '"exact phrase"' },
  { token: 'OR', desc: 'Match either term (A OR B)', insert: ' OR ' },
  { token: '-', desc: 'Exclude term (e.g. -rent)' },
  { token: 'intitle:', desc: 'Keyword in page title' },
  { token: 'inurl:', desc: 'Keyword in URL path' },
  { token: 'filetype:', desc: 'File type (pdf, csv, json)' },
  { token: 'after:', desc: 'Published after YYYY-MM-DD' },
];

export default function SearchQueryExpressionDialog({ open, value, flowVariables = [], globalVariables = [], inputFields = [], tableFields = [], tableName = '', operators, title, subtitle, placeholder, applyLabel, onApply, onClose }: Props) {
  const [draft, setDraft] = useState(value || '');
  const [exp, setExp] = useState<Record<string, boolean>>({ tbl: true, op: true, inp: true, vars: true });
  const opList = operators || OPS;
  const taRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => { if (open) setDraft(value || ''); }, [open, value]);

  const insertAtCursor = (snippet: string) => {
    const ta = taRef.current;
    const text = draft || '';
    const start = ta && typeof ta.selectionStart === 'number' ? ta.selectionStart : text.length;
    const end = ta && typeof ta.selectionEnd === 'number' ? ta.selectionEnd : text.length;
    setDraft(text.slice(0, start) + snippet + text.slice(end));
    requestAnimationFrame(() => {
      if (taRef.current) { taRef.current.focus(); taRef.current.setSelectionRange(start + snippet.length, start + snippet.length); }
    });
  };

  const preview = useMemo(() => {
    const map: Record<string, string> = {};
    flowVariables.forEach((v) => { if (v?.name) map[v.name] = String(v.currentValue ?? v.defaultValue ?? ''); });
    globalVariables.forEach((g) => { if (g?.name) { const val = String(g.currentValue ?? g.defaultValue ?? ''); map['global.' + g.name] = val; if (!(g.name in map)) map[g.name] = val; } });
    return (draft || '').replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (m, k) => { const key = String(k).trim(); return key in map && map[key] !== '' ? map[key] : m; });
  }, [draft, flowVariables, globalVariables]);

  const secHdr = (key: string, icon: React.ReactNode, label: string) => (
    <Box onClick={() => setExp((p) => ({ ...p, [key]: !p[key] }))} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, p: 0.75, cursor: 'pointer', bgcolor: '#252540', borderBottom: '1px solid #3a3a5a', '&:hover': { bgcolor: '#2a2a4a' } }}>
      <ChevronRight sx={{ fontSize: 14, color: '#cbd5e1', transform: exp[key] ? 'rotate(90deg)' : 'none', transition: 'transform 0.2s' }} />
      {icon}
      <Typography sx={{ fontSize: 13, color: '#e2e8f0', fontWeight: 600 }}>{label}</Typography>
    </Box>
  );

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth PaperProps={{ sx: { bgcolor: '#1e1e36', color: '#fff', borderRadius: 2.5, border: '1px solid #3a3a5a', overflow: 'hidden' } }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 2, py: 1.25, borderBottom: '1px solid #3a3a5a', background: 'linear-gradient(135deg, #2a2a48 0%, #3a3a5a 100%)' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Box sx={{ width: 32, height: 32, borderRadius: 1.5, background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 15, fontWeight: 700, fontFamily: 'monospace' }}>fx</Box>
          <Box>
            <Typography sx={{ fontSize: 14, fontWeight: 600 }}>{title || 'Search Query Expression Builder'}</Typography>
            <Typography sx={{ fontSize: 12, color: '#cbd5e1' }}>{subtitle || 'Insert variables, input fields, and operators'}</Typography>
          </Box>
        </Box>
        <IconButton size="small" onClick={onClose} sx={{ color: '#e2e8f0' }}><Close sx={{ fontSize: 18 }} /></IconButton>
      </Box>

      <Box sx={{ p: 2, display: 'flex', gap: 2, minHeight: 370 }}>
        <Box sx={{ width: 245, flexShrink: 0, bgcolor: '#1a1a2e', borderRadius: 1, border: '1px solid #3a3a5a', overflow: 'hidden', alignSelf: 'flex-start' }}>
          {tableFields.length > 0 && secHdr('tbl', <DataObject sx={{ fontSize: 14, color: '#38bdf8' }} />, `${tableName || 'Table'} Fields (${tableFields.length})`)}
          {tableFields.length > 0 && exp.tbl && <Box sx={{ p: 0.5, maxHeight: 130, overflowY: 'auto' }}>{tableFields.map((tf) => (
            <Box key={tf} onClick={() => insertAtCursor('{' + tf + '}')} sx={{ px: 1, py: 0.4, cursor: 'pointer', borderRadius: 0.5, '&:hover': { bgcolor: '#3a3a5a' } }}>
              <Typography sx={{ fontSize: 12.5, color: '#38bdf8', fontFamily: 'monospace' }}>{'{' + tf + '}'}</Typography>
            </Box>
          ))}</Box>}

          {secHdr('op', <Functions sx={{ fontSize: 14, color: '#8b5cf6' }} />, operators ? 'Formula Operators' : 'Search Operators')}
          {exp.op && <Box sx={{ maxHeight: 150, overflowY: 'auto' }}>{opList.map((o) => (
            <Tooltip key={o.token} title={o.desc} placement="left" arrow>
              <Box onClick={() => insertAtCursor(o.insert || o.token)} sx={{ px: 1.5, py: 0.45, cursor: 'pointer', borderBottom: '1px solid #24243c', '&:hover': { bgcolor: '#3a3a5a' } }}>
                <Typography sx={{ fontSize: 12.5, color: '#c4b5fd', fontFamily: 'monospace', fontWeight: 600 }}>{o.token}</Typography>
                <Typography sx={{ fontSize: 11, color: '#94a3b8' }} noWrap>{o.desc}</Typography>
              </Box>
            </Tooltip>
          ))}</Box>}

          {secHdr('inp', <Input sx={{ fontSize: 14, color: '#22c55e' }} />, `Input Fields (${inputFields.length})`)}
          {exp.inp && <Box sx={{ p: 0.5, maxHeight: 100, overflowY: 'auto' }}>
            {inputFields.length === 0 ? <Typography sx={{ fontSize: 12, color: '#94a3b8', p: 0.75 }}>No upstream fields</Typography> : inputFields.map((fn) => (
              <Box key={fn} onClick={() => insertAtCursor('{{' + fn + '}}')} sx={{ px: 1, py: 0.4, cursor: 'pointer', borderRadius: 0.5, '&:hover': { bgcolor: '#3a3a5a' } }}>
                <Typography sx={{ fontSize: 12.5, color: '#4ade80', fontFamily: 'monospace' }}>{'{{' + fn + '}}'}</Typography>
              </Box>
            ))}
          </Box>}

          {secHdr('vars', <DataObject sx={{ fontSize: 14, color: '#a855f7' }} />, `Workflow Variables (${flowVariables.length})`)}
          {exp.vars && <Box sx={{ p: 0.5, maxHeight: 100, overflowY: 'auto' }}>
            {flowVariables.length === 0 ? <Typography sx={{ fontSize: 12, color: '#94a3b8', p: 0.75 }}>No variables defined</Typography> : flowVariables.map((v) => (
              <Box key={v.name} onClick={() => insertAtCursor('{{' + v.name + '}}')} sx={{ display: 'flex', justifyContent: 'space-between', px: 1, py: 0.4, cursor: 'pointer', borderRadius: 0.5, '&:hover': { bgcolor: '#3a3a5a' } }}>
                <Typography sx={{ fontSize: 12.5, color: '#d8b4fe', fontFamily: 'monospace' }}>{'{{' + v.name + '}}'}</Typography>
                <Typography sx={{ fontSize: 11.5, color: '#94a3b8' }}>{v.type || 'string'}</Typography>
              </Box>
            ))}
          </Box>}
        </Box>

        <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <Typography sx={{ fontSize: 12.5, color: '#cbd5e1' }}>Click any operator or variable on the left to insert at cursor:</Typography>
          <TextField fullWidth multiline rows={7} inputRef={taRef} value={draft} onChange={(e) => setDraft(e.target.value)}
            placeholder={placeholder || 'e.g. site:yad2.co.il "{{city}}" {{topic}} -rent'} inputProps={{ spellCheck: false }}
            sx={{ '& .MuiInputBase-root': { bgcolor: '#121224', color: '#f8fafc' }, '& fieldset': { borderColor: '#4a4a6a' }, '& .MuiInputBase-input': { fontFamily: "'Cascadia Code', 'Consolas', monospace", fontSize: 14 } }} />
          <Box sx={{ p: 1.5, borderRadius: 1.5, bgcolor: '#141428', border: '1px solid #323254' }}>
            <Typography sx={{ fontSize: 11.5, color: '#94a3b8', fontWeight: 600, mb: 0.5 }}>Resolved Query Preview</Typography>
            <Typography sx={{ fontSize: 13, color: preview ? '#34d399' : '#64748b', fontFamily: 'monospace', wordBreak: 'break-word' }}>{preview || '(empty query)'}</Typography>
          </Box>
        </Box>
      </Box>

      <Box sx={{ display: 'flex', gap: 1, px: 2, py: 1.25, borderTop: '1px solid #3a3a5a', bgcolor: '#252540' }}>
        <Button variant="contained" size="small" startIcon={<Save sx={{ fontSize: 14 }} />} onClick={() => { onApply(draft); onClose(); }} sx={{ px: 2, py: 0.5, fontSize: 13, background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', fontWeight: 600 }}>{applyLabel || 'Apply Query'}</Button>
        <Button variant="outlined" size="small" onClick={onClose} sx={{ px: 2, py: 0.5, fontSize: 13, color: '#f1f5f9', borderColor: '#4a4a6a' }}>Cancel</Button>
      </Box>
    </Dialog>
  );
}
