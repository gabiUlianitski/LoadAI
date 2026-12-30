import React, { useCallback, useEffect, useState } from 'react';
import {
  Box, Button, Card, CardContent, Chip, CircularProgress, Collapse, Divider, Drawer,
  FormControl, IconButton, InputAdornment, InputLabel, MenuItem, Paper,
  Select, Skeleton, Switch, Table, TableBody, TableCell, TableContainer, TableHead,
  TableRow, TextField, Tooltip, Typography, FormControlLabel,
} from '@mui/material';
import {
  CheckCircle, ErrorOutline, History, PlayArrow, Refresh, Search,
  Visibility, Close, Schedule, Webhook, Bolt, AccessTime, DataObject, ExpandMore, ExpandLess,
} from '@mui/icons-material';
import { API_BASE_URL } from '../config';

interface ExecutionItem {
  id: number; flow_id: number; flow_name: string; project_id: number | null; project_name: string;
  status: string; trigger_source: string; trigger_detail: string; log_level: string;
  steps_executed: number; duration_ms: number | null; error: string; payload: any; created_at: string | null;
}

export default function WorkflowExecutionsPage() {
  const [executions, setExecutions] = useState<ExecutionItem[]>([]);
  const [projects, setProjects] = useState<Array<{ id: number; name: string }>>([]);
  const [flows, setFlows] = useState<Array<{ id: number; flow_name: string; project_id: number | null }>>([]);
  const [summary, setSummary] = useState({ total: 0, completed: 0, failed: 0, success_rate: 0, avg_duration_ms: 0 });
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [loading, setLoading] = useState(true);
  const inFlightRef = React.useRef(false);
  const [projectFilter, setProjectFilter] = useState('all');
  const [flowFilter, setFlowFilter] = useState('all');
  const [runningOnly, setRunningOnly] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all');
  const [triggerFilter, setTriggerFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRun, setSelectedRun] = useState<ExecutionItem | null>(null);
  const [showRawJson, setShowRawJson] = useState(false);

  const fetchExecutions = useCallback(async (silent = false) => {
    if (silent && inFlightRef.current) return;
    inFlightRef.current = true;
    if (!silent) setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: '60' });
      if (projectFilter !== 'all') qs.set('project_id', projectFilter);
      if (flowFilter !== 'all') qs.set('flow_id', flowFilter);
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (triggerFilter !== 'all') qs.set('trigger', triggerFilter);
      if (searchQuery.trim()) qs.set('search', searchQuery.trim());
      const res = await fetch(`${API_BASE_URL}/state-flows/executions?${qs.toString()}`);
      if (res.ok) {
        const data = await res.json();
        const nextList: ExecutionItem[] = data.executions || [];
        setExecutions(nextList);
        setSelectedRun((prev) => {
          if (!prev) return null;
          const match = nextList.find((item) => item.id === prev.id);
          return match ? { ...prev, ...match, payload: prev.payload } : prev;
        });
        setProjects(data.projects || []);
        setFlows(data.flows || []);
        if (data.summary) setSummary(data.summary);
      }
    } catch (e) { console.error(e); } finally { inFlightRef.current = false; setLoading(false); }
  }, [projectFilter, flowFilter, statusFilter, triggerFilter, searchQuery]);

  useEffect(() => { fetchExecutions(); }, [fetchExecutions]);
  useEffect(() => { const t = setInterval(() => fetchExecutions(true), 2000); return () => clearInterval(t); }, [fetchExecutions]);

  useEffect(() => {
    const runId = selectedRun?.id;
    if (!runId) return;
    let cancelled = false;
    const loadDetail = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/state-flows/executions/${runId}`);
        if (res.ok && !cancelled) {
          const detail = await res.json();
          setSelectedRun((prev) => (prev && prev.id === runId ? detail : prev));
          if ((detail.status || '').toLowerCase() !== 'running') {
            fetchExecutions(true);
          }
        }
      } catch {}
    };
    loadDetail();
    const dt = (selectedRun?.status || '').toLowerCase() === 'running' ? setInterval(loadDetail, 1500) : null;
    return () => { cancelled = true; if (dt) clearInterval(dt); };
  }, [selectedRun?.id, selectedRun?.status]);

  const formatDuration = (ms: number | null) => ms == null ? '-' : (ms >= 1000 ? `${(ms / 1000).toFixed(2)}s` : `${ms}ms`);
  const renderTriggerBadge = (src: string) => {
    const s = (src || 'manual').toLowerCase();
    if (s === 'webhook') return <Chip icon={<Webhook sx={{ fontSize: 15 }} />} label="Webhook" size="small" sx={{ height: 26, fontSize: 12.5, fontWeight: 600, bgcolor: 'rgba(139,92,246,0.18)', color: '#c4b5fd', border: '1px solid rgba(139,92,246,0.4)' }} />;
    if (s === 'event') return <Chip icon={<Bolt sx={{ fontSize: 15 }} />} label="Event" size="small" sx={{ height: 26, fontSize: 12.5, fontWeight: 600, bgcolor: 'rgba(245,158,11,0.18)', color: '#fcd34d', border: '1px solid rgba(245,158,11,0.4)' }} />;
    if (s === 'schedule') return <Chip icon={<Schedule sx={{ fontSize: 15 }} />} label="Schedule" size="small" sx={{ height: 26, fontSize: 12.5, fontWeight: 600, bgcolor: 'rgba(14,165,233,0.18)', color: '#7dd3fc', border: '1px solid rgba(14,165,233,0.4)' }} />;
    return <Chip icon={<PlayArrow sx={{ fontSize: 15 }} />} label="Manual" size="small" sx={{ height: 26, fontSize: 12.5, fontWeight: 600, bgcolor: 'rgba(99,102,241,0.18)', color: '#a5b4fc', border: '1px solid rgba(99,102,241,0.4)' }} />;
  };
  const visibleFlows = projectFilter === 'all' ? flows : flows.filter((f) => String(f.project_id) === projectFilter);

  return (
    <Box sx={{ p: 3.5, bgcolor: '#0d0d1b', minHeight: 'calc(100vh - 64px)', color: '#e2e8f0' }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3, flexWrap: 'wrap', gap: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <Box sx={{ width: 46, height: 46, borderRadius: 2.5, background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><History sx={{ color: '#fff', fontSize: 26 }} /></Box>
          <Box>
            <Typography sx={{ fontSize: 22, fontWeight: 800, color: '#f8fafc' }}>Organization Workflow Executions</Typography>
            <Typography sx={{ fontSize: 13.5, color: '#94a3b8' }}>Monitor runs, latency, scheduled triggers, and step-by-step execution flows across all projects</Typography>
          </Box>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          <FormControlLabel control={<Switch checked={runningOnly} onChange={(e) => { const c = e.target.checked; setRunningOnly(c); setStatusFilter(c ? 'running' : 'all'); }} />} label={<Typography sx={{ fontSize: 13.5, fontWeight: 600, color: runningOnly ? '#38bdf8' : '#cbd5e1' }}>Running Only</Typography>} />
          <Button variant="contained" startIcon={<Refresh />} onClick={() => fetchExecutions(false)} sx={{ bgcolor: '#6366f1', textTransform: 'none', fontWeight: 700, px: 2.25, py: 0.9, borderRadius: 2 }}>Refresh</Button>
        </Box>
      </Box>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', md: 'repeat(5, 1fr)' }, gap: 2, mb: 3 }}>
        {[
          { label: 'Total Executions', value: summary.total, color: '#818cf8', bg: 'rgba(129,140,248,0.12)', icon: <History /> },
          { label: 'Success Rate', value: `${summary.success_rate}%`, color: '#34d399', bg: 'rgba(52,211,153,0.12)', icon: <CheckCircle /> },
          { label: 'Completed Runs', value: summary.completed, color: '#22c55e', bg: 'rgba(34,197,94,0.12)', icon: <CheckCircle /> },
          { label: 'Failed Runs', value: summary.failed, color: '#f87171', bg: 'rgba(248,113,113,0.12)', icon: <ErrorOutline /> },
          { label: 'Avg Duration', value: formatDuration(summary.avg_duration_ms), color: '#38bdf8', bg: 'rgba(56,189,248,0.12)', icon: <AccessTime /> },
        ].map((kpi) => (
          <Card key={kpi.label} sx={{ bgcolor: '#17172b', border: '1px solid #2b2b46', borderRadius: 2.5 }}>
            <CardContent sx={{ p: 2.25, '&:last-child': { pb: 2.25 } }}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                <Typography sx={{ fontSize: 13, color: '#94a3b8', fontWeight: 600 }}>{kpi.label}</Typography>
                <Box sx={{ width: 32, height: 32, borderRadius: 1.5, bgcolor: kpi.bg, color: kpi.color, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{kpi.icon}</Box>
              </Box>
              {loading && executions.length === 0 ? <Skeleton variant="rounded" width={76} height={30} sx={{ bgcolor: 'rgba(148,163,184,0.16)' }} /> : <Typography sx={{ fontSize: 28, fontWeight: 800, color: '#f8fafc', lineHeight: 1.1 }}>{kpi.value}</Typography>}
            </CardContent>
          </Card>
        ))}
      </Box>

      <Paper sx={{ p: 2, mb: 2.5, bgcolor: '#17172b', border: '1px solid #2b2b46', borderRadius: 2.5, display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center' }}>
        <TextField size="small" placeholder="Search workflow, run ID, or error..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} sx={{ minWidth: 260, flex: 1, '& .MuiOutlinedInput-root': { bgcolor: '#222238', color: '#f1f5f9', fontSize: 14 } }} InputProps={{ startAdornment: <InputAdornment position="start"><Search sx={{ color: '#94a3b8', fontSize: 20 }} /></InputAdornment> }} />
        <FormControl size="small" sx={{ minWidth: 190 }}><InputLabel sx={{ color: '#94a3b8' }}>Project</InputLabel><Select label="Project" value={projectFilter} onChange={(e) => { setProjectFilter(String(e.target.value)); setFlowFilter('all'); }} sx={{ bgcolor: '#222238', color: '#f1f5f9', fontSize: 14 }}><MenuItem value="all">All Organization Projects</MenuItem>{projects.map((p) => <MenuItem key={p.id} value={String(p.id)}>{p.name}</MenuItem>)}</Select></FormControl>
        <FormControl size="small" sx={{ minWidth: 190 }}><InputLabel sx={{ color: '#94a3b8' }}>Workflow</InputLabel><Select label="Workflow" value={flowFilter} onChange={(e) => setFlowFilter(String(e.target.value))} sx={{ bgcolor: '#222238', color: '#f1f5f9', fontSize: 14 }}><MenuItem value="all">All Workflows</MenuItem>{visibleFlows.map((f) => <MenuItem key={f.id} value={String(f.id)}>{f.flow_name}</MenuItem>)}</Select></FormControl>
        <FormControl size="small" sx={{ minWidth: 155 }}><InputLabel sx={{ color: '#94a3b8' }}>Trigger</InputLabel><Select label="Trigger" value={triggerFilter} onChange={(e) => setTriggerFilter(String(e.target.value))} sx={{ bgcolor: '#222238', color: '#f1f5f9', fontSize: 14 }}><MenuItem value="all">All Triggers</MenuItem><MenuItem value="manual">Manual</MenuItem><MenuItem value="webhook">Webhook</MenuItem><MenuItem value="event">Event</MenuItem><MenuItem value="schedule">Schedule</MenuItem></Select></FormControl>
        <FormControl size="small" sx={{ minWidth: 150 }}><InputLabel sx={{ color: '#94a3b8' }}>Status</InputLabel><Select label="Status" value={statusFilter} onChange={(e) => setStatusFilter(String(e.target.value))} sx={{ bgcolor: '#222238', color: '#f1f5f9', fontSize: 14 }}><MenuItem value="all">All Statuses</MenuItem><MenuItem value="running">Running</MenuItem><MenuItem value="completed">Completed</MenuItem><MenuItem value="failed">Failed</MenuItem><MenuItem value="killed">Killed</MenuItem></Select></FormControl>
      </Paper>

      <TableContainer component={Paper} sx={{ bgcolor: '#17172b', border: '1px solid #2b2b46', borderRadius: 2.5 }}>
        <Table>
          <TableHead><TableRow sx={{ bgcolor: '#202038' }}>{['Run ID', 'Status', 'Workflow', 'Project', 'Trigger', 'Steps', 'Duration', 'Executed At'].map((h) => (<TableCell key={h} sx={{ color: '#a5b4fc', fontWeight: 700, fontSize: 13, py: 1.6 }}>{h}</TableCell>))}<TableCell align="right" sx={{ color: '#a5b4fc', fontWeight: 700, fontSize: 13, py: 1.6 }}>Flow Trace</TableCell></TableRow></TableHead>
          <TableBody>
            {loading && executions.length === 0 ? (
              [0, 1, 2, 3, 4, 5].map((rIdx) => (
                <TableRow key={rIdx} sx={{ borderBottom: '1px solid #262640' }}>
                  <TableCell sx={{ py: 1.6 }}><Skeleton variant="text" width={42} sx={{ bgcolor: 'rgba(148,163,184,0.16)' }} /></TableCell>
                  <TableCell sx={{ py: 1.6 }}><Skeleton variant="rounded" width={88} height={24} sx={{ borderRadius: 4, bgcolor: 'rgba(99,102,241,0.18)' }} /></TableCell>
                  <TableCell sx={{ py: 1.6 }}><Skeleton variant="text" width={150} sx={{ bgcolor: 'rgba(226,232,240,0.16)' }} /></TableCell>
                  <TableCell sx={{ py: 1.6 }}><Skeleton variant="rounded" width={110} height={24} sx={{ borderRadius: 4, bgcolor: 'rgba(148,163,184,0.14)' }} /></TableCell>
                  <TableCell sx={{ py: 1.6 }}><Skeleton variant="rounded" width={92} height={24} sx={{ borderRadius: 4, bgcolor: 'rgba(99,102,241,0.16)' }} /></TableCell>
                  <TableCell sx={{ py: 1.6 }}><Skeleton variant="text" width={24} sx={{ bgcolor: 'rgba(148,163,184,0.14)' }} /></TableCell>
                  <TableCell sx={{ py: 1.6 }}><Skeleton variant="text" width={54} sx={{ bgcolor: 'rgba(56,189,248,0.18)' }} /></TableCell>
                  <TableCell sx={{ py: 1.6 }}><Skeleton variant="text" width={135} sx={{ bgcolor: 'rgba(148,163,184,0.14)' }} /></TableCell>
                  <TableCell align="right" sx={{ py: 1.6 }}><Skeleton variant="circular" width={28} height={28} sx={{ ml: 'auto', bgcolor: 'rgba(99,102,241,0.18)' }} /></TableCell>
                </TableRow>
              ))
            ) : executions.length === 0 ? (<TableRow><TableCell colSpan={9} align="center" sx={{ py: 7, color: '#94a3b8', fontSize: 14 }}>No workflow executions found.</TableCell></TableRow>) : executions.map((run) => {
              const st = (run.status || '').toLowerCase(); const isRun = st === 'running'; const isKill = st === 'killed'; const isOk = ['completed', 'success'].includes(st);
              return (
                <TableRow key={run.id} hover onClick={() => { setShowRawJson(false); setSelectedRun(run); }} sx={{ cursor: 'pointer', '&:hover': { bgcolor: 'rgba(99,102,241,0.1)' }, borderBottom: '1px solid #262640' }}>
                  <TableCell sx={{ color: '#cbd5e1', fontFamily: 'monospace', fontSize: 13.5, fontWeight: 700, py: 1.5 }}>#{run.id}</TableCell>
                  <TableCell sx={{ py: 1.5 }}><Chip icon={isRun ? <CircularProgress size={13} sx={{ color: '#38bdf8' }} /> : isOk ? <CheckCircle sx={{ fontSize: 16 }} /> : <ErrorOutline sx={{ fontSize: 16 }} />} label={isRun ? 'Running' : isKill ? 'Killed' : isOk ? 'Completed' : (run.status || 'Failed')} size="small" sx={{ height: 26, fontSize: 12.5, bgcolor: isRun ? 'rgba(56,189,248,0.16)' : isKill ? 'rgba(245,158,11,0.18)' : isOk ? 'rgba(34,197,94,0.16)' : 'rgba(239,68,68,0.18)', color: isRun ? '#38bdf8' : isKill ? '#fbbf24' : isOk ? '#4ade80' : '#f87171', fontWeight: 700 }} /></TableCell>
                  <TableCell sx={{ color: '#f8fafc', fontWeight: 700, fontSize: 14, py: 1.5 }}>{run.flow_name}</TableCell>
                  <TableCell sx={{ py: 1.5 }}><Chip label={run.project_name} size="small" sx={{ height: 25, bgcolor: '#24243c', color: '#cbd5e1', fontSize: 12.5 }} /></TableCell>
                  <TableCell sx={{ py: 1.5 }}><Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>{renderTriggerBadge(run.trigger_source)}{run.trigger_detail && <Typography sx={{ fontSize: 12.5, color: '#94a3b8', fontFamily: 'monospace' }}>{run.trigger_detail}</Typography>}</Box></TableCell>
                  <TableCell sx={{ color: '#e2e8f0', fontSize: 13.5, fontWeight: 600, py: 1.5 }}>{run.steps_executed}</TableCell>
                  <TableCell sx={{ color: '#38bdf8', fontFamily: 'monospace', fontSize: 13.5, fontWeight: 700, py: 1.5 }}>{formatDuration(run.duration_ms)}</TableCell>
                  <TableCell sx={{ color: '#94a3b8', fontSize: 13, py: 1.5 }}>{run.created_at ? new Date(run.created_at).toLocaleString() : '-'}</TableCell>
                  <TableCell align="right" sx={{ py: 1.5 }}><Tooltip title="Inspect Flow Trace"><IconButton size="small" onClick={(e) => { e.stopPropagation(); setShowRawJson(false); setSelectedRun(run); }} sx={{ color: '#a5b4fc', bgcolor: 'rgba(99,102,241,0.12)' }}><Visibility fontSize="small" /></IconButton></Tooltip></TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>

      <Drawer anchor="right" open={Boolean(selectedRun)} onClose={() => setSelectedRun(null)} PaperProps={{ sx: { width: { xs: '100%', md: 650 }, bgcolor: '#141424', color: '#f1f5f9', borderLeft: '1px solid #353554', p: 3.5 } }}>
        {selectedRun && (() => {
          const steps: any[] = Array.isArray(selectedRun.payload?.steps) ? selectedRun.payload.steps : [];
          const totalMs = Math.max(1, Number(selectedRun.duration_ms) || steps.reduce((a, s) => a + (Number(s.duration_ms) || 0), 0) || 1);
          const runStatus = (selectedRun.status || '').toLowerCase();
          const isPendingRun = selectedRun.status === 'running' && Number(selectedRun.steps_executed || 0) === 0;
          const isRunningRun = selectedRun.status === 'running' && !isPendingRun;
          const isKilledRun = runStatus === 'killed';
          const isFailedRun = !['completed', 'success', 'running'].includes(runStatus);
          return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.25, height: '100%' }}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <Box>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mb: 0.5 }}>
                    <Typography sx={{ fontSize: 20, fontWeight: 800, color: '#f8fafc' }}>Run #{selectedRun.id} - {selectedRun.flow_name}</Typography>
                    <Chip icon={isRunningRun ? <CircularProgress size={12} sx={{ color: '#38bdf8' }} /> : undefined} label={isPendingRun ? 'Pending' : isRunningRun ? 'Running' : isKilledRun ? 'Killed' : isFailedRun ? 'Failed' : 'Completed'} size="small" sx={{ height: 24, fontSize: 12, fontWeight: 700, bgcolor: isRunningRun ? 'rgba(56,189,248,0.2)' : isKilledRun ? 'rgba(245,158,11,0.2)' : isFailedRun ? 'rgba(239,68,68,0.2)' : 'rgba(34,197,94,0.2)', color: isRunningRun ? '#38bdf8' : isKilledRun ? '#fbbf24' : isFailedRun ? '#f87171' : '#4ade80' }} />
                  </Box>
                  <Typography sx={{ fontSize: 13.5, color: '#94a3b8' }}>Project: <strong style={{ color: '#e2e8f0' }}>{selectedRun.project_name}</strong> | Total Duration: <strong style={{ color: '#38bdf8' }}>{formatDuration(isRunningRun && selectedRun.created_at ? Math.max(Number(selectedRun.duration_ms) || 0, nowTick - new Date(selectedRun.created_at).getTime()) : selectedRun.duration_ms)}</strong></Typography>
                </Box>
                <IconButton onClick={() => setSelectedRun(null)} sx={{ color: '#94a3b8', bgcolor: '#1f1f35' }}><Close /></IconButton>
              </Box>
              <Divider sx={{ borderColor: '#2d2d46' }} />
              {selectedRun.error && (
                <Box sx={{ p: 2, borderRadius: 2, bgcolor: 'rgba(239,68,68,0.14)', border: '1px solid rgba(239,68,68,0.45)' }}>
                  <Typography sx={{ fontSize: 11.5, fontWeight: 800, color: '#fca5a5', textTransform: 'uppercase', mb: 0.4 }}>Latest Execution Error</Typography>
                  <Typography sx={{ fontSize: 13.5, color: '#fecaca', lineHeight: 1.5 }}>{selectedRun.error}</Typography>
                </Box>
              )}
              <Typography sx={{ fontSize: 12.5, fontWeight: 700, color: '#a5b4fc', textTransform: 'uppercase', letterSpacing: 0.6 }}>Execution Flow Pipeline ({steps.length} {steps.length === 1 ? 'Step' : 'Steps'})</Typography>
              <Box sx={{ flex: 1, overflowY: 'auto', pr: 0.5, display: 'flex', flexDirection: 'column' }}>
                {steps.map((st: any, idx: number) => {
                  const isStepRun = st.status === 'running';
                  const isStepErr = !isStepRun && (st.status === 'error' || st.success === false || Boolean(st.error));
                  const liveStepMs = isStepRun ? Math.max(Number(st.duration_ms) || 0, st.started_at ? nowTick - new Date(st.started_at).getTime() : (selectedRun.created_at ? nowTick - new Date(selectedRun.created_at).getTime() : 0)) : null;
                  const stepMs = isStepRun ? liveStepMs : (typeof st.duration_ms === 'number' ? st.duration_ms : null);
                  const pct = stepMs !== null ? Math.min(100, Math.max(4, Math.round((stepMs / totalMs) * 100))) : 0;
                  const summaryLines: string[] = Array.isArray(st.logs) && st.logs.length > 0 ? st.logs : Array.isArray(st.output_messages) ? st.output_messages.map((m: any) => String(m?.text || '').trim()).filter(Boolean) : [];
                  const errText = st.error || (Array.isArray(st.output_messages) && [...st.output_messages].reverse().find((m: any) => /error|failed/i.test(String(m?.text || '')))?.text) || (isStepErr ? selectedRun.error : '');
                  const joinedSummary = summaryLines.join(' ');
                  const tMatch = joinedSummary.match(/Transformed\s+(\d+)\s*(?:->|\u2192)\s*(\d+)/i);
                  const readMatch = joinedSummary.match(/(?:Read|Fetched|Loaded|Extracted)\s+(\d+)\s+record/i);
                  const wroteMatch = joinedSummary.match(/(?:Wrote|Created|Updated|Upserted|Inserted|Sent|Deleted)\s+(\d+)\s+(?:\w+\s+)?record/i);
                  let inCount: number | null = typeof st.records_in === 'number' ? st.records_in : (typeof st.input_count === 'number' ? st.input_count : null);
                  let outCount: number | null = typeof st.records_out === 'number' ? st.records_out : (typeof st.output_count === 'number' ? st.output_count : null);
                  if (inCount === null && tMatch) inCount = Number(tMatch[1]);
                  if (outCount === null && tMatch) outCount = Number(tMatch[2]);
                  if (outCount === null && readMatch) outCount = Number(readMatch[1]);
                  if (inCount === null && wroteMatch) inCount = Number(wroteMatch[1]);
                  if (outCount === null && wroteMatch && !isStepErr) outCount = Number(wroteMatch[1]);
                  return (
                    <Box key={idx} sx={{ display: 'flex', gap: 1.75 }}>
                      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', pt: 0.5 }}>
                        <Box sx={{ width: 32, height: 32, borderRadius: '50%', bgcolor: isStepErr ? 'rgba(239,68,68,0.22)' : 'rgba(34,197,94,0.2)', border: isStepErr ? '1.5px solid #f87171' : '1.5px solid #4ade80', color: isStepErr ? '#fca5a5' : '#4ade80', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: 13.5, flexShrink: 0 }}>{idx + 1}</Box>
                        {idx < steps.length - 1 && <Box sx={{ width: 2, flex: 1, minHeight: 20, bgcolor: isStepErr ? 'rgba(239,68,68,0.35)' : '#2f2f4d', my: 0.5 }} />}
                      </Box>
                      <Paper sx={{ flex: 1, mb: 1.75, p: 2, bgcolor: '#1b1b30', border: isStepErr ? '1px solid rgba(239,68,68,0.55)' : '1px solid #2e2e4c', borderRadius: 2.5 }}>
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, mb: 0.75 }}>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                            <Typography sx={{ fontWeight: 700, fontSize: 15, color: '#f8fafc' }}>{st.node_name || st.name || st.type || st.node_type || st.node_id}</Typography>
                            {(st.node_type || st.type) && <Chip label={st.node_type || st.type} size="small" sx={{ height: 22, fontSize: 11.5, bgcolor: '#252542', color: '#a5b4fc', fontFamily: 'monospace' }} />}
                          </Box>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                            {(inCount !== null || outCount !== null) && (
                              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.6, px: 1.1, py: 0.35, borderRadius: 1.5, bgcolor: '#131326', border: '1px solid #323254', fontFamily: 'monospace', fontSize: 11.5, fontWeight: 700 }}>
                                {inCount !== null && <Box component="span" sx={{ color: '#94a3b8' }}>IN <Box component="span" sx={{ color: '#38bdf8' }}>{inCount.toLocaleString()}</Box></Box>}
                                {inCount !== null && outCount !== null && <Box component="span" sx={{ color: '#64748b' }}>-&gt;</Box>}
                                {outCount !== null && <Box component="span" sx={{ color: '#94a3b8' }}>OUT <Box component="span" sx={{ color: '#34d399' }}>{outCount.toLocaleString()}</Box></Box>}
                              </Box>
                            )}
                            <Chip icon={isStepRun ? <CircularProgress size={12} sx={{ color: '#38bdf8' }} /> : undefined} label={isStepRun ? (st.total_batches ? `Running (Batch ${st.batches_done || 0}/${st.total_batches})` : 'Running') : isStepErr ? 'Failed' : 'Completed'} size="small" sx={{ height: 24, fontSize: 12, fontWeight: 700, bgcolor: isStepRun ? 'rgba(56,189,248,0.2)' : isStepErr ? 'rgba(239,68,68,0.2)' : 'rgba(34,197,94,0.2)', color: isStepRun ? '#38bdf8' : isStepErr ? '#f87171' : '#4ade80' }} />
                          </Box>
                        </Box>
                        {stepMs !== null && (
                          <Box sx={{ mb: 1.25 }}>
                            <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.4 }}>
                              <Typography sx={{ fontSize: 12, color: '#94a3b8' }}>Step Latency</Typography>
                              <Typography sx={{ fontSize: 12.5, color: '#38bdf8', fontFamily: 'monospace', fontWeight: 700 }}>{formatDuration(stepMs)} ({pct}%)</Typography>
                            </Box>
                            <Box sx={{ height: 5, borderRadius: 3, bgcolor: '#262642', overflow: 'hidden' }}><Box sx={{ width: `${pct}%`, height: '100%', bgcolor: isStepErr ? '#f87171' : '#38bdf8', borderRadius: 3 }} /></Box>
                          </Box>
                        )}
                        {isStepErr && (
                          <Box sx={{ mt: 1, p: 1.25, borderRadius: 1.75, bgcolor: 'rgba(239,68,68,0.14)', border: '1px solid rgba(239,68,68,0.4)' }}>
                            <Typography sx={{ fontSize: 11.5, fontWeight: 800, color: '#fca5a5', textTransform: 'uppercase', mb: 0.3 }}>Latest Error</Typography>
                            <Typography sx={{ fontSize: 13, color: '#fecaca', lineHeight: 1.45, wordBreak: 'break-word' }}>{errText || 'Step failed (enable Verbose logging on the node for full stack trace)'}</Typography>
                          </Box>
                        )}
                        {summaryLines.length > 0 && (
                          <Box sx={{ mt: 1, p: 1.25, borderRadius: 1.75, bgcolor: '#131324', border: '1px solid #282844' }}>
                            <Typography sx={{ fontSize: 13, color: '#cbd5e1', lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{summaryLines.join('\n')}</Typography>
                          </Box>
                        )}
                      </Paper>
                    </Box>
                  );
                })}
                <Box sx={{ mt: 1 }}>
                  <Button size="small" startIcon={<DataObject />} endIcon={showRawJson ? <ExpandLess /> : <ExpandMore />} onClick={() => setShowRawJson((v) => !v)} sx={{ textTransform: 'none', color: '#94a3b8', fontWeight: 600 }}>{showRawJson ? 'Hide Raw Execution JSON' : 'Show Raw Execution JSON'}</Button>
                  <Collapse in={showRawJson}><Box component="pre" sx={{ mt: 1, p: 1.75, bgcolor: '#10101e', border: '1px solid #2d2d46', borderRadius: 2, fontSize: 12.5, color: '#e2e8f0', overflowX: 'auto' }}>{JSON.stringify(selectedRun.payload, null, 2)}</Box></Collapse>
                </Box>
              </Box>
            </Box>
          );
        })()}
      </Drawer>
    </Box>
  );
}
