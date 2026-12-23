import { Dialog, DialogTitle, DialogContent, DialogActions, Stack } from '@mui/material';
import React, { useState } from 'react';
import { Box, Typography, TextField, Button, Select, MenuItem, FormControl, Chip, CircularProgress, Switch, Tabs, Tab, Checkbox, FormControlLabel } from '@mui/material';
import { FolderOpen, AutoFixHigh, Close, Storage, Hub, Email, Forum, PlayArrow, CheckCircle, PauseCircle, FilterAlt, Schedule, Science } from '@mui/icons-material';
import ConnectorSelect from './ConnectorSelect';
interface EventTriggerConfigPanelProps { config: Record<string, any>; setConfig: React.Dispatch<React.SetStateAction<Record<string, any>>>; eventTables: any[]; loadingEventTables: boolean; pollingEvent: boolean; eventPollMsg: string | null; handleTestPollEvent: () => void; onOpenFolderPicker: (fieldName: string) => void; }
const SOURCE_OPTIONS = [
  { value: 'Local Folder (New File)', label: 'Local Folder', sub: 'Watch directory for new files', icon: <FolderOpen sx={{ fontSize: 18 }} />, accent: '#38bdf8' },
  { value: 'Database Table (New / Updated Row)', label: 'Database Table', sub: 'Poll table via watermark column', icon: <Storage sx={{ fontSize: 18 }} />, accent: '#818cf8' },
];
const INTERVAL_OPTIONS = ['30 seconds', '1 minute', '5 minutes', '15 minutes', '1 hour'];
export const EventTriggerConfigPanel: React.FC<EventTriggerConfigPanelProps> = ({ config, setConfig, eventTables, loadingEventTables, pollingEvent, eventPollMsg, handleTestPollEvent, onOpenFolderPicker }) => {
  const [tab, setTab] = useState(0);
  const [regexBuilderOpen, setRegexBuilderOpen] = useState(false);
  const [sampleFilename, setSampleFilename] = useState('');
  const [customRegex, setCustomRegex] = useState('');

  const analyzeFilenameSuggestions = (rawName: string) => {
    const clean = (rawName || '').trim().split(/[\\/]/).pop() || '';
    if (!clean) return [];
    const dotIdx = clean.lastIndexOf('.');
    const stem = dotIdx > 0 ? clean.slice(0, dotIdx) : clean;
    const ext = dotIdx > 0 ? clean.slice(dotIdx) : '';
    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const extRx = ext ? esc(ext) : '';
    const tokenRx = /([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}|\d{4}-\d{2}-\d{2}|\d{4}_\d{2}_\d{2}|\d{8}|\d+|[^0-9a-fA-F]+|[0-9a-fA-F]+)/g;
    const parts = stem.match(tokenRx) || [stem];
    const smartStem = parts.map((part) => {
      if (/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(part)) return '[0-9a-fA-F-]{36}';
      if (/^\d{4}-\d{2}-\d{2}$/.test(part)) return '\\d{4}-\\d{2}-\\d{2}';
      if (/^\d{4}_\d{2}_\d{2}$/.test(part)) return '\\d{4}_\\d{2}_\\d{2}';
      if (/^\d{8}$/.test(part)) return '\\d{8}';
      if (/^\d+$/.test(part)) return '\\d+';
      return esc(part);
    }).join('');
    const prefixMatch = stem.match(/^([A-Za-z_-]+)/);
    const prefix = prefixMatch ? prefixMatch[1] : '';
    const out = [
      { label: 'Smart Structure Match', desc: 'Dynamic dates & numbers with exact separators', pattern: `^${smartStem}${extRx}$` },
    ];
    if (prefix && prefix !== stem) {
      out.push({ label: `Prefix "${prefix}*" + Extension`, desc: `Starts with "${prefix}"${ext ? ` ending in ${ext}` : ''}`, pattern: `^${esc(prefix)}.*${extRx}$` });
    }
    if (ext) {
      out.push({ label: `Any *${ext} File`, desc: `All files with ${ext} extension`, pattern: `^.+${extRx}$` });
    }
    out.push({ label: 'Exact Filename Only', desc: 'Matches this exact filename strictly', pattern: `^${esc(clean)}$` });
    return out;
  };

  const openRegexBuilder = () => {
    const wt = String(config.watch_target || '').trim();
    const leaf = wt.split(/[\\/]/).pop() || '';
    const isMask = leaf.startsWith('regex:') || leaf.startsWith('^') || leaf.includes('*');
    const sample = !isMask && leaf.includes('.') ? leaf : 'invoice_2026-12-22_001.pgp';
    const rx = analyzeFilenameSuggestions(sample)[0]?.pattern || '^.+\.pgp$';
    setSampleFilename(sample);
    setCustomRegex(rx);
    setRegexBuilderOpen(true);
  };

  const applyRegexToTarget = () => {
    const rx = customRegex.trim();
    if (!rx) return;
    const wt = String(config.watch_target || '').trim();
    if (wt) {
      const parts = wt.split(/([\\/])/);
      const last = parts[parts.length - 1] || '';
      const isLeaf = last.startsWith('regex:') || last.startsWith('^') || last.includes('*') || last.includes('.');
      const baseDir = isLeaf ? parts.slice(0, -1).join('').replace(/[\\/]+$/, '') : wt.replace(/[\\/]+$/, '');
      const sep = wt.includes('/') && !wt.includes(String.fromCharCode(92)) ? '/' : String.fromCharCode(92);
      setConfig({ ...config, watch_target: baseDir ? `${baseDir}${sep}regex:${rx}` : `regex:${rx}`, event_filter: `regex:${rx}` });
    } else {
      setConfig({ ...config, event_filter: `regex:${rx}` });
    }
    setRegexBuilderOpen(false);
  };
  const src = config.platform || 'Local Folder (New File)';
  const isFolder = src === 'Local Folder (New File)';
  const isDb = src === 'Database Table (New / Updated Row)';
  const isEnabled = config.is_enabled !== false;
  const inputSx = { '& .MuiOutlinedInput-root': { bgcolor: '#16162a', color: '#f8fafc', borderRadius: 1.5, '& fieldset': { borderColor: '#363656' }, '&:hover fieldset': { borderColor: '#6366f1' }, '&.Mui-focused fieldset': { borderColor: '#8b5cf6' } }, '& .MuiOutlinedInput-input': { color: '#f8fafc', '&::placeholder': { color: '#64748b', opacity: 1 } }, '& .MuiSelect-icon': { color: '#94a3b8' } };
  const menuProps = { sx: { zIndex: 2000 }, PaperProps: { sx: { bgcolor: '#22223a', color: '#f1f5f9', border: '1px solid #3f3f63', maxHeight: 300, '& .MuiMenuItem-root': { fontSize: 13, '&:hover': { bgcolor: '#323254' }, '&.Mui-selected': { bgcolor: 'rgba(99, 102, 241, 0.28)' } } } } };
  const selectedTableObj = eventTables.find((t: any) => t.name === config.watch_target);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box sx={{ p: 1.75, borderRadius: 2, background: 'linear-gradient(135deg, rgba(99,102,241,0.14) 0%, rgba(15,23,42,0.7) 100%)', border: '1px solid rgba(129,140,248,0.32)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, flexWrap: 'wrap' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
          <Chip icon={isEnabled ? <CheckCircle sx={{ fontSize: 15, color: '#34d399 !important' }} /> : <PauseCircle sx={{ fontSize: 15, color: '#94a3b8 !important' }} />} label={isEnabled ? 'Watcher Active' : 'Watcher Paused'} size='small' sx={{ fontWeight: 700, fontSize: 11.5, bgcolor: isEnabled ? 'rgba(16,185,129,0.16)' : 'rgba(148,163,184,0.14)', color: isEnabled ? '#34d399' : '#cbd5e1', border: `1px solid ${isEnabled ? 'rgba(52,211,153,0.4)' : 'rgba(148,163,184,0.3)'}` }} />
          <Typography sx={{ fontSize: 12, color: '#cbd5e1', fontFamily: 'monospace' }}>{config.watch_target ? config.watch_target : 'No target configured yet'}</Typography>
        </Box>
        <Button size='small' variant='contained' startIcon={pollingEvent ? <CircularProgress size={14} color='inherit' /> : <PlayArrow />} onClick={handleTestPollEvent} disabled={pollingEvent || !config.watch_target} sx={{ textTransform: 'none', fontWeight: 700, fontSize: 12, borderRadius: 1.5, px: 1.75, background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', '&:disabled': { bgcolor: '#2e2e4a', color: '#64748b' } }}>{pollingEvent ? 'Polling...' : 'Poll Now'}</Button>
      </Box>
      <Tabs value={tab} onChange={(_, v) => setTab(v)} variant='fullWidth' sx={{ minHeight: 40, bgcolor: '#16162a', borderRadius: 2, p: 0.4, border: '1px solid #2e2e4d', '& .MuiTab-root': { minHeight: 34, fontSize: 12, fontWeight: 600, textTransform: 'none', color: '#94a3b8', borderRadius: 1.5, '&.Mui-selected': { color: '#fff', bgcolor: '#2a2a4a' } }, '& .MuiTabs-indicator': { display: 'none' } }}>
        <Tab icon={<Hub sx={{ fontSize: 15 }} />} iconPosition='start' label='Source & Target' />
        <Tab icon={<FilterAlt sx={{ fontSize: 15 }} />} iconPosition='start' label='Filter & Cursor' />
        <Tab icon={<Schedule sx={{ fontSize: 15 }} />} iconPosition='start' label='Polling & Schedule' />
        <Tab icon={<Science sx={{ fontSize: 15 }} />} iconPosition='start' label='Live Test' />
      </Tabs>
      {tab === 0 && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Box>
            <Typography sx={{ fontSize: 12, fontWeight: 700, color: '#cbd5e1', mb: 1 }}>1. Choose Event Source</Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1 }}>
              {SOURCE_OPTIONS.map((opt) => {
                const selected = src === opt.value;
                return (
                  <Box key={opt.value} onClick={() => setConfig((prev) => ({ ...prev, platform: opt.value, cursor_field: opt.value === 'Local Folder (New File)' ? 'mtime' : 'id' }))} sx={{ p: 1.25, borderRadius: 1.75, cursor: 'pointer', bgcolor: selected ? 'rgba(99,102,241,0.18)' : '#19192e', border: `1px solid ${selected ? '#818cf8' : '#2e2e4a'}`, display: 'flex', alignItems: 'center', gap: 1.25, transition: 'all 0.15s', '&:hover': { borderColor: '#6366f1', bgcolor: '#22223d' } }}>
                    <Box sx={{ width: 34, height: 34, borderRadius: 1.5, bgcolor: 'rgba(15,23,42,0.75)', color: opt.accent, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{opt.icon}</Box>
                    <Box sx={{ minWidth: 0 }}><Typography sx={{ fontSize: 12.5, fontWeight: 700, color: '#f8fafc' }} noWrap>{opt.label}</Typography><Typography sx={{ fontSize: 11, color: '#94a3b8' }} noWrap>{opt.sub}</Typography></Box>
                  </Box>
                );
              })}
            </Box>
          </Box>
          {!isFolder && (<Box><Typography sx={{ fontSize: 12, fontWeight: 600, color: '#cbd5e1', mb: 0.6 }}>{isDb ? '2. Database Connector *' : '2. Registered Connector *'}</Typography><ConnectorSelect value={config.connector_id || ''} categories={isDb ? ['db', 'rdb'] : ['db', 'rdb', 'file', 'storage']} onChange={(val) => setConfig({ ...config, connector_id: val, watch_target: '', cursor_field: 'id' })} sx={inputSx} /></Box>)}
          <Box>
            <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#cbd5e1', mb: 0.6 }}>{isFolder ? '2. Directory Path to Watch *' : isDb ? '3. Table Name (schema.table) *' : '3. Mailbox / Channel / Topic *'}</Typography>
            {isFolder ? (
              <Box>
                <Box sx={{ display: 'flex', gap: 1 }}><TextField fullWidth size='small' value={config.watch_target || ''} onChange={(e) => setConfig({ ...config, watch_target: e.target.value })} placeholder='e.g. C:\python\LoadAI\uploads' sx={inputSx} /><Button variant='outlined' size='small' onClick={openRegexBuilder} startIcon={<AutoFixHigh sx={{ fontSize: 16 }} />} sx={{ borderColor: 'rgba(139, 92, 246, 0.45)', color: '#c4b5fd', textTransform: 'none', fontSize: 12.5, px: 1.75, whiteSpace: 'nowrap', flexShrink: 0, '&:hover': { borderColor: '#8b5cf6', bgcolor: 'rgba(139, 92, 246, 0.14)' } }}>Regex Builder</Button></Box>
                <FormControlLabel
                sx={{ mt: 1, ml: 0, '& .MuiFormControlLabel-label': { fontSize: 12.5, color: '#cbd5e1', fontWeight: 500 } }}
                control={
                  <Checkbox
                    size='small'
                    checked={Boolean(config.delete_after_execution)}
                    onChange={(e) => setConfig({ ...config, delete_after_execution: e.target.checked })}
                    sx={{ color: '#64748b', '&.Mui-checked': { color: '#818cf8' }, py: 0.25, pl: 0 }}
                  />
                }
                label='Delete trigger file after workflow execution (prevents duplicate reprocessing)'
              />
              {Boolean(config.delete_after_execution) && (
                <FormControlLabel
                  sx={{ mt: 0.25, ml: 2.5, '& .MuiFormControlLabel-label': { fontSize: 12, color: '#94a3b8' } }}
                  control={
                    <Checkbox
                      size='small'
                      checked={Boolean(config.delete_on_failure)}
                      onChange={(e) => setConfig({ ...config, delete_on_failure: e.target.checked })}
                      sx={{ color: '#64748b', '&.Mui-checked': { color: '#f59e0b' }, py: 0.2, pl: 0 }}
                    />
                  }
                  label='Delete trigger file even if workflow fails'
                />
              )}
              </Box>
            ) : isDb ? (
              <FormControl fullWidth size='small' sx={inputSx}>
                <Select value={config.watch_target || ''} displayEmpty onChange={(e) => { const tblName = String(e.target.value); const tblObj = eventTables.find((t: any) => t.name === tblName); const defaultCursor = tblObj?.primary_key?.[0] || tblObj?.columns?.[0]?.name || 'id'; setConfig({ ...config, watch_target: tblName, cursor_field: defaultCursor }); }} MenuProps={menuProps}>
                  <MenuItem value='' disabled><em>{!config.connector_id ? 'Select a Database Connector first...' : loadingEventTables ? 'Discovering tables...' : eventTables.length === 0 ? 'No tables found' : 'Select a table...'}</em></MenuItem>
                  {eventTables.map((t: any) => (<MenuItem key={t.name} value={t.name}>{t.name} ({t.kind})</MenuItem>))}
                </Select>
              </FormControl>
            ) : (<TextField fullWidth size='small' value={config.watch_target || ''} onChange={(e) => setConfig({ ...config, watch_target: e.target.value })} placeholder='e.g. INBOX or #orders' sx={inputSx} />)}
          </Box>
        </Box>
      )}
      {tab === 1 && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Box>
            <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#cbd5e1', mb: 0.6 }}>{isFolder ? 'File Timestamp / Watermark Field' : isDb ? 'Watermark / Cursor Column' : 'Event Cursor / ID Field'}</Typography>
            {isDb && selectedTableObj ? (
              <FormControl fullWidth size='small' sx={inputSx}><Select value={config.cursor_field || ''} displayEmpty onChange={(e) => setConfig({ ...config, cursor_field: e.target.value })} MenuProps={menuProps}>{(selectedTableObj.columns || []).map((col: any) => (<MenuItem key={col.name} value={col.name}>{col.name} ({col.type})</MenuItem>))}</Select></FormControl>
            ) : (<TextField fullWidth size='small' value={config.cursor_field ?? (isFolder ? 'mtime' : 'id')} onChange={(e) => setConfig({ ...config, cursor_field: e.target.value })} placeholder={isFolder ? 'mtime' : 'id or updated_at'} sx={inputSx} />)}
            <Typography sx={{ fontSize: 11, color: '#94a3b8', mt: 0.5 }}>Tracks the last processed item so each incoming event triggers the workflow once.</Typography>
          </Box>
          <Box>
            <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#cbd5e1', mb: 0.6 }}>{isFolder ? 'File Pattern Filter (Glob)' : isDb ? 'SQL WHERE Filter' : 'Event Filter Expression'}</Typography>
            <TextField fullWidth size='small' value={config.event_filter || ''} onChange={(e) => setConfig({ ...config, event_filter: e.target.value })} placeholder={isFolder ? 'e.g. *.pdf or *.csv' : isDb ? "e.g. status = 'NEW'" : "e.g. subject contains 'invoice'"} sx={{ ...inputSx, '& .MuiInputBase-input': { fontFamily: 'monospace', fontSize: 12.5 } }} />
            <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', mt: 1 }}>{(isFolder ? ['*.pdf', '*.csv', '*.json', '*.xlsx'] : isDb ? ["status = 'NEW'", 'processed = false', 'is_active = true'] : ["subject contains 'urgent'", 'has_attachment = true']).map((preset) => (<Chip key={preset} label={preset} size='small' onClick={() => setConfig({ ...config, event_filter: preset })} sx={{ fontSize: 11, fontFamily: 'monospace', bgcolor: '#22223a', color: '#a5b4fc', border: '1px solid #3f3f63', cursor: 'pointer', '&:hover': { bgcolor: '#323254' } }} />))}</Box>
          </Box>
        </Box>
      )}
      {tab === 2 && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Box><Typography sx={{ fontSize: 12, fontWeight: 700, color: '#cbd5e1', mb: 1 }}>Polling Frequency</Typography><Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>{INTERVAL_OPTIONS.map((iv) => { const active = (config.polling_interval || '5 minutes') === iv; return (<Chip key={iv} label={iv} onClick={() => setConfig({ ...config, polling_interval: iv })} sx={{ fontWeight: 700, fontSize: 12, px: 1, cursor: 'pointer', bgcolor: active ? '#6366f1' : '#19192e', color: active ? '#fff' : '#cbd5e1', border: `1px solid ${active ? '#818cf8' : '#2e2e4a'}` }} />); })}</Box></Box>
          <Box sx={{ p: 1.75, borderRadius: 2, bgcolor: '#19192e', border: '1px solid #2e2e4a', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}><Box><Typography sx={{ fontSize: 13, fontWeight: 700, color: '#f8fafc' }}>Enable Background Event Watcher</Typography><Typography sx={{ fontSize: 11.5, color: '#94a3b8' }}>Automatically check for new events on the selected interval when this workflow is saved.</Typography></Box><Switch checked={isEnabled} onChange={(e) => setConfig({ ...config, is_enabled: e.target.checked })} /></Box>
        </Box>
      )}
      {tab === 3 && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <Box sx={{ p: 2, borderRadius: 2, bgcolor: '#16162a', border: '1px solid #2e2e4d' }}>
            <Typography sx={{ fontSize: 13, fontWeight: 700, color: '#f8fafc', mb: 0.5 }}>Manual Poll & Trigger Check</Typography>
            <Typography sx={{ fontSize: 12, color: '#94a3b8', mb: 1.5 }}>Runs an immediate poll against <strong style={{ color: '#e2e8f0' }}>{config.watch_target || '(no target set)'}</strong> using cursor <code style={{ color: '#a5b4fc' }}>{config.cursor_field || 'mtime'}</code>.</Typography>
            <Button fullWidth variant='contained' startIcon={pollingEvent ? <CircularProgress size={16} color='inherit' /> : <PlayArrow />} onClick={handleTestPollEvent} disabled={pollingEvent || !config.watch_target} sx={{ background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', fontWeight: 700, textTransform: 'none', py: 1 }}>{pollingEvent ? 'Polling Event Source...' : 'Run Poll & Trigger Now'}</Button>
            {eventPollMsg && (<Box sx={{ mt: 1.5, p: 1.25, borderRadius: 1.5, bgcolor: eventPollMsg.startsWith('Error') ? 'rgba(239,68,68,0.12)' : 'rgba(16,185,129,0.12)', border: `1px solid ${eventPollMsg.startsWith('Error') ? 'rgba(248,113,113,0.4)' : 'rgba(52,211,153,0.4)'}` }}><Typography sx={{ fontSize: 12, fontFamily: 'monospace', color: eventPollMsg.startsWith('Error') ? '#f87171' : '#34d399', wordBreak: 'break-all' }}>{eventPollMsg}</Typography></Box>)}
          </Box>
        </Box>
      )}
    
      <Dialog open={regexBuilderOpen} onClose={() => setRegexBuilderOpen(false)} maxWidth='md' fullWidth BackdropProps={{ sx: { backdropFilter: 'blur(6px)', bgcolor: 'rgba(2,6,23,0.72)' } }} PaperProps={{ sx: { bgcolor: '#0b1120', backgroundImage: 'radial-gradient(circle at top right, rgba(139,92,246,0.16), transparent 45%), radial-gradient(circle at bottom left, rgba(56,189,248,0.08), transparent 45%)', color: '#f8fafc', border: '1px solid rgba(139,92,246,0.38)', borderRadius: 3.5, boxShadow: '0 25px 60px -12px rgba(0,0,0,0.75)' } }}>
  <DialogTitle sx={{ px: 3, py: 2, borderBottom: '1px solid rgba(148,163,184,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', bgcolor: 'rgba(15,23,42,0.65)' }}>
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
      <Box sx={{ width: 36, height: 36, borderRadius: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(135deg, #6366f1 0%, #a855f7 100%)', boxShadow: '0 6px 18px rgba(139,92,246,0.45)' }}><AutoFixHigh sx={{ color: '#fff', fontSize: 19 }} /></Box>
      <Box>
        <Typography sx={{ fontSize: 15.5, fontWeight: 700, color: '#f8fafc' }}>Smart Filename Analyzer &amp; Regex Studio</Typography>
        <Typography sx={{ fontSize: 11.5, color: '#94a3b8' }}>Auto-detect dates, sequences, and extensions from a sample filename</Typography>
      </Box>
    </Box>
    <Button size='small' onClick={() => setRegexBuilderOpen(false)} sx={{ minWidth: 30, width: 30, height: 30, color: '#94a3b8' }}><Close sx={{ fontSize: 18 }} /></Button>
  </DialogTitle>
  <DialogContent sx={{ p: 3, display: 'flex', flexDirection: 'column', gap: 2.25 }}>
    <Box sx={{ p: 2, borderRadius: 2.5, bgcolor: 'rgba(15,23,42,0.72)', border: '1px solid rgba(148,163,184,0.14)' }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
        <Typography sx={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#a78bfa' }}>Step 1 - Sample Filename Input</Typography>
        <Chip label='Live Detection' size='small' sx={{ height: 20, fontSize: 10.5, bgcolor: 'rgba(16,185,129,0.14)', color: '#34d399', border: '1px solid rgba(16,185,129,0.3)' }} />
      </Box>
      <TextField fullWidth size='small' value={sampleFilename} onChange={(e) => { const v = e.target.value; setSampleFilename(v); const f = analyzeFilenameSuggestions(v)[0]; if (f) setCustomRegex(f.pattern); }} placeholder='e.g. invoice_2026-12-22_1.pgp' sx={{ '& .MuiOutlinedInput-root': { bgcolor: 'rgba(2,6,23,0.75)', color: '#f8fafc', fontFamily: 'monospace', fontSize: 13.5, borderRadius: 2 } }} />
    </Box>
    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.25 }}>
      {analyzeFilenameSuggestions(sampleFilename).map((sug) => {
        const active = customRegex === sug.pattern;
        return (
          <Box key={sug.label} onClick={() => setCustomRegex(sug.pattern)} sx={{ p: 1.5, borderRadius: 2.25, cursor: 'pointer', border: '1px solid', borderColor: active ? '#8b5cf6' : 'rgba(148,163,184,0.16)', bgcolor: active ? 'rgba(139,92,246,0.16)' : 'rgba(15,23,42,0.55)', boxShadow: active ? '0 0 0 1px rgba(139,92,246,0.45)' : 'none', '&:hover': { borderColor: '#8b5cf6' } }}>
            <Typography sx={{ fontSize: 12.5, fontWeight: 700, color: active ? '#fff' : '#e2e8f0', mb: 0.35 }}>{sug.label}</Typography>
            <Typography sx={{ fontSize: 11, color: '#94a3b8', mb: 0.75 }}>{sug.desc}</Typography>
            <Box sx={{ px: 1, py: 0.4, borderRadius: 1.25, bgcolor: 'rgba(2,6,23,0.85)', fontFamily: 'monospace', fontSize: 11.5, color: '#c4b5fd', overflowX: 'auto' }}>{sug.pattern}</Box>
          </Box>
        );
      })}
    </Box>
    <Box sx={{ p: 2, borderRadius: 2.5, bgcolor: 'rgba(15,23,42,0.72)', border: '1px solid rgba(148,163,184,0.14)' }}>
      <Typography sx={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#38bdf8', mb: 1 }}>Step 3 - Expression Editor &amp; Live Verification</Typography>
      <TextField fullWidth size='small' value={customRegex} onChange={(e) => setCustomRegex(e.target.value)} sx={{ '& .MuiOutlinedInput-root': { bgcolor: 'rgba(2,6,23,0.85)', color: '#c4b5fd', fontFamily: 'monospace', fontSize: 13.5, borderRadius: 2 } }} />
      {sampleFilename.trim() && (() => {
        try {
          const ok = new RegExp(customRegex.trim()).test(sampleFilename.trim());
          return <Typography sx={{ mt: 1, fontSize: 12, color: ok ? '#34d399' : '#fca5a5', fontWeight: 600 }}>{ok ? `MATCH: Matches sample "${sampleFilename.trim()}"` : `NO MATCH: Does not match "${sampleFilename.trim()}"`}</Typography>;
        } catch (err: any) {
          return <Typography sx={{ mt: 1, fontSize: 11.5, color: '#f87171' }}>Invalid regex: {err?.message}</Typography>;
        }
      })()}
    </Box>
  </DialogContent>
  <DialogActions sx={{ px: 3, py: 2, borderTop: '1px solid rgba(148,163,184,0.12)', bgcolor: 'rgba(15,23,42,0.65)', justifyContent: 'space-between' }}>
    <Typography sx={{ fontSize: 11.5, color: '#64748b' }}>Applies as <code style={{ color: '#a78bfa' }}>regex:...</code> on your watched folder</Typography>
    <Stack direction='row' spacing={1.25}>
      <Button size='small' onClick={() => setRegexBuilderOpen(false)} sx={{ color: '#94a3b8', textTransform: 'none', px: 2 }}>Cancel</Button>
      <Button size='small' variant='contained' onClick={applyRegexToTarget} disabled={!customRegex.trim()} sx={{ background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)', boxShadow: '0 6px 18px rgba(99,102,241,0.4)', textTransform: 'none', fontWeight: 600, px: 2.5, borderRadius: 1.75 }}>Apply Regex to Watch Path</Button>
    </Stack>
  </DialogActions>
</Dialog>
    </Box>
  );
};
