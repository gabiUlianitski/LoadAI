/**
 * Workflow sidebar tab "Connectors": the vector pipeline nodes (draggable) and
 * the saved connectors they can use (read-only overview, managed in /connectors).
 */
import { useCallback, useEffect, useState } from 'react';
import { Box, CircularProgress, IconButton, Tooltip, Typography } from '@mui/material';
import { OpenInNew, Refresh } from '@mui/icons-material';
import { useLabels } from '../../contexts/LabelsContext';
import { Connector, connectorsApi, providerInfo } from '../../lib/connectors';
import { componentRegistry } from './index';

const VECTOR_TYPES = ['vector-source', 'vector-target', 'vectorvault-model-target'];
const STATUS_COLOR: Record<string, string> = { connected: '#22c55e', untested: '#8080a0', error: '#ef4444' };

interface Props {
  onDragStart: (e: React.DragEvent, type: string) => void;
}

export default function ConnectorsSidebarTab({ onDragStart }: Props) {
  const { t } = useLabels();
  const [connectors, setConnectors] = useState<Connector[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setConnectors(await connectorsApi.list());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const nodes = VECTOR_TYPES.map((type) => componentRegistry[type]).filter(Boolean);

  return (
    <>
      <Typography sx={{ fontSize: 10, textTransform: 'uppercase', color: '#707090', fontWeight: 600, mb: 1 }}>
        🧬 {t('connectors.sidebar.nodes')} ({nodes.length})
      </Typography>
      {nodes.map((component) => (
        <Box
          key={component.type}
          draggable
          onDragStart={(e) => onDragStart(e, component.type)}
          sx={{
            background: 'linear-gradient(135deg, #252538 0%, #2a2a3e 100%)',
            border: '1px solid #3d3d54', borderRadius: 1, p: 1.5, mb: 1,
            display: 'flex', alignItems: 'center', gap: 1.5, cursor: 'grab', transition: 'all 0.2s',
            '&:hover': {
              background: 'linear-gradient(135deg, #2d2d44 0%, #323246 100%)',
              borderColor: '#6366f1', transform: 'translateX(4px)',
              boxShadow: '0 2px 8px rgba(99, 102, 241, 0.2)',
            },
            '&:active': { cursor: 'grabbing' },
          }}
        >
          <Box sx={{
            width: 32, height: 32, background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
            borderRadius: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, flexShrink: 0,
          }}>
            {component.icon}
          </Box>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e0e0e0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {component.name}
            </Typography>
            <Typography sx={{ fontSize: 10, color: '#707090', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {component.description}
            </Typography>
          </Box>
        </Box>
      ))}

      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mt: 3, mb: 1 }}>
        <Typography sx={{ fontSize: 10, textTransform: 'uppercase', color: '#707090', fontWeight: 600 }}>
          🔌 {t('connectors.sidebar.saved')} ({connectors.length})
        </Typography>
        <Box sx={{ display: 'flex' }}>
          <Tooltip title={t('common.refresh')} arrow>
            <span>
              <IconButton size="small" onClick={load} disabled={loading} sx={{ color: '#a0a0c0' }}>
                {loading ? <CircularProgress size={14} sx={{ color: '#8b5cf6' }} /> : <Refresh fontSize="small" />}
              </IconButton>
            </span>
          </Tooltip>
          <Tooltip title={t('connectors.manage')} arrow>
            <IconButton size="small" component="a" href="/connectors" target="_blank" rel="noreferrer" sx={{ color: '#a0a0c0' }}>
              <OpenInNew fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
      </Box>

      {error && (
        <Typography sx={{ fontSize: 11, color: '#ef4444' }}>âš ️ {t('connectors.load_error')}: {error}</Typography>
      )}
      {!error && !loading && connectors.length === 0 && (
        <Typography sx={{ fontSize: 11, color: '#f59e0b' }}>💡 {t('connectors.none_available')}</Typography>
      )}
      {connectors.map((c) => (
        <Box
          key={c.id}
          sx={{
            border: '1px solid #3d3d54', borderLeft: `3px solid ${providerInfo(c.provider).color}`,
            borderRadius: 1, p: 1, mb: 0.75, bgcolor: '#20202f',
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: STATUS_COLOR[c.status] || '#8080a0', flexShrink: 0 }} />
            <Typography sx={{ fontSize: 12, fontWeight: 600, color: '#e0e0e0', flex: 1 }} noWrap>{c.name}</Typography>
            {c.dimensions ? <Typography sx={{ fontSize: 10, color: '#a78bfa' }}>{c.dimensions}D</Typography> : null}
          </Box>
          <Typography sx={{ fontSize: 10, color: '#707090', ml: 2 }} noWrap>
            {providerInfo(c.provider).label} · {t(`connectors.tab.${c.category}`)}
          </Typography>
        </Box>
      ))}
    </>
  );
}

