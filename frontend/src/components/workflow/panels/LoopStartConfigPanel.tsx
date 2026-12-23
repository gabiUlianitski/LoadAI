import React from 'react';
import { Box, Typography, TextField, Switch, Chip, FormControl, Select, MenuItem } from '@mui/material';
import { Repeat, ViewList, Tag, Rule, SyncAlt } from '@mui/icons-material';
import { getComponent } from '../index';

interface Props {
  config: Record<string, any>;
  setConfig: React.Dispatch<React.SetStateAction<Record<string, any>>>;
  upstreamNodes?: any[];
}

const MODES = [
  { id: 'For Each (Container)', title: 'For Each', sub: 'Iterate list / rows', Icon: ViewList },
  { id: 'Fixed Range', title: 'Fixed Range', sub: 'Numeric counter', Icon: Tag },
  { id: 'While Condition', title: 'While Condition', sub: 'Repeat until false', Icon: Rule },
  { id: 'Pagination (Cursor)', title: 'Pagination', sub: 'Page / token cursor', Icon: SyncAlt },
];

export const LoopStartConfigPanel: React.FC<Props> = ({ config, setConfig, upstreamNodes = [] }) => {
  const mode: string = config.loop_mode || 'For Each (Container)';
  const execMode: string = config.execution_mode || 'Sequential';
  const indexVar = String(config.index_variable || 'index');
  const itemVar = String(config.loop_variable || 'item');
  const cursorVar = String(config.cursor_variable || 'cursor');
  const rStart = Number(config.range_start ?? 0);
  const rEnd = Number(config.range_end ?? 10);
  const rStep = Number(config.range_step ?? 1) || 1;
  const rInc = Boolean(config.range_inclusive);
  const patch = (next: Record<string, any>) => setConfig((prev) => ({ ...prev, ...next }));

  const fieldSx = {
    '& .MuiOutlinedInput-root': {
      bgcolor: '#1d1d33', color: '#f8fafc', borderRadius: 2, fontSize: 13.5,
      '& fieldset': { borderColor: '#30304d' },
      '&:hover fieldset': { borderColor: '#6366f1' },
      '&.Mui-focused fieldset': { borderColor: '#818cf8' },
    },
    '& .MuiSelect-icon': { color: '#94a3b8' },
  };

  const rangePasses = rStep === 0 ? 0 : rStep > 0
    ? ((rInc ? rStart > rEnd : rStart >= rEnd) ? 0 : Math.floor((rEnd - rStart - (rInc ? 0 : 1)) / rStep) + 1)
    : ((rInc ? rStart < rEnd : rStart <= rEnd) ? 0 : Math.floor((rStart - rEnd - (rInc ? 0 : 1)) / Math.abs(rStep)) + 1);

  const summaryText = mode === 'For Each (Container)'
    ? 'Iterates automatically over every incoming upstream record'
    : mode === 'Fixed Range'
      ? `Counts ${rStart} ${rInc ? 'through' : 'to'} ${rEnd} (step ${rStep >= 0 ? `+${rStep}` : rStep}) -> ${rangePasses} pass${rangePasses === 1 ? '' : 'es'}`
      : mode === 'Pagination (Cursor)'
        ? `Starts at cursor "${config.initial_cursor ?? '1'}" -> binds {{${cursorVar}}} & {{${indexVar}}}`
        : `Evaluates condition before each pass -> binds {{${indexVar}}}`;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box sx={{ p: 2, borderRadius: 2.5, background: 'linear-gradient(135deg, rgba(99,102,241,0.18), rgba(139,92,246,0.10))', border: '1px solid rgba(129,140,248,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flex: 1 }}>
          <Box sx={{ width: 38, height: 38, borderRadius: 2, bgcolor: 'rgba(99,102,241,0.25)', border: '1px solid rgba(129,140,248,0.35)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#a5b4fc' }}>
            <Repeat fontSize="small" />
          </Box>
          <Box sx={{ flex: 1 }}>
            <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#a5b4fc', textTransform: 'uppercase', letterSpacing: 0.6, mb: 0.4 }}>Loop Name <span style={{ color: "#ef4444" }}>*</span></Typography>
            <TextField fullWidth size="small" value={config.loop_name ?? ''} required onChange={(e) => patch({ loop_name: e.target.value, node_name: e.target.value })} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#151528', color: '#fff', borderRadius: 1.5, fontSize: 13.5, fontWeight: 600, '& fieldset': { borderColor: '#36365c' } }, '& input': { py: 0.7 } }} />
          </Box>
        </Box>
        <Chip label={`MAX ${config.max_iterations ?? 1000}`} size="small" sx={{ bgcolor: '#1e1e36', border: '1px solid #38385c', color: '#a5b4fc', fontFamily: 'monospace', fontWeight: 700 }} />
      </Box>

      <Box>
        <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.6, mb: 1 }}>Iteration Strategy</Typography>
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 1.25 }}>
          {MODES.map(({ id, title, sub, Icon }) => {
            const active = mode === id;
            return (
              <Box key={id} onClick={() => patch({ loop_mode: id })} sx={{ p: 1.5, borderRadius: 2, cursor: 'pointer', bgcolor: active ? 'rgba(99,102,241,0.22)' : '#1d1d33', border: active ? '1.5px solid #818cf8' : '1px solid #30304d' }}>
                <Icon sx={{ fontSize: 18, color: active ? '#a5b4fc' : '#64748b', mb: 0.6 }} />
                <Typography sx={{ fontSize: 12.5, fontWeight: 700, color: active ? '#fff' : '#cbd5e1' }}>{title}</Typography>
                <Typography sx={{ fontSize: 11, color: active ? '#a5b4fc' : '#64748b', mt: 0.25 }}>{sub}</Typography>
              </Box>
            );
          })}
        </Box>
      </Box>
      {mode !== 'For Each (Container)' && (
      <Box sx={{ p: 2, borderRadius: 2.25, bgcolor: '#17172b', border: '1px solid #2e2e4c', display: 'flex', flexDirection: 'column', gap: 1.75 }}>

        {mode === 'Fixed Range' && (
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 1.25, alignItems: 'end' }}>
            <Box>
              <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', mb: 0.6 }}>Start</Typography>
              <TextField fullWidth size="small" type="number" value={config.range_start ?? 0} onChange={(e) => patch({ range_start: Number(e.target.value) })} sx={{ ...fieldSx, '& input': { fontFamily: 'monospace' } }} />
            </Box>
            <Box>
              <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', mb: 0.6 }}>End</Typography>
              <TextField fullWidth size="small" type="number" value={config.range_end ?? 10} onChange={(e) => patch({ range_end: Number(e.target.value) })} sx={{ ...fieldSx, '& input': { fontFamily: 'monospace' } }} />
            </Box>
            <Box>
              <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', mb: 0.6 }}>Step</Typography>
              <TextField fullWidth size="small" type="number" value={config.range_step ?? 1} onChange={(e) => patch({ range_step: Number(e.target.value) })} sx={{ ...fieldSx, '& input': { fontFamily: 'monospace' } }} />
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 1.25, py: 0.6, borderRadius: 2, bgcolor: '#1d1d33', border: '1px solid #30304d' }}>
              <Typography sx={{ fontSize: 12, color: '#cbd5e1', fontWeight: 600 }}>Include End</Typography>
              <Switch size="small" checked={rInc} onChange={(e) => patch({ range_inclusive: e.target.checked })} />
            </Box>
          </Box>
        )}

        {mode === 'While Condition' && (
          <Box sx={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 1.5 }}>
            <Box>
              <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', mb: 0.6 }}>Continue While Expression</Typography>
              <TextField fullWidth size="small" value={config.while_condition ?? ''} onChange={(e) => patch({ while_condition: e.target.value })} sx={{ ...fieldSx, '& input': { fontFamily: 'monospace' } }} />
            </Box>
            <Box>
              <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', mb: 0.6 }}>Counter Variable</Typography>
              <TextField fullWidth size="small" value={config.index_variable ?? 'index'} onChange={(e) => patch({ index_variable: e.target.value })} sx={{ ...fieldSx, '& input': { fontFamily: 'monospace' } }} />
            </Box>
          </Box>
        )}

        {mode === 'Pagination (Cursor)' && (
          <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1.25 }}>
            <Box>
              <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', mb: 0.6 }}>Initial Cursor</Typography>
              <TextField fullWidth size="small" value={config.initial_cursor ?? '1'} onChange={(e) => patch({ initial_cursor: e.target.value })} sx={{ ...fieldSx, '& input': { fontFamily: 'monospace' } }} />
            </Box>
            <Box>
              <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', mb: 0.6 }}>Cursor Variable</Typography>
              <TextField fullWidth size="small" value={config.cursor_variable ?? 'cursor'} onChange={(e) => patch({ cursor_variable: e.target.value })} sx={{ ...fieldSx, '& input': { fontFamily: 'monospace' } }} />
            </Box>
            <Box>
              <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', mb: 0.6 }}>Page Index Var</Typography>
              <TextField fullWidth size="small" value={config.index_variable ?? 'index'} onChange={(e) => patch({ index_variable: e.target.value })} sx={{ ...fieldSx, '& input': { fontFamily: 'monospace' } }} />
            </Box>
          </Box>
        )}
      </Box>
      )}

      <Box sx={{ p: 2, borderRadius: 2.25, bgcolor: '#17172b', border: '1px solid #2e2e4c', display: 'grid', gridTemplateColumns: execMode === 'Concurrent (batch)' ? '2fr 1fr 1fr' : '2fr 1fr', gap: 1.5, alignItems: 'end' }}>
        <Box>
          <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', mb: 0.7 }}>Execution Mode</Typography>
          <Box sx={{ display: 'flex', gap: 0.75 }}>
            {['Sequential', 'Parallel', 'Concurrent (batch)'].map((em) => {
              const active = execMode === em;
              return (
                <Box key={em} onClick={() => patch({ execution_mode: em })} sx={{ flex: 1, textAlign: 'center', py: 0.85, px: 1, borderRadius: 1.75, cursor: 'pointer', fontSize: 12, fontWeight: 700, bgcolor: active ? '#6366f1' : '#1d1d33', color: active ? '#fff' : '#94a3b8', border: active ? '1px solid #818cf8' : '1px solid #30304d' }}>
                  {em === 'Concurrent (batch)' ? 'Batch' : em}
                </Box>
              );
            })}
          </Box>
        </Box>
        {execMode === 'Concurrent (batch)' && (
          <Box>
            <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', mb: 0.7 }}>Batch Size</Typography>
            <TextField fullWidth size="small" type="number" value={config.batch_size ?? 5} onChange={(e) => patch({ batch_size: Math.max(1, Number(e.target.value) || 1) })} sx={{ ...fieldSx, '& input': { fontFamily: 'monospace' } }} />
          </Box>
        )}
        <Box>
          <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', mb: 0.7 }}>Max Iterations</Typography>
          <TextField fullWidth size="small" type="number" value={config.max_iterations ?? 1000} onChange={(e) => patch({ max_iterations: Math.max(1, Number(e.target.value) || 1000) })} sx={{ ...fieldSx, '& input': { fontFamily: 'monospace' } }} />
        </Box>
      </Box>

      <Box sx={{ px: 2, py: 1.25, borderRadius: 2, bgcolor: '#141424', border: '1px solid #2b2b46', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
        <Typography sx={{ fontSize: 12.5, color: '#cbd5e1', fontWeight: 500 }}>{summaryText}</Typography>
        <Chip label={execMode.toUpperCase()} size="small" sx={{ bgcolor: 'rgba(16,185,129,0.16)', color: '#6ee7b7', fontFamily: 'monospace', fontSize: 10.5, fontWeight: 700 }} />
      </Box>
    </Box>
  );
};
