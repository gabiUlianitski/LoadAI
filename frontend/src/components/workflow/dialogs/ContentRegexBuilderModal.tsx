import React, { useEffect, useState } from 'react';
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Stack, TextField, Typography } from '@mui/material';
import { AutoFixHigh, Close } from '@mui/icons-material';

function analyzeContentSuggestions(rawLine: string) {
  const s = (rawLine || '').trim();
  if (!s) return [];
  const esc = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const out: Array<{ label: string; desc: string; pattern: string }> = [];
  if (/^#{1,6}\s+/.test(s)) out.push({ label: 'Markdown Headings', desc: 'Matches #, ##, ### headings', pattern: '^#{1,6}\\s+.+$' });
  const lvlMatch = s.match(/\[(TRACE|DEBUG|INFO|WARN|WARNING|ERROR|FATAL|CRITICAL)\]/i);
  if (lvlMatch) {
    out.push({ label: `Log Level [${lvlMatch[1].toUpperCase()}]`, desc: `Matches [${lvlMatch[1].toUpperCase()}] entries`, pattern: `\\[${esc(lvlMatch[1].toUpperCase())}\\]` });
    out.push({ label: 'Errors & Warnings Only', desc: 'Matches WARN, ERROR, FATAL', pattern: '\\[(WARN|WARNING|ERROR|FATAL|CRITICAL)\\]' });
  }
  const idMatch = s.match(/(Ticket\s*#\d+|#\d+)/i);
  if (idMatch) out.push({ label: 'Ticket / Record ID', desc: 'Matches #1234 style IDs', pattern: idMatch[0].toLowerCase().startsWith('ticket') ? 'Ticket\\s*#\\d+' : '#\\d+' });
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) out.push({ label: 'Timestamped Lines', desc: 'Starts with YYYY-MM-DD', pattern: '^\\d{4}-\\d{2}-\\d{2}[T ]\\d{2}:\\d{2}:\\d{2}' });
  const words = s.split(/\s+/).filter((w) => w.length >= 4 && /^[A-Za-z0-9_-]+$/.test(w));
  if (words.length > 0) out.push({ label: `Contains "${words[0]}"`, desc: 'Keyword match', pattern: esc(words[0]) });
  out.push({ label: 'Exact Line Match', desc: 'Matches this exact line', pattern: `^${esc(s)}$` });
  return out.slice(0, 4);
}

interface Props {
  open: boolean;
  onClose: () => void;
  initialValue?: string;
  filterMode?: string;
  sampleItems?: string[];
  onApply: (rawRegex: string) => void;
}

export default function ContentRegexBuilderModal({
  open, onClose, initialValue = '', filterMode = 'include', sampleItems = [], onApply,
}: Props) {
  const [sampleLine, setSampleLine] = useState('');
  const [customRegex, setCustomRegex] = useState('');

  useEffect(() => {
    if (!open) return;
    const first = (sampleItems && sampleItems[0]) || '';
    setSampleLine(first);
    const raw = String(initialValue || '').trim();
    setCustomRegex(raw || (first ? (analyzeContentSuggestions(first)[0]?.pattern || '') : ''));
  }, [open]);

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth PaperProps={{ sx: { bgcolor: '#0b1120', color: '#f8fafc', border: '1px solid rgba(56,189,248,0.38)', borderRadius: 3.5 } }}>
      <DialogTitle sx={{ px: 3, py: 2, borderBottom: '1px solid rgba(148,163,184,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', bgcolor: 'rgba(15,23,42,0.65)' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Box sx={{ width: 36, height: 36, borderRadius: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(135deg, #0284c7 0%, #38bdf8 100%)' }}><AutoFixHigh sx={{ color: '#fff', fontSize: 19 }} /></Box>
          <Box>
            <Typography sx={{ fontSize: 15.5, fontWeight: 700, color: '#f8fafc' }}>Content Regex Builder &amp; Live Sample Tester</Typography>
            <Typography sx={{ fontSize: 11.5, color: '#94a3b8' }}>Build and test line/block regex filters live against sample rows from your file</Typography>
          </Box>
        </Box>
        <Button size="small" onClick={onClose} sx={{ minWidth: 30, width: 30, height: 30, color: '#94a3b8' }}><Close sx={{ fontSize: 18 }} /></Button>
      </DialogTitle>
      <DialogContent sx={{ p: 3, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Box sx={{ p: 2, borderRadius: 2.5, bgcolor: 'rgba(15,23,42,0.72)', border: '1px solid rgba(148,163,184,0.14)' }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
            <Typography sx={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#7dd3fc' }}>Step 1 - Sample Line / Record (Click any row below to load)</Typography>
            <Chip label={`Mode: ${filterMode === 'exclude' ? 'Exclude Matching' : 'Include Matching'}`} size="small" sx={{ height: 20, fontSize: 10.5, bgcolor: 'rgba(56,189,248,0.14)', color: '#7dd3fc' }} />
          </Box>
          <TextField fullWidth size="small" value={sampleLine} onChange={(e) => { const v = e.target.value; setSampleLine(v); const f = analyzeContentSuggestions(v)[0]; if (f && !customRegex) setCustomRegex(f.pattern); }} placeholder="Click a sample row below or paste a sample line..." sx={{ '& .MuiOutlinedInput-root': { bgcolor: 'rgba(2,6,23,0.75)', color: '#f8fafc', fontFamily: 'monospace', fontSize: 13, borderRadius: 2 } }} />
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.25 }}>
          {analyzeContentSuggestions(sampleLine).map((sug) => {
            const active = customRegex === sug.pattern;
            return (
              <Box key={sug.label} onClick={() => setCustomRegex(sug.pattern)} sx={{ p: 1.4, borderRadius: 2, cursor: 'pointer', border: '1px solid', borderColor: active ? '#38bdf8' : 'rgba(148,163,184,0.16)', bgcolor: active ? 'rgba(56,189,248,0.15)' : 'rgba(15,23,42,0.55)', '&:hover': { borderColor: '#38bdf8' } }}>
                <Typography sx={{ fontSize: 12.5, fontWeight: 700, color: active ? '#fff' : '#e2e8f0', mb: 0.3 }}>{sug.label}</Typography>
                <Typography sx={{ fontSize: 11, color: '#94a3b8', mb: 0.6 }}>{sug.desc}</Typography>
                <Box sx={{ px: 1, py: 0.35, borderRadius: 1, bgcolor: 'rgba(2,6,23,0.85)', fontFamily: 'monospace', fontSize: 11.5, color: '#7dd3fc', overflowX: 'auto' }}>{sug.pattern}</Box>
              </Box>
            );
          })}
        </Box>
        <Box sx={{ p: 2, borderRadius: 2.5, bgcolor: 'rgba(15,23,42,0.72)', border: '1px solid rgba(148,163,184,0.14)' }}>
          <Typography sx={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#38bdf8', mb: 1 }}>Step 2 - Regex Pattern &amp; Live Sample Results</Typography>
          <TextField fullWidth size="small" value={customRegex} onChange={(e) => setCustomRegex(e.target.value)} placeholder="Enter regular expression..." sx={{ '& .MuiOutlinedInput-root': { bgcolor: 'rgba(2,6,23,0.85)', color: '#7dd3fc', fontFamily: 'monospace', fontSize: 13.5, borderRadius: 2 } }} />
          {(() => {
            const rxStr = customRegex.trim();
            let rx: RegExp | null = null;
            if (rxStr) {
              try { rx = new RegExp(rxStr); } catch (err: any) { return <Typography sx={{ mt: 1, fontSize: 11.5, color: '#f87171' }}>Invalid regex: {err?.message}</Typography>; }
            }
            const items = (sampleItems || []).filter(Boolean);
            const matched = rx ? items.filter((ln) => rx!.test(ln)) : items;
            const keptCount = filterMode === 'exclude' ? items.length - matched.length : matched.length;
            return (
              <Box sx={{ mt: 1.25 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.75 }}>
                  <Typography sx={{ fontSize: 12, color: '#94a3b8' }}>{items.length > 0 ? 'Click any sample row below to load into Step 1' : 'No sample rows loaded yet ? click "Preview Fields & Rows" first'}</Typography>
                  {items.length > 0 && <Chip size="small" label={`${keptCount} of ${items.length} sample rows kept (${matched.length} hits)`} sx={{ height: 21, fontSize: 11, fontWeight: 700, bgcolor: keptCount > 0 ? 'rgba(16,185,129,0.16)' : 'rgba(239,68,68,0.14)', color: keptCount > 0 ? '#34d399' : '#fca5a5' }} />}
                </Box>
                {items.length > 0 && (
                  <Box sx={{ maxHeight: 165, overflowY: 'auto', borderRadius: 1.5, bgcolor: 'rgba(2,6,23,0.8)', border: '1px solid rgba(148,163,184,0.18)', p: 0.75, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    {items.map((ln, idx) => {
                      const isHit = rx ? rx.test(ln) : true;
                      const isKept = filterMode === 'exclude' ? !isHit : isHit;
                      const isSelected = sampleLine === ln;
                      return (
                        <Box key={idx} onClick={() => setSampleLine(ln)} sx={{ px: 1, py: 0.55, borderRadius: 1, cursor: 'pointer', fontFamily: 'monospace', fontSize: 11.5, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, bgcolor: isSelected ? 'rgba(56,189,248,0.18)' : (isKept ? 'rgba(16,185,129,0.1)' : 'rgba(239,68,68,0.06)'), color: isKept ? '#6ee7b7' : '#94a3b8', border: '1px solid', borderColor: isSelected ? '#38bdf8' : (isKept ? 'rgba(52,211,153,0.28)' : 'transparent') }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ln}</span>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexShrink: 0 }}>
                            {isSelected && <span style={{ fontSize: 10, fontWeight: 700, color: '#38bdf8', background: 'rgba(56,189,248,0.16)', padding: '1px 5px', borderRadius: 4 }}>SAMPLE</span>}
                            <span style={{ fontSize: 10.5, fontWeight: 700, color: isKept ? '#34d399' : '#f87171' }}>{isKept ? 'KEEP' : 'SKIP'}</span>
                          </Box>
                        </Box>
                      );
                    })}
                  </Box>
                )}
              </Box>
            );
          })()}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2, borderTop: '1px solid rgba(148,163,184,0.12)', bgcolor: 'rgba(15,23,42,0.65)', justifyContent: 'space-between' }}>
        <Typography sx={{ fontSize: 11.5, color: '#64748b' }}>Applies directly to <strong style={{ color: '#7dd3fc' }}>Regex Filter</strong></Typography>
        <Stack direction="row" spacing={1.25}>
          <Button size="small" onClick={onClose} sx={{ color: '#94a3b8', textTransform: 'none', px: 2 }}>Cancel</Button>
          <Button size="small" variant="contained" onClick={() => { if (customRegex.trim()) { onApply(customRegex.trim()); onClose(); } }} disabled={!customRegex.trim()} sx={{ background: 'linear-gradient(135deg, #0284c7 0%, #38bdf8 100%)', textTransform: 'none', fontWeight: 600, px: 2.5 }}>Apply Content Regex</Button>
        </Stack>
      </DialogActions>
    </Dialog>
  );
}
