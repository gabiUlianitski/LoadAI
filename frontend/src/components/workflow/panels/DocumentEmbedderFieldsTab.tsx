import React from 'react';
import { Box, Typography } from '@mui/material';

const SENSITIVE_RE = /^(password|secret|token|ssn|api_key)$/i;
const SKIP_EMBED_RE = /^(id|phone|email|url|website|avatar)$/i;
const URL_VAL_RE = /^https?:\/\//i;

export function inferEmbedDefaults(fields: string[], sampleRows: Record<string, any>[]) {
  const pdfMeta = new Set(['page', 'page_label', 'total_pages']);
  const nonPage = fields.filter((f) => !pdfMeta.has(f));
  if (nonPage.length === 1 && nonPage[0] === 'text') {
    return {
      isDocOnly: true,
      embed: ['text'],
      metadata: fields.filter((f) => pdfMeta.has(f)),
    };
  }
  const embed = fields.filter((f) => {
    if (SENSITIVE_RE.test(f) || SKIP_EMBED_RE.test(f)) return false;
    const vals = sampleRows.map((r) => r?.[f]).filter((v) => v != null && String(v).trim() !== '');
    return !(vals.length > 0 && vals.every((v) => URL_VAL_RE.test(String(v).trim())));
  });
  const metadata = fields.filter((f) => !SENSITIVE_RE.test(f));
  return { isDocOnly: false, embed, metadata };
}

export function DocumentEmbedderFieldsTab({
  config,
  setConfig,
  upstreamFields,
  sampleRows = [],
}: {
  config: Record<string, any>;
  setConfig: (next: Record<string, any>) => void;
  upstreamFields: string[];
  onFieldsResolved?: (resolved: string[]) => void;
  sampleRows?: Record<string, any>[];
  inputSx?: any;
}) {
  const fields = upstreamFields.length > 0 ? upstreamFields : ['text'];
  const inferred = inferEmbedDefaults(fields, sampleRows);
  const hasCfgEmbed = Array.isArray(config.embed_fields) && config.embed_fields.length > 0;
  const hasCfgMeta = Array.isArray(config.metadata_fields) && config.metadata_fields.length > 0;

  const embedFields: string[] = hasCfgEmbed ? config.embed_fields : inferred.embed;
  const metadataFields: string[] = hasCfgMeta ? config.metadata_fields : (hasCfgEmbed ? [] : inferred.metadata);
  const idField: string | null = config.id_field || null;
  const idCandidate: string | null = fields.find((f) => /^(id|_id|doc_id|chunk_id)$/i.test(f)) || null;
  const upstreamSig = upstreamFields.join('\0');
  React.useEffect(() => {
    if (upstreamFields.length === 0) return;
    const prev: string[] = Array.isArray(config._upstream_fields) ? config._upstream_fields : [];
    if (prev.join('\0') !== upstreamSig) {
      setConfig({ ...config, _upstream_fields: upstreamFields });
    }
  }, [upstreamSig]);

  const toggleId = (field: string) => {
    setConfig({ ...config, _upstream_fields: fields, id_field: idField === field ? null : field , incremental_id: false});
  };

  const toggle = (key: 'embed_fields' | 'metadata_fields', current: string[], field: string) => {
    const next = current.includes(field) ? current.filter((f) => f !== field) : [...current, field];
    setConfig({
      ...config,
      _upstream_fields: fields,
      embed_fields: key === 'embed_fields' ? next : embedFields,
      metadata_fields: key === 'metadata_fields' ? next : metadataFields,
    });
  };

  const previewRows = (sampleRows.length > 0
    ? sampleRows
    : [Object.fromEntries(fields.map((f) => [f, `<${f}>`]))]
  ).slice(0, 3);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <input
          type="checkbox"
          checked={Boolean(config?.incremental_id)}
          onChange={(e) => setConfig({ ...config, incremental_id: e.target.checked, ...(e.target.checked ? { id_field: '' } : {}) })}
        />
        <span>Incremental ID (auto-generate unique key per record)</span>
      </label>
      <Typography sx={{ fontSize: 11.5, color: '#94a3b8' }}>
        Record ID: <strong style={{ color: '#e2e8f0' }}>{idField || 'Auto (SHA-256)'}</strong> - uncheck all ID boxes to hash embedded text.
      </Typography>

      {inferred.isDocOnly ? (
        <Box sx={{ p: 1.5, bgcolor: '#252540', border: '1px solid #3d3d54', borderRadius: 1.5 }}>
          <Typography sx={{ fontSize: 12, color: '#cbd5e1' }}>
            {fields.includes('page') ? 'Embedding text; keeping page as metadata' : 'Embedding text'}
            {!idField && idCandidate && (
              <div style={{ marginTop: 4, color: '#fbbf24', fontSize: 11 }}>
                ? No ID selected (SHA-256 hash) ? check ID on <b>{idCandidate}</b> for stable upserts.
              </div>
            )}
          </Typography>
        </Box>
      ) : (
        <Box sx={{ bgcolor: '#141424', border: '1px solid #32324e', borderRadius: 1.5, overflow: 'hidden' }}>
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 56px 72px 84px', px: 1.5, py: 0.75, bgcolor: '#1e1e34', borderBottom: '1px solid #32324e' }}>
            <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#a5b4fc' }}>Field</Typography>
            <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#38bdf8', textAlign: 'center' }}>ID</Typography>
            <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#22c55e', textAlign: 'center' }}>Embed</Typography>
            <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#f59e0b', textAlign: 'center' }}>Metadata</Typography>
          </Box>
          {fields.map((f) => (
            <Box key={f} sx={{ display: 'grid', gridTemplateColumns: '1fr 56px 72px 84px', alignItems: 'center', px: 1.5, py: 0.6, borderBottom: '1px solid rgba(50,50,78,0.45)' }}>
              <Typography sx={{ fontSize: 12, color: '#e2e8f0', fontFamily: 'monospace' }}>{f}</Typography>
              <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                <input type="checkbox" checked={idField === f} onChange={() => toggleId(f)} style={{ accentColor: '#38bdf8', cursor: 'pointer' }} />
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                <input type="checkbox" checked={embedFields.includes(f)} onChange={() => toggle('embed_fields', embedFields, f)} style={{ accentColor: '#22c55e', cursor: 'pointer' }} />
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                <input type="checkbox" checked={metadataFields.includes(f)} onChange={() => toggle('metadata_fields', metadataFields, f)} style={{ accentColor: '#f59e0b', cursor: 'pointer' }} />
              </Box>
            </Box>
          ))}
        </Box>
      )}

      <Box sx={{ p: 1.5, bgcolor: '#141424', border: '1px solid #32324e', borderRadius: 1.5 }}>
        <Typography sx={{ fontSize: 11, fontWeight: 700, color: '#a5b4fc', mb: 1 }}>
          Live Preview ({previewRows.length})
        </Typography>
        {previewRows.map((row, idx) => {
          const text = embedFields
            .map((f) => [f, row?.[f]] as const)
            .filter(([, v]) => v != null && String(v).trim() !== '')
            .map(([f, v]) => `${f}: ${String(v).trim()}`)
            .join('\n');
          const metaKeys = metadataFields.filter((f) => row?.[f] !== undefined);
          return (
            <Box key={idx} sx={{ mb: idx < previewRows.length - 1 ? 1.25 : 0, pb: idx < previewRows.length - 1 ? 1.25 : 0, borderBottom: idx < previewRows.length - 1 ? '1px solid #262640' : 'none' }}>
              <Typography component="pre" sx={{ m: 0, fontSize: 11, color: '#e2e8f0', fontFamily: 'monospace', whiteSpace: 'pre-wrap' }}>
                {text || '(no embed fields selected)'}
              </Typography>
              <Typography sx={{ fontSize: 10.5, color: '#94a3b8', mt: 0.5 }}>
                metadata: {metaKeys.length ? metaKeys.join(', ') : '(none)'}
              </Typography>
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
