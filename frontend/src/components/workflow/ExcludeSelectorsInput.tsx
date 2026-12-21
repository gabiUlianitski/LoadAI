import React, { useState } from 'react';
import { Box, Typography } from '@mui/material';

export const ExcludeSelectorsInput: React.FC<{ value: string; onChange: (v: string) => void }> = ({ value, onChange }) => {
  const [draft, setDraft] = useState('');
  const tags = String(value || '').split(',').map((s) => s.trim()).filter(Boolean);
  const commit = (next: string[]) => onChange(next.join(', '));
  const addTag = (raw: string) => {
    const parts = raw.split(',').map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return;
    const next = [...tags];
    for (const p of parts) {
      if (!next.some((t) => t.toLowerCase() === p.toLowerCase())) next.push(p);
    }
    commit(next);
  };
  const removeTag = (idx: number) => commit(tags.filter((_, i) => i !== idx));
  const badgeStyle = (t: string) =>
    t.startsWith('#')
      ? { bg: 'rgba(139,92,246,0.16)', border: 'rgba(167,139,250,0.45)', color: '#ddd6fe', dot: '#a78bfa' }
      : t.startsWith('.')
      ? { bg: 'rgba(14,165,233,0.15)', border: 'rgba(56,189,248,0.42)', color: '#bae6fd', dot: '#38bdf8' }
      : { bg: 'rgba(244,63,94,0.15)', border: 'rgba(251,113,133,0.42)', color: '#fecdd3', dot: '#fb7185' };
  return (
    <Box sx={{ p: 1.25, borderRadius: 1.5, bgcolor: '#121224', border: '1px solid #353558', '&:focus-within': { borderColor: '#7c4dff', boxShadow: '0 0 0 2px rgba(124,77,255,0.18)' } }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: tags.length ? 1 : 0.5 }}>
        <Typography sx={{ fontSize: 11, color: '#94a3b8', fontWeight: 600 }}>
          {tags.length} active {tags.length === 1 ? 'rule' : 'rules'} · tag / .class / #id
        </Typography>
        {tags.length > 0 && (
          <Typography onClick={() => commit([])} sx={{ fontSize: 11, color: '#94a3b8', cursor: 'pointer', px: 0.75, borderRadius: 1, '&:hover': { color: '#fca5a5', bgcolor: 'rgba(239,68,68,0.12)' } }}>
            Clear all
          </Typography>
        )}
      </Box>
      {tags.length > 0 && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.65, mb: 1, maxHeight: 150, overflowY: 'auto' }}>
          {tags.map((tag, idx) => {
            const st = badgeStyle(tag);
            return (
              <Box key={`${tag}-${idx}`} sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.6, px: 0.9, py: 0.35, borderRadius: '999px', bgcolor: st.bg, border: `1px solid ${st.border}`, color: st.color, fontFamily: 'monospace', fontSize: 11.5 }}>
                <Box component="span" sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: st.dot }} />
                <span>{tag}</span>
                <Box component="span" onClick={() => removeTag(idx)} sx={{ ml: 0.25, width: 15, height: 15, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', '&:hover': { bgcolor: 'rgba(255,255,255,0.18)', color: '#fff' } }}>×</Box>
              </Box>
            );
          })}
        </Box>
      )}
      <Box component="input" value={draft} onChange={(e: React.ChangeEvent<HTMLInputElement>) => { const v = e.target.value; if (v.includes(',')) { addTag(v); setDraft(''); } else setDraft(v); }} onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter' && draft.trim()) { e.preventDefault(); addTag(draft); setDraft(''); } else if (e.key === 'Backspace' && !draft && tags.length) removeTag(tags.length - 1); }} onBlur={() => { if (draft.trim()) { addTag(draft); setDraft(''); } }} placeholder="Type tag, .class, or #id and press Enter..." sx={{ width: '100%', bgcolor: '#0b0b18', border: '1px solid #282846', borderRadius: 1, px: 1.1, py: 0.65, color: '#e2e8f0', fontFamily: 'monospace', fontSize: 12, outline: 'none', '&:focus': { borderColor: '#6366f1' } }} />
    </Box>
  );
};
