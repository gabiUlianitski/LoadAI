import React, { useState } from 'react';
import {
  Box, Button, Chip, CircularProgress, FormControl, IconButton,
  InputAdornment, MenuItem, Paper, Select, TextField, Tooltip, Typography,
} from '@mui/material';
import {
  AutoFixHigh, Check, ContentCopy, PlayArrow, Refresh, Terminal,
} from '@mui/icons-material';
import { API_BASE_URL } from '../../../config';

interface WebhookTriggerConfigPanelProps {
  config: Record<string, any>;
  setConfig: React.Dispatch<React.SetStateAction<Record<string, any>>>;
  availableApis: any[];
  loadingApis: boolean;
  fetchApis: () => void;
  creatingWebhookApi: boolean;
  webhookApiMsg: string;
  handleCreateWebhookApi: () => void;
  onOpenJsonBuilder: () => void;
}

export const WebhookTriggerConfigPanel: React.FC<WebhookTriggerConfigPanelProps> = ({
  config, setConfig, availableApis, loadingApis, fetchApis,
  creatingWebhookApi, webhookApiMsg, handleCreateWebhookApi, onOpenJsonBuilder,
}) => {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  const cleanSlug = String(config.api_slug || '').trim().replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  const rawUrl = String(config.webhook_url || '').trim();
  const validSavedUrl = rawUrl && !rawUrl.startsWith('Click') ? rawUrl : '';
  const liveUrl = cleanSlug ? API_BASE_URL + '/custom-apis/hooks/' + cleanSlug : validSavedUrl;
  const expectedEp = cleanSlug ? '/custom-apis/hooks/' + cleanSlug : '';
  const matchedInRegistry = (availableApis || []).find(
    (a) => (config.existing_webhook_key && a.api_key === config.existing_webhook_key) || (expectedEp && a.endpoint === expectedEp)
  );
  const isRegistered = loadingApis ? Boolean(config.existing_webhook_key && !config._deleted_from_registry) : Boolean(matchedInRegistry);
  const sourceMode = matchedInRegistry ? 'Use Existing Webhook' : (config.webhook_source || config.webhook_mode || 'Create New Webhook');



  const handleCopy = (text: string, which: 'url' | 'curl') => {
    if (!text) return;
    navigator.clipboard?.writeText(text);
    if (which === 'url') { setCopiedUrl(true); setTimeout(() => setCopiedUrl(false), 1800); }
    else { setCopiedCurl(true); setTimeout(() => setCopiedCurl(false), 1800); }
  };

  const handleTestFire = async () => {
    if (!liveUrl) return;
    setTesting(true);
    setTestResult(null);
    try {
      let bodyObj: any = {};
      try { bodyObj = JSON.parse(config.payload_schema || '{}'); } catch {}
      const res = await fetch(liveUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(bodyObj) });
      setTestResult({ ok: res.ok, text: res.ok ? '200 OK - Triggered' : 'HTTP ' + res.status });
    } catch (e: any) {
      setTestResult({ ok: false, text: e?.message || 'Request failed' });
    } finally { setTesting(false); }
  };

  const formatSchema = () => {
    try {
      const parsed = JSON.parse(config.payload_schema || '{}');
      setConfig((prev) => ({ ...prev, payload_schema: JSON.stringify(parsed, null, 2) }));
    } catch {}
  };

  const webhookApis = (availableApis || []).filter((a) => a.api_group === 'webhooks' || String(a.endpoint || '').startsWith('/custom-apis/hooks/'));
  const curlSnippet = liveUrl ? 'curl -X POST "' + liveUrl + '" -H "Content-Type: application/json" -d \'' + (config.payload_schema || '{}').replace(/\s+/g, ' ').trim() + '\'' : '';

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Paper elevation={0} sx={{ p: 2.25, borderRadius: 2.5, background: 'linear-gradient(180deg, rgba(34,34,62,0.95) 0%, rgba(24,24,44,0.98) 100%)', border: '1px solid rgba(129,140,248,0.28)', boxShadow: '0 8px 24px rgba(0,0,0,0.28)' }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.75, flexWrap: 'wrap', gap: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box sx={{ width: 22, height: 22, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: 'rgba(99,102,241,0.22)', border: '1px solid rgba(129,140,248,0.45)', color: '#a5b4fc', fontSize: 11.5, fontWeight: 800 }}>1</Box>
            <Typography sx={{ fontSize: 13.5, fontWeight: 700, color: '#f8fafc', letterSpacing: 0.2 }}>Endpoint Setup</Typography>
          </Box>
          <Box sx={{ display: 'flex', bgcolor: '#111120', p: 0.35, borderRadius: 1.5, border: '1px solid rgba(148,163,184,0.16)' }}>
            {['Create New Webhook', 'Use Existing Webhook'].map((mode) => {
              const active = sourceMode === mode;
              return (
                <Button key={mode} size="small" onClick={() => setConfig((prev) => ({ ...prev, webhook_source: mode, webhook_mode: mode }))}
                  sx={{ px: 1.4, py: 0.4, fontSize: 11.5, fontWeight: 700, textTransform: 'none', borderRadius: 1.2, bgcolor: active ? '#6366f1' : 'transparent', color: active ? '#fff' : '#94a3b8' }}>
                  {mode === 'Create New Webhook' ? 'New Endpoint' : 'Existing Registry'}
                </Button>
              );
            })}
          </Box>
        </Box>

        {sourceMode === 'Use Existing Webhook' ? (
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
            <FormControl fullWidth size="small" sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#121222', color: '#f1f5f9', borderRadius: 1.5 } }}>
              <Select value={matchedInRegistry?.api_key || config.existing_webhook_key || ''} displayEmpty
                onChange={async (e) => {
                  const apiKey = String(e.target.value);
                  const picked = (availableApis || []).find((a) => a.api_key === apiKey);
                  const ep = picked?.endpoint || '';
                  const derivedSlug = ep.startsWith('/custom-apis/hooks/') ? ep.replace('/custom-apis/hooks/', '') : '';
                  const fullUrl = ep ? (ep.startsWith('http') ? ep : API_BASE_URL + ep) : '';
                  setConfig((prev) => ({ ...prev, webhook_source: 'Use Existing Webhook', webhook_mode: 'Use Existing Webhook', _deleted_from_registry: false, existing_webhook_key: apiKey, api_slug: derivedSlug || prev.api_slug || '', webhook_url: fullUrl || prev.webhook_url || '' }));
                  if (!apiKey) return;
                  try {
                    const r = await fetch(API_BASE_URL + '/custom-apis/' + encodeURIComponent(apiKey));
                    if (r.ok) {
                      const detail = await r.json();
                      let pObj: any = detail.request_params || {};
                      while (typeof pObj === 'string') { try { pObj = JSON.parse(pObj); } catch { break; } }
                      const detEp = detail.endpoint || ep;
                      const detSlug = pObj.slug || (detEp.startsWith('/custom-apis/hooks/') ? detEp.replace('/custom-apis/hooks/', '') : derivedSlug);
                      const detUrl = detEp ? (detEp.startsWith('http') ? detEp : API_BASE_URL + detEp) : fullUrl;
                      setConfig((prev) => ({ ...prev, webhook_source: 'Use Existing Webhook', webhook_mode: 'Use Existing Webhook', _deleted_from_registry: false, existing_webhook_key: apiKey, api_slug: detSlug || '', webhook_url: detUrl || '', payload_schema: typeof pObj.payload_schema === 'string' && pObj.payload_schema.trim() ? pObj.payload_schema : prev.payload_schema }));
                    }
                  } catch {}
                }}
                MenuProps={{ sx: { zIndex: 2000 }, PaperProps: { sx: { bgcolor: '#22223a', color: '#e2e8f0', maxHeight: 300 } } }}>
                <MenuItem value="" disabled><em>{loadingApis ? 'Loading webhooks...' : 'Select an existing webhook from API Registry...'}</em></MenuItem>
                {webhookApis.map((a) => (
                  <MenuItem key={a.api_key} value={a.api_key}>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: 1.5 }}>
                      <Typography sx={{ fontSize: 13, fontWeight: 600, color: '#fff' }}>{a.display_name || a.name}</Typography>
                      <Typography sx={{ fontSize: 11.5, color: '#94a3b8', fontFamily: 'monospace' }}>{a.endpoint}</Typography>
                    </Box>
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <Tooltip title="Refresh API Registry">
              <IconButton size="small" disabled={loadingApis} onClick={fetchApis} sx={{ color: '#a5b4fc', bgcolor: '#121222', border: '1px solid #303050', borderRadius: 1.5, p: 1 }}>
                {loadingApis ? <CircularProgress size={16} /> : <Refresh fontSize="small" />}
              </IconButton>
            </Tooltip>
          </Box>
        ) : (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'center', flexWrap: { xs: 'wrap', sm: 'nowrap' } }}>
              <TextField fullWidth size="small" placeholder="ingest-orders (auto-generated if empty)" value={config.api_slug || ''}
                onChange={(e) => setConfig((prev) => ({ ...prev, api_slug: e.target.value }))}
                sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#121222', color: '#f8fafc', fontFamily: 'monospace', fontSize: 13.5, borderRadius: 1.5 } }}
                InputProps={{ startAdornment: (<InputAdornment position="start"><Typography sx={{ fontSize: 12.5, color: '#64748b', fontFamily: 'monospace' }}>/hooks/</Typography></InputAdornment>) }} />
              <Button variant="contained" onClick={handleCreateWebhookApi} disabled={creatingWebhookApi}
                sx={{ flexShrink: 0, px: 2.25, py: 0.95, borderRadius: 1.5, fontWeight: 700, fontSize: 12.5, textTransform: 'none', background: 'linear-gradient(135deg, #6366f1, #8b5cf6)', boxShadow: '0 4px 14px rgba(99,102,241,0.35)' }}>
                {creatingWebhookApi ? 'Registering...' : 'Register Endpoint'}
              </Button>
            </Box>
            {webhookApiMsg && <Typography sx={{ fontSize: 12, color: webhookApiMsg.startsWith('Error') ? '#f87171' : '#34d399', fontWeight: 500 }}>{webhookApiMsg}</Typography>}
          </Box>
        )}

        <Box sx={{ mt: 1.75, borderRadius: 1.75, overflow: 'hidden', bgcolor: '#0d0d18', border: '1px solid rgba(148,163,184,0.16)' }}>
          <Box sx={{ px: 1.5, py: 0.75, bgcolor: 'rgba(255,255,255,0.03)', borderBottom: '1px solid rgba(148,163,184,0.1)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: isRegistered ? '#22c55e' : '#f59e0b', boxShadow: isRegistered ? '0 0 8px #22c55e' : '0 0 8px #f59e0b' }} />
              <Typography sx={{ fontSize: 11, fontWeight: 700, letterSpacing: 0.5, textTransform: 'uppercase', color: isRegistered ? '#4ade80' : '#fbbf24' }}>
                {isRegistered ? 'Live Listener Active' : config._deleted_from_registry ? 'Removed from API Registry - Re-register to Activate' : 'Draft Preview - Click Register Endpoint'}
              </Typography>
            </Box>
            {testResult && <Typography sx={{ fontSize: 11, fontWeight: 700, color: testResult.ok ? '#4ade80' : '#f87171' }}>{testResult.text}</Typography>}
          </Box>
          <Box sx={{ p: 1.25, display: 'flex', alignItems: 'center', gap: 1, flexWrap: { xs: 'wrap', sm: 'nowrap' } }}>
            <Chip label="POST" size="small" sx={{ height: 22, fontSize: 10.5, fontWeight: 800, letterSpacing: 0.5, bgcolor: 'rgba(16,185,129,0.16)', color: '#34d399', border: '1px solid rgba(16,185,129,0.35)' }} />
            <Typography sx={{ flex: 1, fontSize: 12.5, fontFamily: 'monospace', color: liveUrl ? '#7dd3fc' : '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {liveUrl || 'Enter a slug or pick an existing webhook'}
            </Typography>
            {liveUrl && (
              <Box sx={{ display: 'flex', gap: 0.75, flexShrink: 0 }}>
                <Button size="small" startIcon={copiedUrl ? <Check sx={{ fontSize: 13 }} /> : <ContentCopy sx={{ fontSize: 13 }} />} onClick={() => handleCopy(liveUrl, 'url')} sx={{ textTransform: 'none', fontSize: 11, fontWeight: 700, color: copiedUrl ? '#4ade80' : '#e2e8f0', bgcolor: 'rgba(255,255,255,0.06)', px: 1.1, py: 0.3, borderRadius: 1 }}>{copiedUrl ? 'Copied' : 'URL'}</Button>
                <Button size="small" startIcon={copiedCurl ? <Check sx={{ fontSize: 13 }} /> : <Terminal sx={{ fontSize: 13 }} />} onClick={() => handleCopy(curlSnippet, 'curl')} sx={{ textTransform: 'none', fontSize: 11, fontWeight: 700, color: copiedCurl ? '#4ade80' : '#c4b5fd', bgcolor: 'rgba(99,102,241,0.16)', px: 1.1, py: 0.3, borderRadius: 1 }}>{copiedCurl ? 'Copied' : 'cURL'}</Button>
                {isRegistered && <Button size="small" disabled={testing} startIcon={<PlayArrow sx={{ fontSize: 14 }} />} onClick={handleTestFire} sx={{ textTransform: 'none', fontSize: 11, fontWeight: 700, color: '#34d399', bgcolor: 'rgba(16,185,129,0.16)', px: 1.1, py: 0.3, borderRadius: 1 }}>{testing ? 'Sending...' : 'Test'}</Button>}
              </Box>
            )}
          </Box>
        </Box>
      </Paper>

      <Paper elevation={0} sx={{ p: 2, bgcolor: '#18182c', border: '1px solid rgba(148,163,184,0.16)', borderRadius: 2.5 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.25, flexWrap: 'wrap', gap: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box sx={{ width: 22, height: 22, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: 'rgba(139,92,246,0.22)', border: '1px solid rgba(167,139,250,0.45)', color: '#c4b5fd', fontSize: 11.5, fontWeight: 800 }}>2</Box>
            <Box>
              <Typography sx={{ fontSize: 13.5, fontWeight: 700, color: '#f8fafc' }}>Expected Payload Schema</Typography>
              <Typography sx={{ fontSize: 11.5, color: '#94a3b8' }}>Sample JSON keys exposed to downstream workflow nodes</Typography>
            </Box>
          </Box>
          <Box sx={{ display: 'flex', gap: 0.75 }}>
            <Button size="small" startIcon={<AutoFixHigh sx={{ fontSize: 13 }} />} onClick={formatSchema} sx={{ fontSize: 11, py: 0.35, px: 1.1, textTransform: 'none', color: '#cbd5e1', bgcolor: 'rgba(255,255,255,0.05)', fontWeight: 600, borderRadius: 1 }}>Format</Button>
            <Button size="small" onClick={onOpenJsonBuilder} sx={{ fontSize: 11, py: 0.35, px: 1.25, textTransform: 'none', color: '#e9d5ff', bgcolor: 'rgba(139,92,246,0.22)', border: '1px solid rgba(167,139,250,0.45)', fontFamily: 'monospace', fontWeight: 700, borderRadius: 1 }}>fx Structure Builder</Button>
          </Box>
        </Box>
        <TextField fullWidth multiline minRows={4} maxRows={9} value={config.payload_schema ?? '{}'} onChange={(e) => setConfig((prev) => ({ ...prev, payload_schema: e.target.value }))} placeholder='{
  "event": "order.created",
  "order_id": 1001
}' sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#0d0d18', color: '#e2e8f0', fontFamily: 'monospace', fontSize: 12.5, lineHeight: 1.55, borderRadius: 1.5 } }} />
      </Paper>
    </Box>
  );
};
