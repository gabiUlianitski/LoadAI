import React from 'react';
import { Box, Button, Chip, CircularProgress, LinearProgress, MenuItem, Select, TextField, Typography } from '@mui/material';
import { AutoFixHigh, Refresh } from '@mui/icons-material';
import ContentRegexBuilderModal from './ContentRegexBuilderModal';

interface Props {
  config: Record<string, any>;
  setConfig: React.Dispatch<React.SetStateAction<Record<string, any>>>;
  sampleRows: any[];
  detectingFields: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  statusMsg: { text: string; error?: boolean } | null;
  onPreview: (appendNext?: boolean) => void;
}

export const TextSourceStudioPanel: React.FC<Props> = ({ config, setConfig, sampleRows, detectingFields, loadingMore, hasMore, statusMsg, onPreview }) => {
  const [subTab, setSubTab] = React.useState<'fields' | 'samples'>('fields');
  const [rxOpen, setRxOpen] = React.useState(false);
  const srcLower = String(config.source_file || config.file_pattern || config.filename || '').trim().toLowerCase();
  const defaultMode = srcLower.endsWith('.md') ? 'by_heading' : srcLower.endsWith('.log') ? 'log_entries' : 'line';
  const textMode = String(config.text_mode || defaultMode);
  const parsedFields: any[] = Array.isArray(config.parsed_fields) ? config.parsed_fields : [];
  const selectedFields: string[] = Array.isArray(config.selected_fields) ? config.selected_fields : [];

  const toggleField = (name: string) => {
    const base = selectedFields.length > 0 ? selectedFields : parsedFields.map((f) => f.name);
    const next = base.includes(name) ? base.filter((x) => x !== name) : [...base, name];
    setConfig((prev) => ({ ...prev, selected_fields: next, output_fields: next }));
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box sx={{ p: 1.75, bgcolor: '#20203a', borderRadius: 1.5, border: '1px solid #38bdf8', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}>
          <Typography sx={{ fontSize: 12.5, fontWeight: 700, color: '#7dd3fc' }}>TEXT / MARKDOWN / LOG PARSING RULES</Typography>
          <Chip size="small" label={textMode === 'by_heading' ? 'Markdown Headings' : textMode === 'log_entries' ? 'Structured Log Parser' : 'Text Extraction'} sx={{ bgcolor: 'rgba(56,189,248,0.16)', color: '#bae6fd', fontSize: 11 }} />
        </Box>
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1.4fr 1fr 1fr' }, gap: 1.5 }}>
          <Box>
            <Typography sx={{ fontSize: 12, color: '#cbd5e1', mb: 0.5 }}>Extraction / Chunking Mode</Typography>
            <Select fullWidth size="small" value={textMode} onChange={(e) => setConfig({ ...config, text_mode: String(e.target.value) })} sx={{ bgcolor: '#1d1d33', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } }}>
              <MenuItem value="line">Line-by-Line (.txt / general)</MenuItem>
              <MenuItem value="paragraph">By Paragraph (Blank-line separated)</MenuItem>
              <MenuItem value="by_heading">Markdown: Split by Headings (# / ## / ###)</MenuItem>
              <MenuItem value="log_entries">Log File: Parse Timestamp, Level &amp; Stack Traces</MenuItem>
              <MenuItem value="fixed_window">Fixed Character Chunk + Overlap (RAG)</MenuItem>
              <MenuItem value="full_document">Full Document (1 record per file)</MenuItem>
            </Select>
          </Box>
          <Box>
            <Typography sx={{ fontSize: 12, color: '#cbd5e1', mb: 0.5 }}>Character Encoding</Typography>
            <Select fullWidth size="small" value={config.encoding || 'utf-8-sig'} onChange={(e) => setConfig({ ...config, encoding: String(e.target.value) })} sx={{ bgcolor: '#1d1d33', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } }}>
              <MenuItem value="utf-8-sig">UTF-8 (Auto-strip BOM)</MenuItem>
              <MenuItem value="utf-8">UTF-8</MenuItem>
              <MenuItem value="utf-16">UTF-16</MenuItem>
              <MenuItem value="cp1252">Windows-1252</MenuItem>
              <MenuItem value="cp1255">Windows-1255 (Hebrew)</MenuItem>
            </Select>
          </Box>
          <Box>
            <Typography sx={{ fontSize: 12, color: '#cbd5e1', mb: 0.5 }}>Skip Leading Lines</Typography>
            <TextField fullWidth size="small" type="number" value={config.skip_leading_lines ?? 0} onChange={(e) => setConfig({ ...config, skip_leading_lines: Math.max(0, parseInt(e.target.value, 10) || 0) })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#1d1d33', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } } }} />
          </Box>
        </Box>
        {textMode === 'fixed_window' && (
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
            <Box><Typography sx={{ fontSize: 12, color: '#cbd5e1', mb: 0.5 }}>Chunk Size (chars)</Typography><TextField fullWidth size="small" type="number" value={config.chunk_size ?? 1000} onChange={(e) => setConfig({ ...config, chunk_size: parseInt(e.target.value, 10) || 1000 })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#1d1d33', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } } }} /></Box>
            <Box><Typography sx={{ fontSize: 12, color: '#cbd5e1', mb: 0.5 }}>Overlap (chars)</Typography><TextField fullWidth size="small" type="number" value={config.chunk_overlap ?? 150} onChange={(e) => setConfig({ ...config, chunk_overlap: parseInt(e.target.value, 10) || 0 })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#1d1d33', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } } }} /></Box>
          </Box>
        )}
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: textMode === 'log_entries' ? '1fr 1fr 0.7fr' : '1.5fr 0.7fr' }, gap: 1.5 }}>
          {textMode === 'log_entries' && (
            <Box>
              <Typography sx={{ fontSize: 12, color: '#cbd5e1', mb: 0.5 }}>Log Severity Filter</Typography>
              <Select fullWidth size="small" value={config.log_levels || 'ALL'} onChange={(e) => setConfig({ ...config, log_levels: String(e.target.value) })} sx={{ bgcolor: '#1d1d33', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } }}>
                <MenuItem value="ALL">All Levels (TRACE .. FATAL)</MenuItem>
                <MenuItem value="ERROR,FATAL,CRITICAL">Errors Only (ERROR / FATAL)</MenuItem>
                <MenuItem value="WARN,ERROR,FATAL,CRITICAL">Warnings &amp; Errors</MenuItem>
                <MenuItem value="INFO">INFO Only</MenuItem>
              </Select>
            </Box>
          )}
          <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
              <Typography sx={{ fontSize: 12, color: '#cbd5e1' }}>Regex Filter (optional)</Typography>
              <Button size="small" startIcon={<AutoFixHigh sx={{ fontSize: 14 }} />} onClick={() => { if (sampleRows.length === 0) onPreview(false); setRxOpen(true); }} sx={{ py: 0, px: 1, minHeight: 22, fontSize: 11, color: '#7dd3fc', textTransform: 'none', bgcolor: 'rgba(56,189,248,0.12)', '&:hover': { bgcolor: 'rgba(56,189,248,0.22)' } }}>
                Regex Builder
              </Button>
            </Box>
            <TextField fullWidth size="small" placeholder="e.g. Ticket #\d+|ERROR" value={config.regex_filter || ''} onChange={(e) => setConfig({ ...config, regex_filter: e.target.value })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#1d1d33', color: '#fff', fontFamily: 'monospace', '& fieldset': { borderColor: '#3a3a5a' } } }} />
          </Box>
          <Box>
            <Typography sx={{ fontSize: 12, color: '#cbd5e1', mb: 0.5 }}>Filter Mode</Typography>
            <Select fullWidth size="small" value={config.regex_mode || 'include'} onChange={(e) => setConfig({ ...config, regex_mode: String(e.target.value) })} sx={{ bgcolor: '#1d1d33', color: '#fff', '& fieldset': { borderColor: '#3a3a5a' } }}>
              <MenuItem value="include">Include matching</MenuItem>
              <MenuItem value="exclude">Exclude matching</MenuItem>
            </Select>
          </Box>
        </Box>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2.5 }}>
          {[
            { key: 'skip_empty_lines', label: 'Skip empty lines', def: true },
            { key: 'trim_whitespace', label: 'Trim whitespace', def: true },
            { key: 'strip_frontmatter', label: 'Strip Markdown frontmatter (---)', def: true },
            { key: 'include_metadata', label: 'Include metadata fields', def: true },
          ].map((opt) => {
            const checked = config[opt.key] === undefined ? opt.def : Boolean(config[opt.key]);
            return (
              <Box key={opt.key} onClick={() => setConfig({ ...config, [opt.key]: !checked })} sx={{ display: 'flex', alignItems: 'center', gap: 0.8, cursor: 'pointer', userSelect: 'none' }}>
                <input type="checkbox" checked={checked} readOnly style={{ accentColor: '#38bdf8', width: 15, height: 15 }} />
                <Typography sx={{ fontSize: 12.5, color: '#e2e8f0' }}>{opt.label}</Typography>
              </Box>
            );
          })}
        </Box>
      </Box>
      <Box sx={{ p: 2, bgcolor: '#1a1a2e', borderRadius: 2, border: '1px solid #2d2d4a' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1, mb: 1.25 }}>
          <Typography sx={{ fontSize: 13.5, fontWeight: 600 }}>Output Fields ({selectedFields.length > 0 ? `${selectedFields.length} selected` : 'All fields'})</Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box sx={{ display: 'flex', bgcolor: '#111120', p: 0.35, borderRadius: 1.5, border: '1px solid #2d2d4a' }}>
              {(['fields', 'samples'] as const).map((k) => (
                <Box key={k} onClick={() => setSubTab(k)} sx={{ px: 1.25, py: 0.35, borderRadius: 1, cursor: 'pointer', fontSize: 12, fontWeight: 700, bgcolor: subTab === k ? '#0284c7' : 'transparent', color: subTab === k ? '#fff' : '#94a3b8' }}>
                  {k === 'fields' ? 'Fields' : `Sample Rows (${sampleRows.length})`}
                </Box>
              ))}
            </Box>
            <Button size="small" variant="outlined" startIcon={(detectingFields && !loadingMore) ? <CircularProgress size={14} sx={{ color: '#7dd3fc' }} /> : <Refresh />} disabled={detectingFields || loadingMore} onClick={() => onPreview(false)} sx={{ borderColor: '#0284c7', color: '#7dd3fc', textTransform: 'none' }}>
              {detectingFields && !loadingMore ? 'Parsing...' : 'Preview Fields & Rows'}
            </Button>
            {subTab === 'samples' && sampleRows.length > 0 && hasMore && (
              <Button size="small" variant="contained" disabled={detectingFields || loadingMore} onClick={() => onPreview(true)} sx={{ bgcolor: '#0284c7', textTransform: 'none', fontWeight: 600 }}>
                {loadingMore ? 'Loading...' : 'Load Next 20'}
              </Button>
            )}
          </Box>
        </Box>
        {(detectingFields || loadingMore) && <Box sx={{ mb: 1 }}><LinearProgress sx={{ height: 3, borderRadius: 2 }} /></Box>}
        {statusMsg && <Typography sx={{ fontSize: 12, color: statusMsg.error ? '#f87171' : '#34d399', mb: 1 }}>{statusMsg.text}</Typography>}
        {subTab === 'samples' ? (
          sampleRows.length === 0 ? <Typography sx={{ fontSize: 12.5, color: '#94a3b8' }}>Click "Preview Fields & Rows" to inspect parsed records.</Typography> : (
            <Box sx={{ overflowX: 'auto', maxHeight: 260, border: '1px solid #2d2d4a', borderRadius: 1.5 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, fontFamily: 'monospace' }}>
                <thead><tr style={{ background: '#111120', color: '#7dd3fc', textAlign: 'left' }}><th style={{ padding: '6px 8px' }}>#</th>{Object.keys(sampleRows[0] || {}).map((c) => <th key={c} style={{ padding: '6px 8px', whiteSpace: 'nowrap' }}>{c}</th>)}</tr></thead>
                <tbody>{sampleRows.map((r, idx) => <tr key={idx} style={{ borderBottom: '1px solid #23233d' }}><td style={{ padding: '6px 8px', color: '#64748b' }}>{idx + 1}</td>{Object.keys(sampleRows[0] || {}).map((c) => <td key={c} style={{ padding: '6px 8px', color: '#e2e8f0', maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={String(r?.[c] ?? '')}>{String(r?.[c] ?? '')}</td>)}</tr>)}</tbody>
              </table>
            </Box>
          )
        ) : parsedFields.length === 0 ? <Typography sx={{ fontSize: 12.5, color: '#94a3b8' }}>Click "Preview Fields & Rows" to detect schema.</Typography> : (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
            {parsedFields.map((f) => {
              const checked = selectedFields.length === 0 || selectedFields.includes(f.name);
              return (
                <Box key={f.name} onClick={() => toggleField(f.name)} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 0.85, borderRadius: 1.2, bgcolor: '#141426', border: '1px solid #262640', cursor: 'pointer' }}>
                  <input type="checkbox" checked={checked} readOnly style={{ accentColor: '#38bdf8' }} />
                  <Typography sx={{ fontSize: 12.5, fontWeight: 700, color: '#f1f5f9', minWidth: 150, fontFamily: 'monospace' }}>{f.name}</Typography>
                  <Chip size="small" label={f.type} sx={{ height: 20, fontSize: 10.5, bgcolor: '#1e293b', color: '#7dd3fc' }} />
                  <Typography sx={{ fontSize: 12, color: '#94a3b8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{String(f.sample ?? '')}</Typography>
                </Box>
              );
            })}
          </Box>
        )}
      </Box>
      <ContentRegexBuilderModal
        open={rxOpen}
        onClose={() => setRxOpen(false)}
        initialValue={config.regex_filter || ''}
        filterMode={config.regex_mode || 'include'}
        sampleItems={sampleRows.map((r) => String(r?.text ?? r?.message ?? (typeof r === 'object' ? Object.values(r).join(' ') : r)))}
        onApply={(rawRx) => setConfig((prev) => ({ ...prev, regex_filter: rawRx }))}
      />
    </Box>
  );
};
