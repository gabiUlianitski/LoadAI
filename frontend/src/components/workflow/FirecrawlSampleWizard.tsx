import React, { useState, useMemo, useEffect } from 'react';
import { Box, Typography, Button, Chip, TextField, InputAdornment, IconButton } from '@mui/material';
import { Search, Close, ContentCut, Visibility, FilterAlt, AutoAwesome, ExpandMore, ExpandLess, VpnKey } from '@mui/icons-material';

export interface FirecrawlWizardProps {
  isFirecrawl: boolean;
  config: Record<string, any>;
  setConfig: React.Dispatch<React.SetStateAction<Record<string, any>>>;
  sampleFeedback: { ok: boolean; message: string; fields: string[]; rawMarkdown?: string; rawHtml?: string; detectedSelectors?: { selector: string; count: number }[] } | null;
  studioPane?: boolean;
  activeField?: string | null;
}

export function computeExpectedOutput(raw: string, sa: string, eb: string): string {
  let out = raw || '';
  if (sa.trim() && out.includes(sa.trim())) out = out.slice(out.indexOf(sa.trim()));
  if (eb.trim() && out.includes(eb.trim())) out = out.slice(0, out.indexOf(eb.trim()));
  return out.trim();
}

function htmlToCleanLines(doc: Document, incLinks = true): string {
  doc.querySelectorAll('script,style,noscript,svg').forEach((n) => n.remove());
  const blockTags = new Set(['P','DIV','SECTION','ARTICLE','HEADER','FOOTER','NAV','ASIDE','LI','TR','H1','H2','H3','H4','H5','H6','BR','BLOCKQUOTE','PRE']);
  const out: string[] = [];
  let buf = '';
  const flush = () => { const t = buf.replace(/\s+/g, ' ').trim(); if (t) out.push(t); buf = ''; };
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) { buf += (node.textContent || '') + ' '; return; }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as Element;
    if (el.tagName === 'A' && incLinks) {
      const href = el.getAttribute('href') || '';
      const label = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (label && href && !href.startsWith('javascript:')) { buf += '[' + label + '](' + href + ') '; return; }
    }
    const isBlock = blockTags.has(el.tagName);
    if (isBlock) flush();
    el.childNodes.forEach(walk);
    if (isBlock) flush();
  };
  if (doc.body) walk(doc.body);
  flush();
  return out.join('\n');
}

function applyLiveExclusions(rawHtml: string, rawMd: string, exclList: string[], incLinks = true) {
  if (!rawHtml) return { text: rawMd, removedCount: 0, strippedSnippets: [] as string[] };
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawHtml, 'text/html');
    let removedCount = 0;
    const strippedSnippets: string[] = [];
    for (const sel of exclList) {
      try {
        doc.querySelectorAll(sel).forEach((el) => {
          const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
          if (txt && strippedSnippets.length < 12) strippedSnippets.push('[' + sel + '] ' + txt.slice(0, 140));
          removedCount += 1;
          el.remove();
        });
      } catch {}
    }
    return { text: htmlToCleanLines(doc, incLinks), removedCount, strippedSnippets };
  } catch {
    return { text: rawMd, removedCount: 0, strippedSnippets: [] as string[] };
  }
}

const HASH_RE = /^#(_R_|__next|radix-|headlessui-|mui-|ember|react-|[a-z0-9_-]{12,})/i;
const COMMON_EXCLUDES = [
  { selector: 'nav', label: 'nav (Navigation)' },
  { selector: 'header', label: 'header (Top Bar)' },
  { selector: 'footer', label: 'footer (Page Footer)' },
  { selector: 'aside', label: 'aside (Sidebars)' },
  { selector: 'script', label: 'script' },
  { selector: 'style', label: 'style' },
  { selector: '.ads', label: '.ads (Ad Banners)' },
  { selector: '#cookie-banner', label: '#cookie-banner' },
  { selector: '.cookie-consent', label: '.cookie-consent' },
  { selector: '.sidebar', label: '.sidebar' },
  { selector: '.popup', label: '.popup' },
  { selector: 'iframe', label: 'iframe' },
];
const HEADER_PRESETS = [
  { label: 'Hebrew Locale (he-IL)', key: 'Accept-Language', value: 'he-IL,he;q=0.9,en-US;q=0.8' },
  { label: 'Browser User-Agent', key: 'User-Agent', value: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
  { label: 'Session Cookie', key: 'Cookie', value: 'session_id=YOUR_COOKIE_HERE' },
  { label: 'Bearer Token', key: 'Authorization', value: 'Bearer YOUR_TOKEN_HERE' },
];

export default function FirecrawlSampleWizard({ config, setConfig, sampleFeedback, studioPane, activeField }: FirecrawlWizardProps) {
  const [subTab, setSubTab] = useState<'lines' | 'selectors' | 'preview' | 'headers'>('lines');
  const [exclView, setExclView] = useState<'after' | 'removed'>('after');
  const [q, setQ] = useState('');
  const [selQ, setSelQ] = useState('');
  const [showHash, setShowHash] = useState(false);

  useEffect(() => {
    if (!activeField) return;
    if (activeField === 'exclude_selectors') setSubTab('selectors');
    else if (activeField === 'start_after' || activeField === 'end_before') setSubTab('lines');
    else if (activeField === 'include_links') setSubTab('preview');
    else if (activeField === 'headers') setSubTab('headers');
  }, [activeField]);

  const excl = useMemo(() => String(config.exclude_selectors || '').split(',').map((x) => x.trim()).filter(Boolean), [config.exclude_selectors]);
  const exclLower = useMemo(() => excl.map((x) => x.toLowerCase()), [excl]);
  const sa = String(config.start_after || '').trim();
  const eb = String(config.end_before || '').trim();
  const raw = sampleFeedback?.rawMarkdown || '';
  const rawHtml = sampleFeedback?.rawHtml || '';

  const liveExcl = useMemo(() => applyLiveExclusions(rawHtml, raw, excl, config.include_links !== false), [rawHtml, raw, excl]);
  const baseHtmlText = useMemo(() => (rawHtml ? applyLiveExclusions(rawHtml, raw, [], config.include_links !== false).text : raw), [rawHtml, raw, config.include_links]);
  const afterExclText = rawHtml ? liveExcl.text : raw;
  const exp = useMemo(() => (afterExclText ? computeExpectedOutput(afterExclText, sa, eb) : ''), [afterExclText, sa, eb]);
  const lines = useMemo(() => afterExclText ? afterExclText.split('\n').map((l, i) => ({ n: i + 1, t: l.trim() })).filter((x) => x.t).slice(0, 600) : [], [afterExclText]);
  const filtered = useMemo(() => q.trim() ? lines.filter((x) => x.t.toLowerCase().includes(q.trim().toLowerCase())) : lines, [lines, q]);
  const { sem, hash } = useMemo(() => {
    const s: { selector: string; count: number }[] = [], h: { selector: string; count: number }[] = [];
    const term = selQ.trim().toLowerCase();
    for (const it of sampleFeedback?.detectedSelectors || []) {
      if (term && !it.selector.toLowerCase().includes(term)) continue;
      (HASH_RE.test(it.selector) ? h : s).push(it);
    }
    return { sem: s, hash: h };
  }, [sampleFeedback?.detectedSelectors, selQ]);

  const origLen = baseHtmlText.length || raw.length;
  const exclDrop = Math.max(0, origLen - afterExclText.length);
  const pct = origLen > 0 ? Math.max(0, Math.round((1 - exp.length / origLen) * 100)) : 0;
  const fields: string[] = sampleFeedback?.fields || config.output_fields || [];
  const toggleSel = (sel: string) => {
    const next = exclLower.includes(sel.toLowerCase()) ? excl.filter((x) => x.toLowerCase() !== sel.toLowerCase()) : [...excl, sel];
    setConfig((prev) => ({ ...prev, exclude_selectors: next.join(', ') }));
  };
  const applyHeader = (k: string, v: string) => {
    let obj: Record<string, string> = {};
    try { if (config.headers && String(config.headers).trim().startsWith('{')) obj = JSON.parse(String(config.headers)); } catch {}
    obj[k] = v;
    setConfig((prev) => ({ ...prev, headers: JSON.stringify(obj, null, 2) }));
  };

  if (!studioPane) {
    if (!sampleFeedback && fields.length === 0) return null;
    return (
      <Box sx={{ px: 3, py: 1.5, bgcolor: '#161626', borderTop: '1px solid #2e2e4a', maxHeight: 220, overflowY: 'auto', flexShrink: 0 }}>
        {sampleFeedback && <Typography sx={{ fontSize: 12, color: sampleFeedback.ok ? '#4ade80' : '#f87171', fontWeight: 600, mb: 0.75 }}>{sampleFeedback.message}</Typography>}
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.6 }}>{fields.map((f) => <Chip key={f} label={f} size="small" sx={{ bgcolor: '#2a2a4a', color: '#c4b5fd', border: '1px solid #4c1d95', fontSize: 11, height: 22 }} />)}</Box>
      </Box>
    );
  }

  const hasSample = Boolean(sampleFeedback?.ok && (raw.length > 0 || rawHtml.length > 0));
  const view = (!hasSample && subTab !== 'selectors' && subTab !== 'headers') ? 'empty' : subTab;

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: '#131322', overflow: 'hidden' }}>
      <Box sx={{ px: 2, py: 1.25, borderBottom: '1px solid #2b2b45', bgcolor: '#18182b', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <AutoAwesome sx={{ fontSize: 16, color: '#818cf8' }} />
          <Typography sx={{ fontSize: 13, fontWeight: 700, color: '#f1f5f9' }}>Live Trim & Preview Studio</Typography>
          {origLen > 0 && <Chip size="small" label={origLen.toLocaleString() + ' -> ' + exp.length.toLocaleString() + ' chars (-' + pct + '%)'} sx={{ height: 21, fontSize: 11, fontWeight: 600, bgcolor: pct > 0 ? 'rgba(16,185,129,0.16)' : 'rgba(99,102,241,0.16)', color: pct > 0 ? '#34d399' : '#a5b4fc', border: '1px solid rgba(99,102,241,0.35)' }} />}
        </Box>
        <Box sx={{ display: 'flex', bgcolor: '#0f0f1c', p: 0.35, borderRadius: 1.5, border: '1px solid #2b2b45', gap: 0.4 }}>
          {([
            ['lines', hasSample ? 'Lines (' + lines.length + ')' : 'Lines', <ContentCut key="c" sx={{ fontSize: 13 }} />],
            ['selectors', 'Exclude (' + excl.length + ')', <FilterAlt key="f" sx={{ fontSize: 13 }} />],
            ['preview', 'Preview', <Visibility key="v" sx={{ fontSize: 13 }} />],
            ['headers', 'Auth', <VpnKey key="k" sx={{ fontSize: 13 }} />],
          ] as const).map(([id, lbl, ic]) => (
            <Button key={id} size="small" startIcon={ic} onClick={() => setSubTab(id)} sx={{ fontSize: 11, py: 0.3, px: 1.0, textTransform: 'none', borderRadius: 1, minWidth: 0, bgcolor: subTab === id ? (id === 'preview' ? '#059669' : '#4f46e5') : 'transparent', color: subTab === id ? '#fff' : '#94a3b8' }}>{lbl}</Button>
          ))}
        </Box>
      </Box>

      {(sa || eb || excl.length > 0) && (
        <Box sx={{ px: 2, py: 0.9, bgcolor: '#17172a', borderBottom: '1px solid #262640', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 0.75 }}>
          <Typography sx={{ fontSize: 10.5, color: '#94a3b8', fontWeight: 700, textTransform: 'uppercase' }}>Active Rules:</Typography>
          {sa && <Chip size="small" label={'Start: "' + sa + '"'} onDelete={() => setConfig((p) => ({ ...p, start_after: '' }))} sx={{ height: 21, fontSize: 11, bgcolor: 'rgba(34,197,94,0.15)', color: '#4ade80', border: '1px solid rgba(34,197,94,0.4)' }} />}
          {eb && <Chip size="small" label={'End: "' + eb + '"'} onDelete={() => setConfig((p) => ({ ...p, end_before: '' }))} sx={{ height: 21, fontSize: 11, bgcolor: 'rgba(245,158,11,0.15)', color: '#fbbf24', border: '1px solid rgba(245,158,11,0.4)' }} />}
          {excl.length > 0 && <Chip size="small" label={excl.length + ' excluded (' + liveExcl.removedCount + ' DOM nodes)'} onDelete={() => setConfig((p) => ({ ...p, exclude_selectors: '' }))} sx={{ height: 21, fontSize: 11, bgcolor: 'rgba(239,68,68,0.15)', color: '#fca5a5', border: '1px solid rgba(239,68,68,0.4)' }} />}
        </Box>
      )}
      {sampleFeedback && !sampleFeedback.ok && <Box sx={{ m: 2, p: 1.5, borderRadius: 1.5, bgcolor: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.4)', color: '#fca5a5', fontSize: 12.5 }}>{sampleFeedback.message}</Box>}

      {view === 'empty' && (
        <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', p: 4, textAlign: 'center', color: '#64748b' }}>
          <AutoAwesome sx={{ fontSize: 36, color: '#4f46e5', mb: 1.5, opacity: 0.8 }} />
          <Typography sx={{ fontSize: 14, fontWeight: 600, color: '#cbd5e1', mb: 0.5 }}>Ready to Scrape & Inspect</Typography>
          <Typography sx={{ fontSize: 12, maxWidth: 360 }}>Click <b>Run Sample</b> above to inspect lines and detected CSS selectors, or click <b>Exclude</b> / <b>Auth</b> to pick preset rules.</Typography>
        </Box>
      )}

      {view === 'lines' && hasSample && (
        <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', p: 1.75, gap: 1.1 }}>
          <TextField size="small" fullWidth value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter lines to locate Start / End markers..." InputProps={{ startAdornment: <InputAdornment position="start"><Search sx={{ fontSize: 16, color: '#64748b' }} /></InputAdornment>, endAdornment: q ? <IconButton size="small" onClick={() => setQ('')}><Close sx={{ fontSize: 14, color: '#94a3b8' }} /></IconButton> : null }} sx={{ '& .MuiOutlinedInput-root': { bgcolor: '#1c1c30', color: '#f1f5f9', fontSize: 12, '& fieldset': { borderColor: '#2f2f4d' } } }} />
          <Box sx={{ flex: 1, overflowY: 'auto', bgcolor: '#0d0d18', border: '1px solid #262640', borderRadius: 1.5, p: 0.75 }}>
            {filtered.map((item) => {
              const isS = Boolean(sa) && (item.t === sa || item.t.startsWith(sa));
              const isE = Boolean(eb) && (item.t === eb || item.t.startsWith(eb));
              const val = item.t.slice(0, 80);
              return (
                <Box key={item.n} onClick={() => activeField === 'end_before' ? setConfig((p) => ({ ...p, end_before: isE ? '' : val })) : setConfig((p) => ({ ...p, start_after: isS ? '' : val }))} sx={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 1, py: 0.4, px: 0.75, borderRadius: 1, bgcolor: isS ? 'rgba(34,197,94,0.16)' : isE ? 'rgba(245,158,11,0.16)' : 'transparent', '&:hover': { bgcolor: 'rgba(255,255,255,0.04)' } }}>
                  <Typography sx={{ fontSize: 10.5, color: '#475569', fontFamily: 'monospace', minWidth: 28, textAlign: 'right' }}>{item.n}</Typography>
                  <Typography dir="auto" sx={{ fontSize: 12, color: '#e2e8f0', fontFamily: 'monospace', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', flex: 1 }}>{item.t}</Typography>
                  <Box onClick={(e) => e.stopPropagation()} sx={{ display: 'flex', gap: 0.5, flexShrink: 0 }}>
                    <Button size="small" onClick={() => setConfig((p) => ({ ...p, start_after: isS ? '' : val }))} sx={{ fontSize: 10.5, py: 0.1, px: 0.85, minWidth: 0, textTransform: 'none', color: isS ? '#4ade80' : '#94a3b8', border: '1px solid ' + (isS ? '#22c55e' : '#2e2e4a') }}>{isS ? 'Start' : 'Start From'}</Button>
                    <Button size="small" onClick={() => setConfig((p) => ({ ...p, end_before: isE ? '' : val }))} sx={{ fontSize: 10.5, py: 0.1, px: 0.85, minWidth: 0, textTransform: 'none', color: isE ? '#fbbf24' : '#94a3b8', border: '1px solid ' + (isE ? '#f59e0b' : '#2e2e4a') }}>{isE ? 'End' : 'End Before'}</Button>
                  </Box>
                </Box>
              );
            })}
          </Box>
        </Box>
      )}

      {view === 'selectors' && (
        <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', p: 2, gap: 1.25 }}>
          <Box sx={{ maxHeight: '46%', overflowY: 'auto', pr: 0.5 }}>
            <Typography sx={{ fontSize: 11.5, color: '#cbd5e1', fontWeight: 700, mb: 0.6 }}>Common Noisy Elements (Click to Toggle)</Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.65, mb: 1.5 }}>
              {COMMON_EXCLUDES.map((it) => {
                const on = exclLower.includes(it.selector.toLowerCase());
                return <Chip key={it.selector} label={(on ? '✕ ' : '+ ') + it.label} size="small" onClick={() => toggleSel(it.selector)} sx={{ cursor: 'pointer', fontSize: 11, bgcolor: on ? 'rgba(239,68,68,0.24)' : '#1e1e36', color: on ? '#fca5a5' : '#cbd5e1', border: '1px solid ' + (on ? '#ef4444' : '#334155') }} />;
              })}
            </Box>
            <Typography sx={{ fontSize: 11.5, color: '#cbd5e1', fontWeight: 700, mb: 0.6 }}>Detected Page Tags, .Classes & #IDs {hasSample ? '' : '(Click Run Sample first)'}</Typography>
            {hasSample && (
              <>
                <TextField size="small" fullWidth value={selQ} onChange={(e) => setSelQ(e.target.value)} placeholder="Filter detected selectors (e.g. nav, footer, .banner)..." sx={{ mb: 1, '& .MuiOutlinedInput-root': { bgcolor: '#1c1c30', color: '#f1f5f9', fontSize: 11.5, '& fieldset': { borderColor: '#2f2f4d' } } }} />
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.65 }}>
                  {sem.map((it) => { const on = exclLower.includes(it.selector.toLowerCase()); return <Chip key={it.selector} label={(on ? '✕ ' : '+ ') + it.selector + ' (' + it.count + ')'} size="small" onClick={() => toggleSel(it.selector)} sx={{ cursor: 'pointer', fontSize: 11, bgcolor: on ? 'rgba(239,68,68,0.22)' : '#1e1e36', color: on ? '#fca5a5' : '#93c5fd', border: '1px solid ' + (on ? '#ef4444' : '#334155') }} />; })}
                  {hash.length > 0 && <Chip label={(showHash ? 'Hide ' : '+ ') + hash.length + ' dynamic IDs'} size="small" onClick={() => setShowHash(!showHash)} sx={{ cursor: 'pointer', fontSize: 11, bgcolor: '#1a1a2e', color: '#94a3b8', border: '1px solid #2e2e4a' }} />}
                  {showHash && hash.map((it) => { const on = exclLower.includes(it.selector.toLowerCase()); return <Chip key={it.selector} label={(on ? '✕ ' : '+ ') + it.selector + ' (' + it.count + ')'} size="small" onClick={() => toggleSel(it.selector)} sx={{ cursor: 'pointer', fontSize: 11, bgcolor: on ? 'rgba(239,68,68,0.22)' : '#1a1a2e', color: on ? '#fca5a5' : '#94a3b8', border: '1px solid #2e2e4a' }} />; })}
                </Box>
              </>
            )}
          </Box>

          <Box sx={{ flex: 1, minHeight: 160, display: 'flex', flexDirection: 'column', borderTop: '1px solid #2b2b45', pt: 1.1, overflow: 'hidden' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.75, gap: 1 }}>
              <Typography sx={{ fontSize: 11.5, fontWeight: 700, color: '#34d399' }}>
                Live Output Preview {hasSample ? (!rawHtml ? '(Click Run Sample once)' : '(' + liveExcl.removedCount + ' nodes removed, -' + exclDrop.toLocaleString() + ' chars by tags, -' + pct + '% total)') : ''}
              </Typography>
              <Box sx={{ display: 'flex', gap: 0.5 }}>
                <Button size="small" onClick={() => setExclView('after')} sx={{ fontSize: 10.5, py: 0.15, px: 0.9, minWidth: 0, textTransform: 'none', bgcolor: exclView === 'after' ? '#059669' : '#1e1e36', color: '#fff' }}>Result After Exclude</Button>
                <Button size="small" onClick={() => setExclView('removed')} sx={{ fontSize: 10.5, py: 0.15, px: 0.9, minWidth: 0, textTransform: 'none', bgcolor: exclView === 'removed' ? '#dc2626' : '#1e1e36', color: '#fff' }}>What Was Removed ({liveExcl.removedCount})</Button>
              </Box>
            </Box>
            <Box dir="auto" component="pre" sx={{ flex: 1, m: 0, p: 1.25, overflowY: 'auto', borderRadius: 1.5, bgcolor: '#0d0d18', border: '1px solid ' + (exclView === 'after' ? '#10b981' : '#ef4444'), fontSize: 11.5, color: '#e2e8f0', fontFamily: 'Consolas, monospace', whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>
              {!hasSample ? 'Click "Run Sample" at the top right to see live exclusion results here.' : exclView === 'after' ? (exp.slice(0, 5000) || '(Empty output)') : (liveExcl.strippedSnippets.length > 0 ? liveExcl.strippedSnippets.join('\n\n') : 'No elements matched your current Exclude selectors yet.')}
            </Box>
          </Box>
        </Box>
      )}

      {view === 'preview' && hasSample && (
        <Box sx={{ flex: 1, overflowY: 'auto', p: 2 }}><Box dir="auto" component="pre" sx={{ m: 0, p: 1.75, borderRadius: 1.5, bgcolor: '#0d0d18', border: '1px solid #10b981', fontSize: 12, color: '#e2e8f0', fontFamily: 'Consolas, monospace', whiteSpace: 'pre-wrap', lineHeight: 1.55 }}>{exp.slice(0, 6000) || '(Empty output - adjust Start/End rules)'}</Box></Box>
      )}

      {view === 'headers' && (
        <Box sx={{ flex: 1, overflowY: 'auto', p: 2 }}>
          <Typography sx={{ fontSize: 12, color: '#cbd5e1', fontWeight: 700, mb: 0.75 }}>Quick Header & Auth Presets (Click to Insert into JSON)</Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mb: 2 }}>
            {HEADER_PRESETS.map((p) => <Chip key={p.label} label={'+ ' + p.label} size="small" onClick={() => applyHeader(p.key, p.value)} sx={{ cursor: 'pointer', fontSize: 11.5, bgcolor: '#1e1e36', color: '#a5b4fc', border: '1px solid #3b3b6b' }} />)}
          </Box>
        </Box>
      )}
    </Box>
  );
}
