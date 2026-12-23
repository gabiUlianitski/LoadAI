import React, { useCallback, useEffect, useState } from 'react';
import { Box, Button, FormControl, MenuItem, Select, Typography } from '@mui/material';
import { connectorsApi } from '../../../lib/connectors';

const ROWS = [
  { key: 'id_target_field', source: 'id', fallback: 'id', hint: 'Primary / upsert key' },
  { key: 'vector_target_field', source: 'embed', fallback: 'embedding', hint: 'Vector column' },
  { key: 'metadata_target_field', source: 'metadata', fallback: 'metadata', hint: 'JSON / payload column' },
] as const;

export function DocumentEmbedderMappingTab({
  config,
  setConfig,
  outputNode,
  inputSx,
}: {
  config: Record<string, any>;
  setConfig: (next: Record<string, any>) => void;
  outputNode?: any;
  inputSx?: any;
}) {
  const [cols, setCols] = useState<{ name: string; type?: string; is_vector?: boolean }[]>([]);
  const [targetLabel, setTargetLabel] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);

  const loadTargetCols = useCallback(async () => {
    setLoading(true);
    setNote('');
    try {
      const outConnId = outputNode?.config?.connector_id || outputNode?.config?.connectorId;
      if (!outputNode || !outConnId) {
        setTargetLabel('');
        setCols([]);
        setNote('Using defaults until a target connector is wired.');
        return;
      }
      const conn = (await connectorsApi.list()).find((c: any) => c.id === outConnId);
      if (!conn) {
        setNote('Target connector not found; using defaults.');
        return;
      }
      const tbl = String(
        outputNode?.config?.table_name || conn.config?.collection || conn.config?.table_name || conn.config?.table || ''
      ).trim();
      setTargetLabel(`${conn.name || outConnId}${tbl ? ` -> ${tbl}` : ''}`);
      const discovered = await connectorsApi.discover({
        connector_id: outConnId,
        provider: conn.provider || 'pgvector',
        config: conn.config || {},
      });
      const tables = Array.isArray(discovered.tables) ? discovered.tables : [];
      const matched =
        tables.find((tb: any) => (tb.name || tb.table) === tbl) ||
        tables.find((tb: any) => String(tb.name || tb.table || '').toLowerCase() === tbl.toLowerCase()) ||
        tables[0];
      const foundCols = Array.isArray(matched?.columns) ? matched.columns : [];
      setCols(foundCols);
      if (!foundCols.length) setNote('No target columns discovered; using defaults.');
    } catch (e: any) {
      setNote(e?.message || 'Could not inspect target schema; using defaults.');
    } finally {
      setLoading(false);
    }
  }, [outputNode]);

  useEffect(() => {
    loadTargetCols();
  }, [loadTargetCols]);

  const detectedVec = cols.find((c) => c.is_vector || c.name === 'embedding')?.name;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Box>
          <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: '#e2e8f0' }}>
            Stream Output -&gt; Target Column
          </Typography>
          {targetLabel && (
            <Typography sx={{ fontSize: 11, color: '#34d399' }}>Target: {targetLabel}</Typography>
          )}
        </Box>
        <Button size="small" onClick={loadTargetCols} disabled={loading} sx={{ color: '#a78bfa', fontSize: 11 }}>
          {loading ? 'Loading...' : 'Refresh'}
        </Button>
      </Box>

      {note && <Typography sx={{ fontSize: 11.5, color: '#94a3b8' }}>{note}</Typography>}

      <Box sx={{ bgcolor: '#141424', border: '1px solid #32324e', borderRadius: 1.5, overflow: 'hidden' }}>
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 28px 1.2fr', px: 1.5, py: 0.75, bgcolor: '#1e1e34', borderBottom: '1px solid #32324e' }}>
          <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#a5b4fc' }}>Source output</Typography>
          <Box />
          <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#f59e0b' }}>Target column</Typography>
        </Box>

        {ROWS.map((row) => {
          const defaultCol = row.source === 'embed' && detectedVec ? detectedVec : row.fallback;
          const value = config[row.key] || defaultCol;
          const hasDiscovered = cols.length > 0;
          const choices = hasDiscovered
            ? Array.from(new Set([...cols.map((c) => c.name).filter(Boolean), config[row.key]].filter(Boolean)))
            : [];
          return (
            <Box
              key={row.source}
              sx={{
                display: 'grid',
                gridTemplateColumns: '1fr 28px 1.2fr',
                alignItems: 'center',
                px: 1.5,
                py: 0.9,
                borderBottom: '1px solid rgba(50,50,78,0.45)',
              }}
            >
              <Box>
                <Typography sx={{ fontSize: 12, color: '#e2e8f0', fontFamily: 'monospace', fontWeight: 600 }}>
                  {row.source}
                </Typography>
                <Typography sx={{ fontSize: 10.5, color: '#94a3b8' }}>{row.hint}</Typography>
              </Box>
              <Typography sx={{ color: '#8b5cf6', fontWeight: 700, textAlign: 'center' }}>-&gt;</Typography>
              <FormControl size="small" fullWidth>
                <Select
                  value={hasDiscovered ? (config[row.key] || (choices.includes(defaultCol) ? defaultCol : '')) : ''}
                  disabled={!hasDiscovered}
                  displayEmpty
                  onChange={(e) => setConfig({ ...config, [row.key]: e.target.value })}
                  sx={inputSx}
                  MenuProps={{
                    sx: { zIndex: 2000 },
                    PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0', fontSize: 12 } } },
                  }}
                >
                  <MenuItem value="">
                    <em>{hasDiscovered ? 'Select target column' : `Default (${defaultCol})`}</em>
                  </MenuItem>
                  {choices.map((colName) => {
                    const meta = cols.find((c) => c.name === colName);
                    return (
                      <MenuItem key={colName} value={colName}>
                        {colName}
                        {meta?.type ? ` (${meta.type})` : ''}
                      </MenuItem>
                    );
                  })}
                </Select>
              </FormControl>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
