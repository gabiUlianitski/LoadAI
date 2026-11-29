/**
 * Dropdown of saved connectors for `connector` config fields (dark workflow dialog style).
 */
import { useCallback, useEffect, useState } from 'react';
import { Box, CircularProgress, FormControl, IconButton, MenuItem, Select, Tooltip, Typography } from '@mui/material';
import { OpenInNew, Refresh } from '@mui/icons-material';
import { useLabels } from '../../contexts/LabelsContext';
import { Connector, ConnectorCategory, connectorsApi, providerInfo } from '../../lib/connectors';

const STATUS_COLOR: Record<string, string> = { connected: '#22c55e', untested: '#8080a0', error: '#ef4444' };

interface ConnectorSelectProps {
  value: string;
  categories: ConnectorCategory[];
  onChange: (connectorId: string) => void;
  sx?: Record<string, any>;
}

export default function ConnectorSelect({ value, categories, onChange, sx }: ConnectorSelectProps) {
  const { t } = useLabels();
  const [connectors, setConnectors] = useState<Connector[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const categoryKey = categories.join(',');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setConnectors(await connectorsApi.list(categoryKey ? (categoryKey.split(',') as ConnectorCategory[]) : undefined));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [categoryKey]);

  useEffect(() => {
    load();
  }, [load]);

  const missing = Boolean(value) && !loading && !connectors.some((c) => c.id === value);

  return (
    <Box>
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
        <FormControl fullWidth size="small">
          <Select
            value={missing ? '' : value || ''}
            displayEmpty
            onChange={(e) => onChange(String(e.target.value))}
            sx={sx}
            MenuProps={{ PaperProps: { sx: { bgcolor: '#2a2a42', '& .MuiMenuItem-root': { color: '#e0e0e0' } } } }}
          >
            <MenuItem value="" disabled>
              <em style={{ color: '#8080a0' }}>{loading ? '…' : t('connectors.select_placeholder')}</em>
            </MenuItem>
            {connectors.map((c) => (
              <MenuItem key={c.id} value={c.id}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, width: '100%' }}>
                  <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: STATUS_COLOR[c.status] || '#8080a0', flexShrink: 0 }} />
                  <Typography sx={{ fontSize: 13, flex: 1 }} noWrap>{c.name}</Typography>
                  <Typography sx={{ fontSize: 11, color: '#a0a0c0' }}>
                    {providerInfo(c.provider).label}
                    {c.dimensions ? ` · ${c.dimensions}D` : ''}
                  </Typography>
                </Box>
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <Tooltip title={t('common.refresh')} arrow>
          <span>
            <IconButton size="small" onClick={load} disabled={loading} sx={{ color: '#a0a0c0' }}>
              {loading ? <CircularProgress size={16} sx={{ color: '#8b5cf6' }} /> : <Refresh fontSize="small" />}
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title={t('connectors.manage')} arrow>
          <IconButton size="small" component="a" href="/connectors" target="_blank" rel="noreferrer" sx={{ color: '#a0a0c0' }}>
            <OpenInNew fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>
      {error && <Typography sx={{ fontSize: 11, color: '#ef4444', mt: 0.5 }}>⚠️ {t('connectors.load_error')}: {error}</Typography>}
      {!error && !loading && connectors.length === 0 && (
        <Typography sx={{ fontSize: 11, color: '#f59e0b', mt: 0.5 }}>💡 {t('connectors.none_available')}</Typography>
      )}
      {missing && (
        <Typography sx={{ fontSize: 11, color: '#ef4444', mt: 0.5 }}>⚠️ {t('connectors.missing_selected')}</Typography>
      )}
    </Box>
  );
}
