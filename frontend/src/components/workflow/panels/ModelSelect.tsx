/**
 * Dropdown of the embedding model registry for `model` config fields (dark workflow dialog style).
 * The parent loads the registry once per dialog and passes it in.
 */
import { Box, CircularProgress, FormControl, IconButton, MenuItem, Select, Tooltip, Typography } from '@mui/material';
import { OpenInNew, Refresh } from '@mui/icons-material';
import { useLabels } from '../../../contexts/LabelsContext';
import { EmbeddingModel, modelProviderInfo } from '../../../lib/models';

interface ModelSelectProps {
  value: string;
  models: EmbeddingModel[];
  loading: boolean;
  error: string | null;
  onChange: (modelId: string) => void;
  onRefresh: () => void;
  sx?: Record<string, any>;
  /** Only offer models of this vector size (the current selection always stays visible) */
  dimensions?: number | null;
  /** Never offer this model (e.g. the one picked as the projection source) */
  excludeId?: string;
  /** Label of the selectable empty choice ("Not set", "From Vector Source: …", "Auto-detect") */
  emptyLabel: string;
}

export default function ModelSelect({
  value,
  models,
  loading,
  error,
  onChange,
  onRefresh,
  sx,
  dimensions,
  excludeId,
  emptyLabel,
}: ModelSelectProps) {
  const { t } = useLabels();
  const list: EmbeddingModel[] = Array.isArray(models) ? models : Array.isArray((models as any)?.models) ? (models as any).models : [];
  const fits = (m: EmbeddingModel) => m.is_verified !== false && (!dimensions || m.dimensions === dimensions) && m.id !== excludeId;
  const visible = list.filter((m) => m.id === value || fits(m));
  const selected = list.find((m) => m.id === value);
  const missing = Boolean(value) && !loading && !selected;
  const mismatch = Boolean(selected && !fits(selected));
  const nothingFits = !loading && !error && list.length > 0 && !list.some(fits);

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
            <MenuItem value="">
              <Typography sx={{ fontSize: 13, color: '#c4b5fd' }} noWrap>
                {loading ? '…' : emptyLabel}
              </Typography>
            </MenuItem>
            {visible.map((m) => (
              <MenuItem key={m.id} value={m.id}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, width: '100%', minWidth: 0 }}>
                  <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: modelProviderInfo(m.provider).color, flexShrink: 0 }} />
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontSize: 13 }} noWrap>{m.name}</Typography>
                    <Typography sx={{ fontSize: 10, color: '#8080a0', fontFamily: 'monospace' }} noWrap dir="ltr">
                      {m.model_id}
                    </Typography>
                  </Box>
                  <Typography sx={{ fontSize: 11, color: '#a0a0c0', flexShrink: 0 }}>
                    {m.provider_label} · {m.dimensions}D{m.matrix_status === 'calibrated' ? ' · W' : ''}
                  </Typography>
                </Box>
              </MenuItem>
            ))}
          </Select>
        </FormControl>
        <Tooltip title={t('common.refresh')} arrow>
          <span>
            <IconButton size="small" onClick={onRefresh} disabled={loading} sx={{ color: '#a0a0c0' }}>
              {loading ? <CircularProgress size={16} sx={{ color: '#8b5cf6' }} /> : <Refresh fontSize="small" />}
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title={t('models.manage')} arrow>
          <IconButton size="small" component="a" href="/models" target="_blank" rel="noreferrer" sx={{ color: '#a0a0c0' }}>
            <OpenInNew fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>
      {error && <Typography sx={{ fontSize: 11, color: '#ef4444', mt: 0.5 }}>⚠️ {t('models.load_error')}: {error}</Typography>}
      {!error && !loading && list.length === 0 && (
        <Typography sx={{ fontSize: 11, color: '#f59e0b', mt: 0.5 }}>💡 {t('models.none_available')}</Typography>
      )}
      {nothingFits && dimensions && (
        <Typography sx={{ fontSize: 11, color: '#f59e0b', mt: 0.5 }}>
          💡 {t('workflow.model_match.none').replace('{dims}', String(dimensions))}
        </Typography>
      )}
      {mismatch && dimensions && selected && selected.dimensions !== dimensions && (
        <Typography sx={{ fontSize: 11, color: '#ef4444', mt: 0.5 }}>
          ⚠️ {t('workflow.model_match.mismatch').replace('{model}', selected.name).replace('{model_dims}', String(selected.dimensions)).replace('{dims}', String(dimensions))}
        </Typography>
      )}
      {missing && <Typography sx={{ fontSize: 11, color: '#ef4444', mt: 0.5 }}>⚠️ {t('models.missing_selected')}</Typography>}
    </Box>
  );
}
