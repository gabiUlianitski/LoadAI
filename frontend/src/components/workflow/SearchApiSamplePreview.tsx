import React, { useState } from 'react';
import { Box, Typography, Chip, Button } from '@mui/material';
import { OpenInNew, DataObject, ViewList } from '@mui/icons-material';

export interface SearchApiSampleData {
  ok: boolean;
  message: string;
  fields: string[];
  results?: Array<{ position?: number; title?: string; url?: string; snippet?: string }>;
  rawData?: Record<string, any>;
}

export const SearchApiSamplePreview: React.FC<{ config: Record<string, any>; sampleFeedback: SearchApiSampleData | null }> = ({ config, sampleFeedback }) => {
  const [viewMode, setViewMode] = useState<'cards' | 'json'>('cards');
  const fields = sampleFeedback?.fields || (Array.isArray(config.output_fields) ? config.output_fields : []);
  const results = Array.isArray(sampleFeedback?.results) ? sampleFeedback.results : Array.isArray(config.sample_results) ? config.sample_results : [];
  const rawData = sampleFeedback?.rawData || config.sample_raw_data || null;

  if (!sampleFeedback && fields.length === 0 && results.length === 0) return null;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: '#171728', overflow: 'hidden' }}>
      <Box sx={{ p: 2, borderBottom: '1px solid #2e2e4a', flexShrink: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1, gap: 1 }}>
          <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: sampleFeedback?.ok === false ? '#f87171' : '#34d399' }}>
            {sampleFeedback?.message || `Detected ${fields.length} output fields`}
          </Typography>
          {(results.length > 0 || rawData) && (
            <Box sx={{ display: 'flex', gap: 0.75 }}>
              <Button size="small" startIcon={<ViewList sx={{ fontSize: 14 }} />} onClick={() => setViewMode('cards')}
                sx={{ fontSize: 11, py: 0.25, px: 1, textTransform: 'none', color: viewMode === 'cards' ? '#fff' : '#94a3b8', bgcolor: viewMode === 'cards' ? '#4f46e5' : '#252540' }}>
                Results ({results.length})
              </Button>
              <Button size="small" startIcon={<DataObject sx={{ fontSize: 14 }} />} onClick={() => setViewMode('json')}
                sx={{ fontSize: 11, py: 0.25, px: 1, textTransform: 'none', color: viewMode === 'json' ? '#fff' : '#94a3b8', bgcolor: viewMode === 'json' ? '#4f46e5' : '#252540' }}>
                Raw JSON
              </Button>
            </Box>
          )}
        </Box>
        {fields.length > 0 && (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.6 }}>
            {fields.map((f: string) => <Chip key={f} label={f} size="small" sx={{ bgcolor: '#262642', color: '#c4b5fd', border: '1px solid #4c1d95', fontSize: 11, height: 21 }} />)}
          </Box>
        )}
      </Box>

      <Box sx={{ flex: 1, overflowY: 'auto', p: 2 }}>
        {viewMode === 'cards' && results.length > 0 && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {results.map((item, idx) => (
              <Box key={idx} sx={{ p: 1.25, borderRadius: 1.5, bgcolor: '#202036', border: '1px solid #323254', '&:hover': { borderColor: '#6366f1' } }}>
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                  <Typography sx={{ fontSize: 12.5, fontWeight: 600, color: '#e2e8f0' }}>{item.position ? `${item.position}. ` : ''}{item.title || item.url || 'Untitled'}</Typography>
                  {item.url && <a href={item.url} target="_blank" rel="noopener noreferrer" style={{ color: '#818cf8', display: 'inline-flex', flexShrink: 0 }}><OpenInNew sx={{ fontSize: 14 }} /></a>}
                </Box>
                {item.url && <Typography sx={{ fontSize: 11, color: '#38bdf8', fontFamily: 'monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', mt: 0.25 }}>{item.url}</Typography>}
                {item.snippet && <Typography sx={{ fontSize: 11.5, color: '#94a3b8', mt: 0.5, lineHeight: 1.4 }}>{item.snippet}</Typography>}
              </Box>
            ))}
          </Box>
        )}
        {viewMode === 'json' && rawData && (
          <Box component="pre" sx={{ m: 0, p: 1.25, borderRadius: 1.5, bgcolor: '#111120', border: '1px solid #2e2e4a', color: '#cbd5e1', fontFamily: 'monospace', fontSize: 11.5, overflow: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
            {JSON.stringify(rawData, null, 2)}
          </Box>
        )}
      </Box>
    </Box>
  );
};
export default SearchApiSamplePreview;
